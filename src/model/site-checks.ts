import { leadTime } from './construction';
import type { SiteOrder } from './siting';
import { solarLandPerTwh } from './tech';
import type { SimulationResult } from './types';

const close = (x: number, y: number) => Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(y));
const exceeds = (x: number, y: number) => x > y + 1e-7 * Math.max(1, y);
const empty = (): SiteOrder => ({ roofs: 0, solar: 0, wind: 0, offshore: 0 });

/** Count each land reservation from the day of purchase through release,
 * including construction in progress at both ends of a power line. Use a
 * dated ledger independent of the queues in the simulation. */
export function checkSites(
  result: SimulationResult, orders: { near: number; remote: number; circuits: number }[][],
  error: (code: string, year: number, message: string, iso?: string) => void,
) {
  const { inputs, params: p } = result;
  const sites = inputs.map(() => ({ roofs: 0, near: 0, remote: 0, circuits: 0, fusion: 0, operating: empty(), due: new Map<number, SiteOrder>() }));
  for (const [t, year] of result.years.entries()) {
    const rows = inputs.map((c) => result.countries[c.iso3]![t]!);
    let spent = 0, earned = 0;
    for (const [i, c] of inputs.entries()) {
      const fail = (why: string) => error('site-reservation', year, why, c.iso3);
      const r = rows[i]!, e = r.energy, s = sites[i]!, ledger = e.sites;
      const { operating: open, signed, paid, received } = ledger;
      const gross = r.grossGeneralOutput * (1 - (1 - p.capitalShare) * r.officeTaskShare * r.officeAutomated);
      const full = e.capacity.solar + e.capacity.wind + e.capacity.imported + e.capacity.remote;
      const used = Object.values(e.demand).reduce((a, x) => a + x, 0);
      if (!close(ledger.valuePerTwh * Math.max(full, used), gross)) fail('lease revenue per TWh disagrees with buyer production');
      const ready = s.due.get(year) ?? empty();
      s.due.delete(year);
      for (const k of ['roofs', 'solar', 'wind', 'offshore'] as const) {
        s.operating[k] += ready[k];
        const price = k === 'roofs' ? 1 : ledger.valuePerTwh;
        if (!close(open[k], price * s.operating[k]) || !(signed[k] >= 0)) fail(k + ' arrived early, late or at the wrong rent');
        s.operating[k] *= 1 - p.energyWear;
        const delay = Math.max(leadTime(k === 'roofs' ? 'solar' : k, r.projects.timeFactor, p),
          leadTime('storage', r.projects.timeFactor, p));
        for (let age = Math.floor(delay); age <= Math.ceil(delay); age++) {
          const y = year + age;
          if (!s.due.has(y)) s.due.set(y, empty());
          s.due.get(y)![k] += (1 - Math.abs(age - delay)) * signed[k] / price;
        }
      }
      const local = open.solar + open.wind + open.offshore + ledger.remote;
      if (!close(paid, local + ledger.imported) || !close(received, local + ledger.hosted) || !close(r.income.sites, received)) {
        fail('land income does not reconcile to annual lease payments');
      }
      spent += paid;
      earned += received;
      const domestic = e.links.reduce((sum, link) => sum + (link.from === c.iso3 ? link.sent : 0), 0);
      const farms = e.capacity.solar - open.roofs + e.hostedTwh + domestic;
      const area = farms * solarLandPerTwh(c.solarCapacityFactor, c.solarOverbuild, c.solarDensity);
      if (!close(area, e.solarLandKm2) || exceeds(open.roofs, e.capacity.solar) || exceeds(signed.roofs, r.projects.paid.solar)) {
        fail('farm area or rooftop capacity differs from operating panels');
      }
      s.roofs += signed.roofs - p.energyWear * open.roofs;
      s.near += orders[t]![i]!.near + r.projects.paid.solar - signed.roofs - p.energyWear * (farms - e.remoteSourceTwh);
      s.remote += orders[t]![i]!.remote - p.energyWear * e.remoteSourceTwh;
      const connected = e.links.reduce((sum, link) => sum + link.sent, 0);
      s.circuits += orders[t]![i]!.circuits - p.energyWear * connected;
      s.fusion += r.projects.paid.fusion - p.energyWear * e.capacity.fusion;
      const plant = p.fusion.km2PerGw / (8.76 * p.fusion.capacityFactor);
      if (!close(r.district.fusionKm2, e.capacity.fusion * plant) || s.fusion < -1e-6 ||
          exceeds(s.fusion * plant, c.landKm2)) fail('fusion plant footprint disagrees with plant capacity');
      if (c.solarSites && c.premises) {
        const d = r.district;
        const terminal = p.energyImport.terminalKm2PerGw / (8.76 * p.energyImport.utilization);
        const areaPerUnit = solarLandPerTwh(c.solarCapacityFactor, c.solarOverbuild, c.solarDensity);
        const budget = c.solarSites.nearKm2;
        if (!close(d.terminalsKm2, connected * terminal) ||
            !close(d.solarKm2, (farms - e.remoteSourceTwh) * areaPerUnit) ||
            exceeds(d.extraKm2 + d.terminalsKm2 + d.solarKm2 + d.fusionKm2, budget) ||
            exceeds(s.near * areaPerUnit + s.circuits * terminal + s.fusion * plant, budget)) {
          fail('receiving terminals, buildings and power plants exceed the available ground');
        }
        const previous = result.countries[c.iso3]![t - 1];
        const regular = (c.fixedAssets?.wear ?? p.depreciation.structures) * (previous?.capitalStock ?? c.capitalStock);
        const years = !previous ? 0 : previous.district.renewedYears + Math.min(1, previous.projects.completed.structures / regular);
        const buildingShare = c.fixedAssets?.structureShare ?? 1;
        const services = r.capitalStock * (1 - buildingShare + buildingShare / d.unitCost);
        if (!close(d.renewedYears, years) || !close(services, d.productive) ||
            !close(d.areaKm2, c.premises.areaKm2 + d.extraKm2) ||
            !(d.height > 0 && d.unitCost >= 1 && d.extraKm2 >= 0)) {
          fail('building area, renewal years or productive stock disagree');
        }
      }
      const remote = c.solarSites?.remoteTwh ?? 0;
      if (exceeds(s.roofs, c.rooftopSolarTwh) || exceeds(s.near, c.solarPotentialTwh - c.rooftopSolarTwh - remote) ||
          exceeds(s.remote, remote) || Math.min(s.roofs, s.near, s.remote) < -1e-6) fail('site was released too early or booked twice');
    }
    if (!close(spent, earned)) error('site-rents', year, 'global lease payments and receipts disagree');
  }
}
