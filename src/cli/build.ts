/**
 * Validates data/ and writes data/build/dataset.json (what the app and the
 * model CLI load). Fails on any error unless --allow-incomplete is passed, in
 * which case countries with missing data are left out and listed.
 */
import { checkOwnership } from '../data/ownership';
import { checkBuildings } from '../data/buildings';
import { checkFixedAssets } from '../data/fixed-assets';
import { checkLithium } from '../data/lithium';
import { checkSolar } from '../data/solar';
import { checkGeothermal } from '../data/geothermal';
import { checkCorridors } from '../data/corridors';
import { checkFuels } from '../data/fuels';
import { checkWind } from '../data/wind';
import { checkDispersion } from '../data/dispersion';
import { checkSwings } from '../data/swings';
import { checkCredit } from '../data/credit';
import { checkGrowth } from '../data/growth';
import { checkWork } from '../data/work';
import { checkEquipment } from '../data/equipment';
import { checkMineCapacity } from '../data/mine-capacity';
import { checkMetals } from '../data/metals';
import { checkConstruction } from '../data/power';
import { checkBenchmarks } from '../data/benchmarks';
import { checkPartners } from '../data/partners';
import { checkDemography } from '../data/demography';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { geoCentroid, geoArea } from 'd3-geo';
import { feature } from 'topojson-client';
import { COUNTRIES } from '../data/countries';
import { DATA_DIR, loadRawData } from '../data/load';
import { validateData } from '../data/validate';

const require = createRequire(import.meta.url);
const allowIncomplete = process.argv.includes('--allow-incomplete');

checkCorridors();
checkGeothermal();
checkSolar();
checkLithium();
checkFixedAssets();
checkBuildings();
checkOwnership();
checkBenchmarks();
checkConstruction();
checkMetals();
checkMineCapacity();
checkEquipment();
checkWork();
checkGrowth();
checkCredit();
checkSwings();
checkDispersion();
checkWind();
checkFuels();
checkPartners();
checkDemography();
const raw = loadRawData();
const { issues, dataset } = validateData(raw.files, raw.patches);
const errors = [...raw.issues, ...issues].filter((i) => i.level === 'error');
const blocking = allowIncomplete ? errors.filter((i) => i.code !== 'missing') : errors;
if (blocking.length > 0) {
  for (const i of blocking.slice(0, 40)) console.error(`[${i.code}] ${i.indicator ?? '-'} ${i.iso3 ?? ''}: ${i.message}`);
  console.error(`\n${blocking.length} blocking data errors — run "npm run data:check" for the full report.`);
  process.exit(1);
}

// Map geometry: ISO numeric → ISO3, and a centroid per country for trade distances.
const worldCountries = require('world-countries') as Array<{ cca3: string; ccn3: string; latlng: [number, number] }>;
const topology = JSON.parse(readFileSync(require.resolve('world-atlas/countries-50m.json'), 'utf8'));
const shapes = feature(topology, topology.objects.countries) as unknown as GeoJSON.FeatureCollection;
const numericToIso3 = new Map(worldCountries.map((c) => [String(Number(c.ccn3)), c.cca3]));
const mapIds: Record<string, string> = {};
const geo: Record<string, { lon: number; lat: number }> = {};
for (const shape of shapes.features) {
  const iso3 = numericToIso3.get(String(Number(shape.id)));
  if (!iso3) continue;
  mapIds[String(shape.id)] = iso3;
  // Centroid of the largest polygon, so overseas territories do not drag it into the ocean.
  let geometry = shape.geometry;
  if (geometry.type === 'MultiPolygon') {
    let best = geometry.coordinates[0] as GeoJSON.Position[][];
    let bestArea = -1;
    for (const polygon of geometry.coordinates) {
      const area = geoArea({ type: 'Polygon', coordinates: polygon });
      if (area > bestArea) {
        bestArea = area;
        best = polygon;
      }
    }
    geometry = { type: 'Polygon', coordinates: best };
  }
  const [lon, lat] = geoCentroid(geometry);
  geo[iso3] = { lon, lat };
}
for (const c of COUNTRIES) {
  if (geo[c.iso3]) continue;
  const fallback = worldCountries.find((w) => w.cca3 === c.iso3);
  if (!fallback) throw new Error(`${c.iso3}: no geometry and no fallback coordinates`);
  geo[c.iso3] = { lon: fallback.latlng[1], lat: fallback.latlng[0] };
  console.warn(`${c.iso3}: not on the map geometry; using reference coordinates`);
}

const outDir = join(DATA_DIR, 'build');
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'dataset.json'), JSON.stringify({ ...dataset, geo, mapIds }) + '\n');
const complete = Object.keys(dataset.countries).length;
console.log(`dataset.json: ${complete} countries modeled, ${Object.keys(dataset.excluded).length} left out`);
for (const [iso3, why] of Object.entries(dataset.excluded)) console.log(`  ${iso3}: missing ${why.join(', ')}`);
