import source from '../../data/benchmarks/fuels.json';
import { COUNTRIES } from './countries';

export const fuels = ['oil', 'gas', 'coal'] as const;
export type Fuel = typeof fuels[number];
export type ByFuel<T = number> = Record<Fuel, T>;
export function perFuel<T>(fn: (kind: Fuel) => T): ByFuel<T> {
  return { oil: fn('oil'), gas: fn('gas'), coal: fn('coal') };
}
export const fuelTotal = (x: ByFuel) => x.oil + x.gas + x.coal;
export const fuelPrices = source.pricesUsdPerGj;
/** All amounts in primary EJ. Reserves are economically recoverable.
 * Additional resources occupy a separate, more costly category. */
export interface FuelReport {
  production: number;
  reserves: number;
  resources: number;
  consumption: number;
  electricityTwh: number;
}
const power: Record<string, Partial<ByFuel>> = source.fossilElectricityTwh;
const sample: Record<string, ByFuel<number[]>> = source.country;

export function fuelBenchmark(iso: string): ByFuel<FuelReport> {
  const row = sample[iso];
  if (!row) throw new RangeError('No fuels benchmark for ' + iso);
  return perFuel((key) => {
    const values = row[key];
    return { production: values[0]!, reserves: values[1]!, resources: values[2]!, consumption: values[3]!, electricityTwh: power[iso]?.[key] ?? 0 };
  });
}
export function fuelSales(report: ByFuel<FuelReport>) {
  return fuelTotal(perFuel((key) => report[key].production * fuelPrices[key] * 1e9));
}

export function checkFuels() {
  const flows = perFuel(() => 0);
  for (const { iso3 } of COUNTRIES) {
    const f = fuelBenchmark(iso3);
    for (const key of fuels) {
      const row = f[key];
      if (row.reserves < row.production || Object.values(row).some((x) => !(x >= 0 && Number.isFinite(x)))) {
        throw new RangeError(iso3 + ': inconsistent ' + key + ' benchmark');
      }
      flows[key] += row.production;
    }
  }
  for (const key of fuels) {
    const ratio = flows[key] / source.world[key][0]!;
    if (!(ratio > 0.75 && ratio <= 1 && fuelPrices[key] > 0)) throw new Error('Invalid production total or price for ' + key);
  }
}
