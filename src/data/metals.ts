import benchmarks from '../../data/benchmarks/metals.json';
import { capacityRatio } from './mine-capacity';
import { COUNTRIES } from './countries';

const byCountry: Record<string, number[][]> = benchmarks.country;
const { years } = benchmarks;
export const { usdPerTonne, metals } = benchmarks;

function weight(rows: number[][], t: number) {
  return rows.reduce((sum, tonnes, j) => sum + tonnes[t]! * usdPerTonne[j]!, 0);
}

/** Fixed weights turn unlike physical units into one production index.
 * A doubling of spot prices never changes measured tonnes. */
export function metalOutput(iso: string) {
  const rows = byCountry[iso];
  if (!rows || rows.length !== metals.length || rows.some((series) =>
    series.length !== years.length || !series.every((x) => Number.isFinite(x) && x >= 0))) {
    throw new RangeError(`Invalid industrial metal quantities for ${iso}`);
  }
  const history = years.map((_, t) => weight(rows, t));
  const tonnes = Object.fromEntries(rows.map((x, i) => [metals[i]!, x.at(-1)!]));
  const latest = history.at(-1)!;
  const mix = rows.map((row, j) => latest > 0 ? row.at(-1)! * usdPerTonne[j]! / latest : 0);
  const facilities = rows.map((row, j) => {
    const { multiple, source } = capacityRatio(iso, metals[j]!);
    const previousPeak = Math.max(...row);
    const inferred = multiple * row.at(-1)!;
    return { previousPeak, capacity: Math.max(previousPeak, inferred), source };
  });
  return { latest, peak: Math.max(...history), history, tonnes, mix, facilities };
}

export const benchmarkMetalSales = Object.values(byCountry).reduce((s, rows) => s + weight(rows, years.length - 1), 0);

export const referenceMix = metals.map((_, j) =>
  Object.values(byCountry).reduce((s, rows) => s + rows[j]!.at(-1)! * usdPerTonne[j]!, 0) / benchmarkMetalSales);

export function checkMetals() {
  const known = new Set(COUNTRIES.map((c) => c.iso3));
  if (metals.join('/') !== 'Iron (Fe)/Aluminium/Copper/Nickel/Lead/Tin/Zinc' || metals.length !== usdPerTonne.length ||
      !usdPerTonne.every((x) => Number.isFinite(x) && x > 0) || years.at(-1) !== 2024) {
    throw new RangeError('Check the vintage and price weights for industrial metals');
  }
  for (const iso of Object.keys(byCountry)) if (!known.has(iso)) throw new Error(`Unknown metal producer ${iso}`);
  for (const iso of known) metalOutput(iso);
  for (const [j, series] of benchmarks.world.entries()) {
    for (const [t, total] of series.entries()) {
      const covered = Object.values(byCountry).reduce((s, rows) => s + rows[j]![t]!, 0);
      if (!(covered > 0 && covered <= total + 1)) throw new Error(`Implausible ${metals[j]} total in ${years[t]}`);
    }
  }
}
