import { geoGraticule, geoNaturalEarth1, geoPath, type GeoPermissibleObjects } from 'd3-geo';
import { select } from 'd3-selection';
import { zoom, zoomIdentity, type ZoomBehavior } from 'd3-zoom';
import { feature } from 'topojson-client';

export interface Arc {
  from: [number, number];
  to: [number, number];
  kind: 'export' | 'import';
  /** 0..1 relative weight */
  weight: number;
}

export interface MapHandlers {
  onHover: (iso3: string | null, ev: PointerEvent | null) => void;
  onSelect: (iso3: string | null) => void;
}

const NS = 'http://www.w3.org/2000/svg';
/** Map shapes that carry no country code but are modeled as part of one. */
const UNCODED: Record<string, string> = { Somaliland: 'SOM' };

export class WorldMap {
  private readonly svg: SVGSVGElement;
  private readonly root: SVGGElement;
  private readonly grid = document.createElementNS(NS, 'path');
  private readonly arcLayer: SVGGElement;
  private readonly shapes: Array<{ iso3: string | undefined; geo: GeoPermissibleObjects; el: SVGPathElement }> = [];
  /** A country can be several map features (Australia and its outlying islands share one code). */
  private readonly byIso = new Map<string, SVGPathElement[]>();
  private readonly projection = geoNaturalEarth1();
  private readonly path = geoPath(this.projection);
  private readonly zoomer: ZoomBehavior<SVGSVGElement, unknown>;
  private readonly land: GeoPermissibleObjects;
  private arcs: Arc[] = [];
  private selected: string | null = null;

