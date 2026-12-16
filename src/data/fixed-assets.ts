import survey from '../../data/benchmarks/capital.json';
import { ISO3_LIST } from './countries';
import { median } from '../analysis/fit';

type Report = Omit<typeof survey.USA, 'serviceShare'> & { serviceShare: number | null };
const available: Record<string, Report> = survey;
const rows = Object.values(available);

export type FixedAssets = Omit<Report, 'first' | 'last'> & { observed: boolean };

/** Within-country prices cancel in these ratios. Preserve the observed
 * loss of output since the earlier peak as a proxy for idle assets.
 * A stock of disused buildings cannot contribute to current production. */
export function fixedAssets(iso: string, investment: number): FixedAssets {
  const x = available[iso];
  return x ? { ...x, observed: true } : {
    observed: false, stockToGdp: median(rows.map((r) => r.stockToGdp * r.active)), active: 1,
    formation: Math.max(0, investment), wear: median(rows.map((r) => r.wear)),
    structureShare: median(rows.map((r) => r.structureShare)), serviceShare: null,
  };
}

export function checkFixedAssets() {
  for (const iso of ISO3_LIST) {
    const x = available[iso];
    if (!x) continue;
    if (!(x.first === 2021 && x.last === 2023 && x.stockToGdp > 0 && x.active > 0 && x.active <= 1 &&
        x.wear > 0 && x.wear < 1 && x.formation > 0 && x.structureShare > 0 && x.structureShare < 1 &&
        (x.serviceShare === null || (x.serviceShare > 0 && x.serviceShare < 1)))) {
      throw new RangeError('Check PWT stock, utilization and capital consumption for ' + iso);
    }
  }
}
