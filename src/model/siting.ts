import { deliveryYears, leadTime, type Quantities } from './construction';
import type { GridState } from './grid';
import type { Contract, LineBill, LineOrder } from './interconnect';
import type { Params } from './params';
import { solarLandPerTwh } from './tech';
import type { CountryInput } from './types';
import type { WindSite, WindStart } from './wind';

/** Annual reservation rents are sorted from the least expensive sites.
 * At reference rent an anchor fraction a is willing. Raising the offer R
 * opens a share 1 - (1 + R / scale)^-2 of the permitted resource. The
 * marginal cost diverges at complete occupation, while the mean remains
 * finite. Integrate over the exact incremental block instead of charging
 * the marginal lease on every existing project. */
export function rentMultiple(anchor: number, booked: number, addition: number, room: number) {
  if (!(room > 0) || booked >= room) return 0;
  const from = Math.max(0, booked) / room;
  const to = Math.min(1, (booked + addition) / room);
  const a = Math.sqrt(1 - from), b = Math.sqrt(1 - to);
  // 2/(a+b)-1 with no loss of precision for very small fractions.
  return (from / (1 + a) + to / (1 + b)) / ((a + b) * (1 / Math.sqrt(1 - anchor) - 1));
}

export interface Lease {
  /** Physical room and existing commitments in annual TWh. */
  room: number;
  booked: number;
  /** Annual dollars per source TWh at the reference occupancy. */
  base: number;
  anchor: number;
  /** Existing applicants in the first price enquiry, by source TWh. */
  enquiry?: { total: number; byBuyer: Map<number, number> };
  /** Expected mean cost of acquiring a new block. */
  quote: number;
}

export function leaseOffer(base: number, anchor: number, booked: number, room: number, addition: number): Lease {
  return { base, anchor, booked, room, quote: base * rentMultiple(anchor, booked, addition, room) };
}

/** A buyer will sign only on plots whose reservation rent is covered
 * by its offer. Invert the marginal curve, including plots under option
 * for earlier projects. Expm1 keeps small blocks accurate. */
export function affordableSupply(site: Lease, price: number) {
  if (price < 0) return 0;
  if (!site.base) return Math.max(0, site.room - site.booked);
  const fraction = -Math.expm1(-2 * Math.log1p(price / site.base * (1 / Math.sqrt(1 - site.anchor) - 1)));
  return Math.max(0, site.room * fraction - site.booked);
}

export interface Application {
  /** Willingness to pay in dollars per TWh at the generator. */
  offer: number;
  requested: number;
  approved: number;
}

/** Match the highest bids against the cheapest remaining sites. Equal
 * bids share the marginal block proportionally. Every approved buyer
 * covers the reservation rent of even the last plot. Buyers pool sites
 * and pay their mean cost, which falls if some financing falls through. */
export function clearLeases(site: Lease, bids: Application[]) {
  bids.sort((a, b) => b.offer - a.offer);
  let sold = 0;
  for (let first = 0; first < bids.length;) {
    const price = bids[first]!.offer;
    let end = first, requested = 0;
    while (end < bids.length && bids[end]!.offer === price) requested += bids[end++]!.requested;
    const free = affordableSupply(site, price) - sold;
    const approved = free > 1e-12 * Math.max(1, site.room) ? Math.min(free, requested) : 0;
    for (let j = first; j < end; j++) bids[j]!.approved = requested ? bids[j]!.requested * (approved / requested) : 0;
    sold += approved;
    first = end;
  }
  return site.base * rentMultiple(site.anchor, site.booked, sold, site.room);
}

export interface SiteOrder {
  /** TWh per year committed on existing roofs. No ground lease. */
  roofs: number;
  /** Annual payments valued at signing or in the current production year. */
  solar: number;
  wind: number;
  offshore: number;
}

export interface SiteAccount {
  operating: SiteOrder;
  signed: SiteOrder;
  /** Buyer-side value of one fully utilized TWh before site payments. */
  valuePerTwh: number;
  /** Annual claims on lines, in the same units as rents on local plants. */
  hosted: number;
  imported: number;
  remote: number;
  paid: number;
  received: number;
}

const kinds = ['roofs', 'solar', 'wind', 'offshore'] as const;
const empty = (): SiteOrder => ({ roofs: 0, solar: 0, wind: 0, offshore: 0 });

/** New leases start paying only when the associated plant and its storage
 * have both arrived. Retired capacity releases its obligation.
 * Carry a fixed fraction of the output the connection supports. A
 * payment of $3m on $20m/TWh earns the proceeds of 0.15 TWh each year.
 * Landlords then share the upside and the risk of lost utilization. */
export class SiteLedger {
  private due: SiteOrder[] = [];
  private operating = empty();

  opening(valuePerTwh = 1): SiteOrder {
    const { roofs, solar, wind, offshore } = this.operating;
    return { roofs, solar: solar * valuePerTwh, wind: wind * valuePerTwh, offshore: offshore * valuePerTwh };
  }
  reservedRoofs(survival: number) {
    return this.operating.roofs * survival + this.due.reduce((s, x) => s + x.roofs, 0);
  }

