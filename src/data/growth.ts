import growth from '../../data/benchmarks/growth.json';
import { ordinaryTrend } from '../model/growth';
import { ISO3_LIST } from './countries';

export type GrowthRecord = {
  year: number;
  recent: number;
  signal: number;
  trend: number;
  decade?: { projected: number[]; observed: (number | null)[] };
};
const sample: Record<string, GrowthRecord> = growth.country;
export const typicalPath = growth.median;
export const growthHistory = growth.performance;
export const growthFit = growth.estimates;
export const growthRecord = (iso: string) => sample[iso];

/** Where a recent GDP and working-age series is missing, shrink the
 * earlier economy-wide growth estimate net of population growth. */
export function growthEstimate(iso: string, historical: number) {
  return growthRecord(iso)?.trend ?? ordinaryTrend(historical, growthFit);
}

export function checkGrowth() {
  const tests = [growthHistory.early, growthHistory.late, growthHistory.pooled, growthHistory.decade];
  const missing = ISO3_LIST.filter((k) => !growthRecord(k)).sort().join(',');
  if (missing !== 'TWN,YEM' || growthHistory.fittedThrough !== 2015 || growth.halfLife !== 12 ||
      growthHistory.pooled.fitted.count !== growthHistory.early.fitted.count + growthHistory.late.fitted.count ||
      !tests.every((pair) => Object.values(pair).every((x) =>
        x.count === pair.fitted.count && x.mean >= 0 && x.median >= 0 && x.rms >= x.mean && Number.isFinite(x.bias)))) {
    throw new Error('Review historical growth coverage and accuracy');
  }
  for (const [iso, x] of Object.entries(sample)) {
    if (!ISO3_LIST.includes(iso) || !Number.isInteger(x.year) || x.year < 2019 || x.year > 2025 ||
        ![x.recent, x.signal, x.trend].every(Number.isFinite) || Math.abs(ordinaryTrend(x.signal, growthFit) - x.trend) > 1e-10 ||
        (x.decade && (x.decade.projected.length !== 11 || !x.decade.projected.every((q) => q > 0) ||
          x.decade.observed.length !== 11 || x.decade.observed[0] !== 1 || !x.decade.observed[10] ||
          !x.decade.observed.every((q) => q === null || q > 0)))) {
      throw new Error('Invalid growth estimate for ' + iso);
    }
  }
}
