/**
 * Approximate least-cost land and submarine distances between the centres
 * of the regions used in the simulation. Precompute offline so a scenario
 * never needs a map download or a path search. No existing interconnector,
 * planning approval, particular route or right of transit is implied.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { feature } from 'topojson-client';
import { geoContains } from 'd3-geo';
import { ISO3_LIST } from '../data/countries';
import { join } from 'node:path';
import { DATA_DIR } from '../data/load';

const require = createRequire(import.meta.url);
const atlas = JSON.parse(readFileSync(require.resolve('world-atlas/land-50m.json'), 'utf8'));
const land = feature(atlas, atlas.objects.land) as unknown as GeoJSON.FeatureCollection<GeoJSON.MultiPolygon | GeoJSON.Polygon>;
type Location = { lat: number; lon: number };
const locations = JSON.parse(readFileSync(join(DATA_DIR, 'build/dataset.json'), 'utf8')).geo as Record<string, Location>;
const resolution = 0.25;
const width = 360 / resolution, height = 180 / resolution;
const n = width * height, radians = Math.PI / 180;
const step = 6371 * resolution * radians;
const overland = 300, submarine = 1600; // 2026 scenario dollars per MW-km, plus terminals
// Include the cost of the extra plant to offset ~3% losses per 1000 km.
// Reference generation and storage cost $3m per average MW of firm output.
const losses = 3e6 * 0.03 / 1000;

function rasterize() {
  const edges = Array.from({ length: height }, () => [] as number[]);
  for (const { geometry: shape } of land.features) {
    const rings = shape.type === 'Polygon' ? shape.coordinates : shape.coordinates.flat();
    for (const ring of rings) for (let k = 1; k < ring.length; k++) {
      const a = ring[k - 1]!, b = ring[k]!;
      const y1 = (a[1]! + 90) / resolution - 0.5;
      const y2 = (b[1]! + 90) / resolution - 0.5;
      for (let y = Math.ceil(Math.min(y1, y2)); y < Math.max(y1, y2); y++) {
        // The arcs occasionally jump from +179° to −180° on the same
        // coastline. Interpolating across the whole map invents land.
        const dx = (b[0]! - a[0]! + 540) % 360 - 180;
        const lon = (a[0]! + dx * (y - y1) / (y2 - y1) + 540) % 360 - 180;
        edges[y]!.push(Math.ceil((lon + 180) / resolution - 0.5));
      }
    }
  }
  const sea = new Uint8Array(n).fill(1);
  edges.forEach((xs, y) => {
    xs.sort((a, b) => a - b);
    const lat = (y + 0.5) * resolution - 90;
    if (geoContains(land, [-180 + 0.5 * resolution, lat]) !== !!(xs.filter((x) => x === 0).length % 2)) xs.unshift(0);
    if (xs.length % 2) xs.push(width);
    for (let i = 1; i < xs.length; i += 2) sea.fill(0, y * width + xs[i - 1]!, y * width + xs[i]!);
  });
  return sea;
}

const sea = rasterize();
function origin({ lon, lat }: Location) {
  return Math.floor((lat + 90) / resolution) * width + Math.floor((lon + 180) / resolution);
}

const east = Array.from({ length: height }, (_, i) => step * Math.cos(((i + 0.5) * resolution - 90) * radians));
const diagonal = east.map((x, i) => Math.hypot(step, (x + (east[i + 1] ?? x)) / 2));
const costs = new Float64Array(n), totalKm = new Float64Array(n), waterKm = new Float64Array(n);
const heap = new Int32Array(n + 1), index = new Int32Array(n);

// Dijkstra with decrease-key. Every country uses the same land mask and
// edge weights. Storing both lengths lets scenarios reprice the hardware.
function paths(start: number, targets: Set<number>) {
  costs.fill(Infinity);
  index.fill(0);
  costs[start] = totalKm[start] = waterKm[start] = 0;
  let size = 1;
  heap[1] = start;
  while (size && targets.size) {
    const node: number = heap[1]!;
    targets.delete(node);
    const last = heap[size--]!;
    let i = 1;
    while (i * 2 <= size) {
      let j = i * 2;
      if (j < size && costs[heap[j + 1]!]! < costs[heap[j]!]!) j++;
      if (costs[last]! <= costs[heap[j]!]!) break;
      index[heap[i] = heap[j]!] = i;
      i = j;
    }
    index[heap[i] = last] = i;
    const y = Math.floor(node / width), x: number = node % width;
    for (let dy = -1; dy <= 1; dy++) {
      if (y + dy < 0 || y + dy >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const to = (y + dy) * width + (x + dx + width) % width;
        const km = !dy ? east[y]! : !dx ? step : diagonal[Math.min(y + dy, y)]!;
        const water = km * (sea[node]! + sea[to]!) / 2;
        const price = costs[node]! + km * (overland + losses) + water * (submarine - overland);
        if (price >= costs[to]!) continue;
        costs[to] = price;
        totalKm[to] = totalKm[node]! + km;
        waterKm[to] = waterKm[node]! + water;
        let pos = index[to] || ++size;
        while (pos > 1 && costs[heap[pos >> 1]!]! > price) {
          index[heap[pos] = heap[pos >> 1]!] = pos;
          pos >>= 1;
        }
        index[heap[pos] = to] = pos;
      }
    }
  }
}

const names = ISO3_LIST.slice().sort();
const nodes = names.map((iso) => origin(locations[iso]!));
// A small island may be narrower than one cell. Preserve the landfall.
for (const node of nodes) sea[node] = 0;
const pairs: Record<string, [number, number]> = {};
for (const [i, start] of nodes.entries()) {
  paths(start, new Set(nodes.slice(i + 1)));
  for (let j = i + 1; j < nodes.length; j++) {
    const end = nodes[j]!, total = Math.round(totalKm[end]!), seaKm = Math.round(waterKm[end]!);
    pairs[names[i]! + names[j]!] = [total - seaKm, seaKm];
  }
}
writeFileSync(join(DATA_DIR, 'trade/corridors.json'), JSON.stringify({
  source: 'Natural Earth 1:50m via world-atlas/land-50m.json', resolution, overland, submarine, pairs,
}) + '\n');
console.log(Object.keys(pairs).length, 'regional links, each [land km, subsea km]');