  advance(order: SiteOrder, factor: number, p: Params, valuePerTwh = 1) {
    for (const k of kinds) {
      const years = Math.max(leadTime(k === 'roofs' ? 'solar' : k, factor, p), leadTime('storage', factor, p));
      const units = k === 'roofs' ? order[k] : order[k] / valuePerTwh;
      for (const [t, part] of deliveryYears(units, years)) {
        (this.due[t - 1] ??= empty())[k] += part;
      }
    }
    const commissioned = this.due.shift() ?? empty();
    for (const k of kinds) this.operating[k] = (1 - p.energyWear) * this.operating[k] + commissioned[k];
  }
}

export function siteAccount(operating: SiteOrder, signed: SiteOrder, hosted: number, imported: number, remote: number, valuePerTwh: number): SiteAccount {
  const local = operating.solar + operating.wind + operating.offshore + remote;
  return { operating, signed, hosted, imported, remote, valuePerTwh, received: local + hosted, paid: local + imported };
}

export interface SiteTerms {
  /** Per annual TWh as generated at the source, before losses on a line. */
  farm: Lease;
  remote: Lease;
  turbine: Lease[];
  order: SiteOrder;
}

type Offer = { site: WindSite; free: number };

export function referenceDensity(countries: CountryInput[]) {
  const us = countries.find((c) => c.iso3 === 'USA');
  if (us) return us.gdp / us.landKm2;
  return countries.reduce((s, c) => s + c.gdp, 0) / countries.reduce((s, c) => s + c.landKm2, 0);
}

export function unusedRoofs(c: CountryInput, grid: GridState) {
  return Math.max(0, c.rooftopSolarTwh - (grid.roofs ?? grid.solar));
}

/** The reservation rent scale proxies competing economic uses by local
 * production per unit area relative to the opening US reference. */
export function priceSites(
  c: CountryInput, grid: GridState, wind: Offer[], p: Params, activity: number,
  own = 0, nearby = 0, remote = 0, turbines: WindStart[] = [], roofShare = 0,
): SiteTerms {
  const lease = p.siting;
  const order = empty();
  // A budget cut shrinks both kinds of installation in proportion.
  // Assigning the whole affordable block to roofs would erase leases
  // on paid land and replace the actual metal bill after clearing.
  order.roofs = own * roofShare;
  const remoteRoom = c.solarSites?.remoteTwh ?? 0;
  const nearRoom = grid.plots?.farmTwh ?? (c.solarPotentialTwh - c.rooftopSolarTwh - remoteRoom);
  const here = Math.max(0, grid.solar - (grid.roofs ?? c.rooftopSolarTwh)) + grid.hosted;
  const base = lease.cost * activity;
  const perTwh = solarLandPerTwh(c.solarCapacityFactor, c.solarOverbuild, c.solarDensity);
  const solar = base * lease.solarPerAcre * (1e6 / 4046.8564224) * perTwh;
  const farm = leaseOffer(solar, lease.solarAnchor, here, nearRoom, own - order.roofs + nearby);
  order.solar = (own - order.roofs) * farm.quote;
  const turbine: Lease[] = [];
  const starts = new Float64Array(c.windSites?.sites.length ?? 0);
  for (const [id, q] of turbines) starts[id]! += q;
  for (const { site, free } of wind) {
    const q = starts[site.id]!;
    const rate = leaseOffer(base * lease.windPerMw * 1000 * site.gw, lease.windAnchor, site.room - free, site.room, q);
    turbine[site.id] = rate;
    order[site.key] += rate.quote * q;
  }
  return { farm, remote: leaseOffer(solar, lease.solarAnchor, grid.remoteSource, remoteRoom, remote), turbine, order };
}

export interface Bids {
  solar: Quantities[];
  lines: LineBill[];
  links: Contract[][];
  turbines: WindStart[][];
}

export function siteMarket(countries: CountryInput[], grid: GridState[], wind: Offer[][], p: Params,
  activity: number[], bids?: Bids): SiteTerms[] {
  const local = new Float64Array(countries.length), remote = new Float64Array(countries.length);
  if (bids) for (const group of bids.links) for (const { route, delivered } of group) {
    (route.remote ? remote : local)[route.host]! += delivered * route.sent;
  }
  const terms = countries.map((c, i) => priceSites(c, grid[i]!, wind[i]!, p, activity[i]!,
    bids?.solar[i]!.solar, local[i], remote[i], bids?.turbines[i], bids?.lines[i]!.roofShare));
  const register = (site: Lease, buyer: number, amount: number) => {
    if (amount <= 0) return;
    const book = site.enquiry ??= { total: 0, byBuyer: new Map<number, number>() };
    book.total += amount;
    book.byBuyer.set(buyer, (book.byBuyer.get(buyer) ?? 0) + amount);
  };
  if (bids) for (const [i, group] of bids.links.entries()) {
    register(terms[i]!.farm, i, bids.solar[i]!.solar - terms[i]!.order.roofs);
    for (const { route, delivered } of group) {
      const t = terms[route.host]!;
      register(route.remote ? t.remote : t.farm, i, delivered * route.sent);
    }
  }
  return terms;
}

/** All claimants on a site pay the same blended rate on the new block. */
export function signLines(terms: SiteTerms[], lines: LineOrder[][]) {
  for (const group of lines) for (const order of group) {
    const s = terms[order.route.host]!;
    order.rent = (order.route.remote ? s.remote : s.farm).quote * order.route.sent * order.delivered;
  }
}
