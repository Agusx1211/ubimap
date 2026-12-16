import construction from '../../data/benchmarks/construction.json';
import { COUNTRIES } from './countries';

export const gridTechnologies = ['thermal', 'coalPlant', 'solar', 'wind', 'hydro', 'geothermal', 'bio', 'nuclear'] as const;
export type PlantSource = typeof gridTechnologies[number];
export interface ConstructionRecord { source: PlantSource; gw: number; start: number }

const byCountry: Record<string, { source: string; gw: number; start: number }[]> = construction.country;

export function powerProjects(iso: string): ConstructionRecord[] {
  const rows = byCountry[iso];
  if (!rows) throw new RangeError(`Missing construction data for ${iso}`);
  const keys = new Set<string>();
  for (const x of rows) {
    const key = x.source + x.start;
    if (!gridTechnologies.includes(x.source as PlantSource) || !(x.gw > 0) || !Number.isFinite(x.gw) ||
      !Number.isInteger(x.start) || (x.start !== 0 && (x.start < 1900 || x.start > 2100)) || keys.has(key)) {
      throw new RangeError(`Invalid or duplicated in-progress generation for ${iso}, ${key}`);
    }
    keys.add(key);
  }
  return rows as ConstructionRecord[];
}

export function checkConstruction() {
  const known = new Set(COUNTRIES.map((c) => c.iso3));
  for (const iso of Object.keys(byCountry)) if (!known.has(iso)) throw new Error(`Unknown grid ${iso}`);
  for (const iso of known) powerProjects(iso);
}

