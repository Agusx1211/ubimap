import { windKinds } from '../data/wind';
import { leadTime } from './construction';
import type { LineBill } from './interconnect';
import type { SimulationResult } from './types';
import { windBill, type WindStart } from './wind';

const close = (x: number, y: number) => Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(y));

/** Reconstruct each paid wind project's booked site, manufacturer bill,
 * availability and nameplate. A fast order in one location cannot stand
 * in for installed capacity at a slower site. */
export function checkWindFarms(
  result: SimulationResult, bills: LineBill[][],
  error: (code: string, year: number, message: string, iso?: string) => void,
) {
  const { params: p } = result;
  result.inputs.forEach((c, i) => {
    if (!c.windSites) return;
    const { sites, patterns } = c.windSites;
    const operating = new Float64Array(sites.length);
    const pending = new Float64Array(sites.length);
    const due = new Map<number, WindStart[]>();
    for (const [t, year] of result.years.entries()) {
      const row = result.countries[c.iso3]![t]!;
      const { turbines, season, capacity, supply, storageCoverage } = row.energy;
      const fail = (why: string) => error('wind', year, why, c.iso3);
      for (const [id, q] of due.get(year) ?? []) {
        pending[id]! -= q;
        operating[id]! += q;
      }
      due.delete(year);
      const gw = { wind: 0, offshore: 0 }, firm = { wind: 0, offshore: 0 }, paid = { wind: 0, offshore: 0 };
      for (const s of sites) {
        const q = operating[s.id]!;
        gw[s.key] += q * s.gw;
        firm[s.key] += q;
        operating[s.id] = q * (1 - p.energyWear);
      }
      const valid: WindStart[] = [];
      for (const [id, amount] of turbines.starts) {
        const site = sites[id];
        if (!site || !(amount >= 0)) { fail('invalid turbine order'); continue; }
        paid[site.key] += amount;
        pending[id]! += amount;
        if (pending[id]! + operating[id]! > site.room + 1e-7 * Math.max(1, site.room)) fail('wind site double booked');
        valid.push([id, amount]);
        const delay = Math.max(leadTime(site.key, row.projects.timeFactor, p), leadTime('storage', row.projects.timeFactor, p));
        for (const age of new Set([Math.floor(delay), Math.ceil(delay)])) {
          const when = year + age;
          if (!due.has(when)) due.set(when, []);
          due.get(when)!.push([id, amount * (1 - Math.abs(age - delay))]);
        }
      }
      bills[t]![i]!.turbines = windBill(sites, valid);
      let energy = 0;
      for (const k of windKinds) {
        if (!close(paid[k], row.projects.paid[k]) || !close(gw[k], turbines.gw[k]) ||
            !close(firm[k], turbines.capacity[k])) fail(k + ' orders or commissioning disagree');
        energy += (patterns[k]?.overbuild ?? 0) * firm[k];
      }
      const extra = season.windDay + season.windNight;
      if (!close(capacity.wind, firm.wind + firm.offshore) ||
          !close(row.energy.additions.wind, row.projects.completed.wind + row.projects.completed.offshore) ||
          supply.wind > capacity.wind * storageCoverage + extra + 1e-6 ||
          extra > season.windPotential + 1e-6 || Math.min(season.windDay, season.windNight) < -1e-8 ||
          season.windPotential + capacity.wind * storageCoverage > energy + 1e-6 * Math.max(1, energy)) {
        fail('excess wind generation or missing capacity');
      }
    }
  });
}
