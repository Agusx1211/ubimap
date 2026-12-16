import type { CountryInput } from './types';
import type { Params } from './params';
import { storageOverbuild } from './energy';

export interface Commissioning { clean: number; thermal: number; coalPlant: number; book: number }
export const noProjects: Commissioning = { clean: 0, thermal: 0, coalPlant: 0, book: 0 };

/**
 * Construction starts before 2026 are sunk orders. They enter opening
 * work in progress once, then transfer to operating assets on delivery.
 * A reported in-service date takes priority. For a late or undated plant
 * use uniformly distributed completion dates over a normal construction
 * period. No announced or pre-construction project receives this treatment.
 */
export function inheritedGrid(c: CountryInput, p: Params) {
  const schedule = new Map<number, Commissioning>();
  let pending = 0;
  const ratings = {
    solar: { utilization: c.solarCapacityFactor / c.solarOverbuild, years: p.construction.years.solar, costPerWatt: p.solar.costPerWatt },
    wind: { utilization: c.windCapacityFactor / (p.wind.overbuild * storageOverbuild(p)), years: p.construction.years.wind, costPerWatt: p.wind.costPerWatt },
    thermal: { utilization: p.thermal.capacityFactor, years: p.construction.years.thermal, costPerWatt: p.thermal.costPerWatt },
    coalPlant: { utilization: p.coalPlant.capacityFactor, years: p.construction.years.coalPlant, costPerWatt: p.coalPlant.costPerWatt },
    ...p.inherited,
  };
  for (const { source, start, gw } of c.powerProjects ?? []) {
    const spec = ratings[source];
    const total = gw * 8.76 * spec.utilization;
    const cost = gw * 1e9 * spec.costPerWatt;
    pending += cost;
    const add = (next: number, share: number) => {
      const current = schedule.get(next) ?? { ...noProjects };
      current[source === 'thermal' || source === 'coalPlant' ? source : 'clean'] += total * share;
      current.book += cost * share;
      schedule.set(next, current);
    };
    if (start >= p.startYear) {
      // The first modeled stock is fixed by observed output. An opening
      // year completion therefore first contributes a full year in 2027.
      add(Math.max(p.startYear + 1, start), 1);
    } else {
      for (let t = 0; t < spec.years; t++) add(p.startYear + t + 1, Math.min(1, spec.years - t) / spec.years);
    }
  }
  return { schedule, pending };
}