  constructor(svg: SVGSVGElement, topology: unknown, mapIds: Record<string, string>, modeled: Set<string>, handlers: MapHandlers) {
    this.svg = svg;
    svg.innerHTML =
      `<defs><pattern id="hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
      `<rect width="5" height="5" fill="var(--hatch-base)"/><line x1="0" y1="0" x2="0" y2="6" stroke="var(--hatch-ink)" stroke-width="1.5"/></pattern></defs>`;
    this.root = document.createElementNS(NS, 'g');
    this.arcLayer = document.createElementNS(NS, 'g');
    svg.appendChild(this.root);
    this.grid.setAttribute('class', 'graticule');
    this.root.appendChild(this.grid);
    const topo = topology as { objects: { countries: unknown } };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const collection = feature(topo as any, topo.objects.countries as any) as unknown as { features: Array<{ id?: string | number; properties?: { name?: string }; geometry: GeoPermissibleObjects }> };
    const land: GeoPermissibleObjects[] = [];
    for (const f of collection.features) {
      if (String(f.id) === '010') continue; // Antarctica
      const iso3 = mapIds[String(f.id)] ?? UNCODED[f.properties?.name ?? ''];
      land.push(f as unknown as GeoPermissibleObjects);
      const el = document.createElementNS(NS, 'path');
      const isModeled = iso3 !== undefined && modeled.has(iso3);
      el.setAttribute('class', `country ${isModeled ? 'modeled' : 'unmodeled'}`);
      if (isModeled) {
        el.dataset.iso3 = iso3;
        el.setAttribute('tabindex', '0');
        el.setAttribute('role', 'button');
        el.setAttribute('aria-label', f.properties?.name ?? iso3!);
        this.byIso.set(iso3 as string, [...(this.byIso.get(iso3 as string) ?? []), el]);
      }
      this.root.appendChild(el);
      this.shapes.push({ iso3, geo: f as unknown as GeoPermissibleObjects, el });
    }
    this.root.appendChild(this.arcLayer);
    this.land = { type: 'FeatureCollection', features: land } as unknown as GeoPermissibleObjects;

    const isoOf = (target: EventTarget | null) => (target instanceof SVGPathElement ? (target.dataset.iso3 ?? null) : null);
    svg.addEventListener('pointermove', (ev) => handlers.onHover(isoOf(ev.target), ev));
    svg.addEventListener('pointerleave', () => handlers.onHover(null, null));
    svg.addEventListener('click', (ev) => handlers.onSelect(isoOf(ev.target)));
    svg.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        const iso3 = isoOf(ev.target);
        if (iso3) {
          ev.preventDefault();
          handlers.onSelect(iso3);
        }
      }
    });

    this.zoomer = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 10])
      .on('zoom', (ev) => this.root.setAttribute('transform', ev.transform.toString()));
    select(svg).call(this.zoomer).on('dblclick.zoom', null);
    new ResizeObserver(() => this.layout()).observe(svg);
    this.layout();
  }

  private layout(): void {
    const { width, height } = this.svg.getBoundingClientRect();
    if (width < 10 || height < 10) return;
    this.svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    this.projection.fitExtent(
      [[8, 8], [width - 8, height - 8]],
      this.land,
    );
    this.grid.setAttribute('d', this.path(geoGraticule().step([30, 20])()) ?? '');
    for (const s of this.shapes) s.el.setAttribute('d', this.path(s.geo) ?? '');
    this.zoomer.translateExtent([[0, 0], [width, height]]);
    select(this.svg).call(this.zoomer.transform, zoomIdentity);
    this.drawArcs();
  }

  zoomBy(factor: number): void {
    select(this.svg).call(this.zoomer.scaleBy, factor);
  }

  reset(): void {
    select(this.svg).call(this.zoomer.transform, zoomIdentity);
  }

  /** `fill` returns a colour, or null for "modeled but nothing to show" (hatched). */
  paint(fill: (iso3: string) => string | null, label: (iso3: string) => string): void {
    for (const [iso3, els] of this.byIso) {
      const color = fill(iso3) ?? 'url(#hatch)';
      for (const el of els) {
        el.style.fill = color;
        el.setAttribute('aria-label', label(iso3));
      }
    }
  }

  select(iso3: string | null): void {
    if (this.selected === iso3) return;
    for (const el of this.selected ? (this.byIso.get(this.selected) ?? []) : []) el.classList.remove('selected');
    this.selected = iso3;
    for (const el of iso3 ? (this.byIso.get(iso3) ?? []) : []) {
      el.classList.add('selected');
      this.root.insertBefore(el, this.arcLayer); // draw its outline above neighbours
    }
  }

  setArcs(arcs: Arc[]): void {
    this.arcs = arcs;
    this.drawArcs();
  }

  private drawArcs(): void {
    this.arcLayer.replaceChildren();
    for (const arc of this.arcs) {
      // Curved in screen space: great circles wrap around the poles and the
      // date line on this projection and read as noise.
      const a = this.projection(arc.from);
      const b = this.projection(arc.to);
      if (!a || !b) continue;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      // Sales bulge upwards and purchases downwards, so a two-way partner shows two separate arcs.
      const bend = (dx >= 0 ? -0.2 : 0.2) * (arc.kind === 'export' ? 1 : -0.6);
      const cx = (a[0] + b[0]) / 2 - dy * bend;
      const cy = (a[1] + b[1]) / 2 + dx * bend;
      const d = `M${a[0].toFixed(1)},${a[1].toFixed(1)}Q${cx.toFixed(1)},${cy.toFixed(1)} ${b[0].toFixed(1)},${b[1].toFixed(1)}`;
      const el = document.createElementNS(NS, 'path');
      el.setAttribute('class', `arc ${arc.kind}`);
      el.setAttribute('d', d);
      el.setAttribute('stroke-width', (0.7 + 2.9 * Math.sqrt(arc.weight)).toFixed(2));
      this.arcLayer.appendChild(el);
      const end = arc.kind === 'export' ? b : a;
      {
        const dot = document.createElementNS(NS, 'circle');
        dot.setAttribute('class', 'dot');
        dot.setAttribute('cx', String(end[0]));
        dot.setAttribute('cy', String(end[1]));
        dot.setAttribute('r', '3.5');
        dot.setAttribute('fill', arc.kind === 'export' ? 'var(--s-automation)' : 'var(--s-resources)');
        this.arcLayer.appendChild(dot);
      }
    }
  }
}
