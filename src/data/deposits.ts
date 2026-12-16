import table from '../../data/benchmarks/deposits.json';
import { ISO3_LIST } from './countries';
import { metals, referenceMix } from './metals';

interface ReserveProfile {
  metal: string; years: number; lower: boolean;
  world: number; production: number; other: number; outside: number;
  known: Partial<Record<string, number>>;
  opportunity: Record<string, number>;
}
export const depositProfiles: ReserveProfile[] = table.ores;
export const depositEvidence = table.validation;
export const depositWeight = table.weight;

/** First-year production equivalents at opening prices. Named reserves
 * outside the model remain outside, including Guinean bauxite. The
 * residual is a location proxy, never an assertion of a discovery. */
export function oreLocations(iso: string) {
  return depositProfiles.map((p, j) => (p.opportunity[iso] ?? 0) * referenceMix[j]!);
}
export const reserveYears = depositProfiles.map(p => p.years);

export function checkDeposits() {
  if (depositProfiles.length !== metals.length || !(depositWeight >= 0 && depositWeight <= 1)) {
    throw new RangeError('Check metal reserve evidence');
  }
  for (const [j, p] of depositProfiles.entries()) {
    const total = Object.values(p.known).reduce<number>((a, b) => a + b!, 0) + p.other + p.outside;
    const weight = ISO3_LIST.reduce((s, iso) => s + p.opportunity[iso]!, 0);
    if (!(p.years === p.world / p.production && p.years > 0) || p.metal !== metals[j] ||
        !(Math.abs(weight + p.outside / total - 1) < 1e-10) ||
        ISO3_LIST.some(k => !(p.opportunity[k]! > 0) || (p.known[k] && p.opportunity[k] !== p.known[k]! / total))) {
      throw new RangeError('Inconsistent production or reserve locations for ' + metals[j]);
    }
  }
}

