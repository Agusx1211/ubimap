import table from '../../data/benchmarks/lithium.json';
import { ISO3_LIST } from './countries';

export const lithiumBenchmark = {
  worldMine: table.worldMine, worldUse: table.worldUse, gridGwh: table.gridGwh, batteryShare: table.batteryShare,
  reference: table.referenceUsd, lce: table.tLcePerTonne,
  production: Object.values(table.country).reduce((s, c) => s + (c.production ?? 0), 0),
};
type Observation = (typeof table.country)[keyof typeof table.country];
const observations: Record<string, Observation> = table.country;

export function lithiumDeposit(iso: string) {
  const obs = observations[iso];
  if (!obs) return undefined;
  // Country proxies for two very different extraction routes. China has
  // both, with an uncertain mix. Split it evenly in the absence of data
  // on the next project. Each plant includes chemical conversion.
  const brine = ['ARG', 'BOL', 'CHL'].includes(iso) ? 1 : iso === 'CHN' ? 0.5 : 0;
  const cost = brine * table.capitalBrine + (1 - brine) * table.capitalRock;
  return { ...obs, brine, cost };
}
export type LithiumDeposit = NonNullable<ReturnType<typeof lithiumDeposit>>;

/** MJ/tonne of lithium carbonate. Include the concentrator and chemical
 * plant. Treat process fuels on the same useful basis as the grid. */
export function lithiumMwh(site: LithiumDeposit, electricEquivalent: number) {
  const brine = 4 * (472 + 327 * electricEquivalent) + 1500 + (400 + 2800) * electricEquivalent;
  const rock = 6480 + (7.30 * 4500 + 135890) * electricEquivalent;
  return (site.brine * brine + (1 - site.brine) * rock) * table.tLcePerTonne / 3600;
}

export function checkLithium() {
  let grouped = 0;
  for (const iso of Object.keys(observations)) {
    const d = lithiumDeposit(iso)!;
    if (!ISO3_LIST.includes(iso) || !((d.production ?? 0) >= 0 && (d.production ?? 0) <= d.reserve &&
        d.reserve >= 0 && d.resource >= d.reserve && d.cost > 0 && d.brine >= 0 && d.brine <= 1)) {
      throw new Error('Review lithium resource data for ' + iso);
    }
    if (d.allocated) grouped += d.reserve;
  }
  if (Math.abs(grouped - table.otherReserve) > 1e-6 || !(lithiumBenchmark.production > 0 &&
      lithiumBenchmark.production <= table.worldMine && table.batteryShare > 0 && table.batteryShare < 1 &&
      table.worldUse > 0 && table.gridGwh > 0 && table.referenceUsd > 0)) throw new Error('Check lithium totals');
}
