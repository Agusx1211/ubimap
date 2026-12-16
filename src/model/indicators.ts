import type { CountryYear, WorldYear } from './types';

export type Indicator = 'automation' | 'prices' | 'clean' | 'utilization' | 'warming';

function delivered(r: CountryYear) {
  return Object.values(r.energy.supply).reduce((a, b) => a + b, 0);
}

export function countryIndicators(r: CountryYear): Record<Indicator, number> {
  const output = delivered(r);
  return {
    automation: r.displacement, prices: r.priceIndex, warming: r.heat.ambient,
    clean: output ? 1 - r.energy.supply.fossil / output : 0,
    utilization: r.energy.machineUtilisation,
  };
}

/** Weight each global measure by the quantity it describes. A country
 * with no robots contributes zero hours to the global utilization rate. */
export function worldIndicators(rows: CountryYear[], year: WorldYear): Record<Indicator, number> {
  const sum = (get: (r: CountryYear) => number) => rows.reduce((acc, row) => acc + get(row), 0);
  const energy = sum(delivered), robots = sum((x) => x.robots), labor = sum((x) => x.laborForce);
  return {
    automation: labor ? sum((x) => x.displacement * x.laborForce) / labor : 0,
    prices: sum((x) => x.priceIndex * x.pop) / year.pop,
    clean: energy ? 1 - sum((x) => x.energy.supply.fossil) / energy : 0,
    utilization: robots ? sum((x) => x.robots * x.energy.machineUtilisation) / robots : 0,
    warming: year.warmingSinceStart,
  };
}
