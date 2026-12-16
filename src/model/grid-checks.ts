import { batterySchedule } from './battery-checks';
import { checkSites } from './site-checks';
import { leadTime } from './construction';
import { addRating, emptyRating, scaledRating } from './line-metals';
import { meter, transmission, type LineBill, type Route } from './interconnect';
import type { SimulationResult } from './types';

const close = (x: number, y: number) => Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(y));

/** Rebuild both the manufacturer's bill and the operating network from
 * paid contracts. Check each supplier separately, including timing.
 * Global balance alone would miss delivering a neighbour's order. */
export function checkInterconnections(
  result: SimulationResult,
  error: (code: string, year: number, message: string, iso?: string) => void,
) {
  const { inputs, params: p } = result;
  const hosts = new Map(inputs.map((c, i) => [c.iso3, 2 * i]));
  const n = inputs.length * 2;
  const routes = transmission(inputs, p).map((xs) => {
    const row: (Route | undefined)[] = new Array(n);
    for (const route of xs) row[meter(route)] = route;
    return row;
  });
  const source = (iso: string, remote: boolean) => (hosts.get(iso) ?? -2) + Number(remote);
  // A dated matrix per delivery year keeps the audit independent from
  // the simulated queue. Combine multiple orders with identical rights.
  const due = new Map<number, Float64Array>();
  const offset = n * inputs.length;
  // Parallel books for contracted annual TWh and claims on buyer revenue.
  const operating = new Float64Array(offset * 2);
  const seen = new Uint32Array(offset);
  const schedule = batterySchedule(result, error);
  const orders = result.years.map(() => inputs.map(() => ({ near: 0, remote: 0, circuits: 0 })));
  const all = result.years.map((year, t) => {
    const rows = inputs.map((c) => result.countries[c.iso3]![t]!);
    const received = inputs.map(() => 0), hosted = inputs.map(() => 0), remote = inputs.map(() => 0);
    const billed = inputs.map(() => ({ hosted: 0, imported: 0, remote: 0 }));
    const batch = due.get(year);
    if (batch) for (let k = 0; k < batch.length; k++) operating[k]! += batch[k]!;
    due.delete(year);
    const bills = rows.map((r, i) => {
      const buyer = inputs[i]!.iso3, begin = n * i;
      const fail = (why: string) => error('energy-trade', year, why, buyer);
      const bill: LineBill = { sent: 0, panelsGw: 0, cableCost: 0,
        roofShare: r.projects.paid.solar ? r.energy.sites.signed.roofs / r.projects.paid.solar : 0 };
      const cells = schedule(year, i, t);
      let starts = 0;
      for (const order of r.energy.lineStarts) {
        const route = routes[i]![source(order.from, order.remote)];
        if (!route || !(order.delivered > 0 && order.rent >= 0)) { fail('unknown or nonpositive purchase'); continue; }
        const { host } = route;
        orders[t]![i]!.circuits += order.delivered * route.sent;
        orders[t]![host]![route.remote ? 'remote' : 'near'] += order.delivered * route.sent;
        const here = r.projects.timeFactor, there = rows[host]!.projects.timeFactor;
        const ready = Math.max(leadTime('solar', there, p), leadTime('storage', Math.max(here, there), p),
          leadTime('transmitted', Math.max(here, there), p));
        if (!close(ready, order.years)) fail('interconnector precedes construction');
        for (let age = Math.floor(ready); age <= Math.ceil(ready); age++) {
          const y = year + age;
          let scheduled = due.get(y);
          if (!scheduled) {
            scheduled = new Float64Array(operating.length);
            due.set(y, scheduled);
          }
          const part = 1 - Math.abs(ready - age);
          scheduled[begin + meter(route)]! += order.delivered * part;
          scheduled[offset + begin + meter(route)]! += order.rent * part / r.energy.sites.valuePerTwh;
        }
        cells.line(order.delivered * route.sent, ready);
        starts += order.delivered;
        bill.sent += order.delivered * route.sent;
        bill.panelsGw += order.delivered * route.panelsGw;
        bill.cableCost += order.delivered * route.cableCost;
        if (route.rating) addRating(bill.rating ??= emptyRating(), route.rating, order.delivered);
      }
      cells.finish();
      if (!close(starts, r.projects.paid.transmitted)) fail('unfunded power contract');
      const rating = bill.rating ?? emptyRating();
      const purchase = r.energy.lineOrders;
      if (!close(rating.mw, purchase.mw) || !close(rating.overlandMwKm, purchase.overlandMwKm) ||
          !close(rating.subseaMwKm, purchase.subseaMwKm)) fail('transmission equipment disagrees with financed routes');
      if (starts > 0) {
        bill.sent /= starts;
        bill.panelsGw /= starts;
        bill.cableCost /= starts;
        if (bill.rating) bill.rating = scaledRating(bill.rating, 1 / starts);
      }
      let connected = 0, delivered = 0, home = 0, homeDelivered = 0;
      for (const x of r.energy.links) {
        const id = source(x.from, x.remote), pos = begin + id;
        const route = routes[i]![id];
        if (!route || seen[pos] === t + 1) { fail('invalid or duplicate supplier'); continue; }
        seen[pos] = t + 1;
        if (!close(operating[pos]!, x.delivered) || !close(operating[offset + pos]! * r.energy.sites.valuePerTwh, x.rent) || !close(x.sent * route.efficiency, x.delivered) ||
          !(x.daylight >= 0 && x.used >= x.daylight && x.used - x.daylight <= x.delivered * (1 + 1e-9) &&
            x.used <= x.delivered / p.energyImport.utilization * (1 + 1e-9)) || !close(x.royalty, route.domestic ? 0 : x.used * 1e6 * p.energyImport.royaltyPerMwh + x.rent)) {
          fail('capacity, losses, usage or royalty differs from the contracted supply');
        }
        if (route.domestic) {
          home += x.delivered;
          homeDelivered += x.used;
          billed[i]!.remote += x.rent;
        } else {
          hosted[route.host]! += x.sent;
          billed[i]!.imported += x.rent;
          billed[route.host]!.hosted += x.rent;
        }
        if (route.remote) remote[route.host]! += x.sent;
        received[route.host]! += x.royalty;
        received[i]! -= x.royalty;
        connected += x.delivered;
        delivered += x.used;
      }
      let called = 0;
      for (let j = begin; j < begin + n; j++) {
        called += operating[j]!;
        operating[j]! *= 1 - p.energyWear;
        operating[offset + j]! *= 1 - p.energyWear;
      }
      if (!close(connected, called) || !close(r.energy.capacity.imported, connected - home) ||
          !close(r.energy.capacity.remote, home) || !close(r.energy.supply.remote, homeDelivered) ||
          !close(r.energy.supply.imported, delivered - homeDelivered)) fail('consumer grid disagrees with delivered supply');
      return bill;
    });
    rows.forEach((r, i) => {
      const rent = billed[i]!;
      const sites = r.energy.sites;
      if (!close(sites.imported, rent.imported) || !close(sites.hosted, rent.hosted) || !close(sites.remote, rent.remote)) {
        error('site-rents', year, 'site payments disagree with transmission contracts', inputs[i]!.iso3);
      }
      if (!close(r.energy.remoteSourceTwh, remote[i]!) || !close(r.energy.hostedTwh, hosted[i]!) || !close(r.energy.energyRoyalties, received[i]!)) {
        error('energy-trade', year, 'foreign generation or income differs from contracts', inputs[i]!.iso3);
      }
    });
    return bills;
  });
  checkSites(result, orders, error);
  return all;
}
