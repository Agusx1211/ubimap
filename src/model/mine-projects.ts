import { reserveYears } from '../data/deposits';
import { metals } from '../data/metals';
import { deliveryYears } from './construction';
import { kwhByMetal } from './extraction';
import { orePurchases, oreSales, type OreDemand } from './materials';
import { newDeposits, sum, value } from './metal-mix';
import type { Params } from './params';
import { clearingPrice } from './tech';
import type { CountryInput } from './types';

const empty = () => metals.map((): number => 0);

/** Tonnes valued at fixed opening prices. A change in the relative
 * price of copper can attract new projects. It cannot turn a commissioned
 * nickel facility, or an unfinished order for one, into a copper mine. */
export interface MinePosition {
  active: number[];
  pending: number[];
  extracted: number[];
}

export interface MineYear extends MinePosition {
  proposed: number[];
  paid: number[];
  completed: number[];
  produced: number[];
}

export class MineBook {
  opening: MinePosition = { active: empty(), pending: empty(), extracted: empty() };
  private due: number[][] = [];
  private paid = empty();

  /** The grid contract sets the dates, including all fractional deliveries. */
  schedule(quantity: number, years: number, mix: number[]) {
    if (!quantity) return;
    if (!(quantity > 0 && years >= 1 && Number.isFinite(quantity + years)) ||
        mix.length !== metals.length || mix.some(x => !(x >= 0)) || Math.abs(sum(mix) - 1) > 1e-8) {
      throw new RangeError('Invalid mine project');
    }
    for (const [age, units] of deliveryYears(quantity, years)) {
      const lot = this.due[age - 1] ??= empty();
      for (let j = 0; j < mix.length; j++) {
        const amount = units * mix[j]!;
        lot[j] = lot[j]! + amount;
        this.paid[j] = this.paid[j]! + amount;
      }
    }
  }

  close(proposed: number[], produced: number[], wear: number): MineYear {
    const { active, extracted } = this.opening;
    const completed = this.due.shift() ?? empty();
    const flow = { ...this.opening, proposed, paid: this.paid, completed, produced };
    const pending = empty();
    for (const lot of this.due) if (lot) {
      for (let j = 0; j < pending.length; j++) pending[j] = pending[j]! + lot[j]!;
    }
    this.opening = {
      active: active.map((x, j) => x * (1 - wear) + completed[j]!),
      extracted: extracted.map((x, j) => x + produced[j]!),
      pending,
    };
    this.paid = empty();
    return flow;
  }
}

/** Average of the marginal cost curve over a specific block. The
 * exponents apply to tonnes per year and cumulative extraction divided
 * by reserve years, both relative to the local resource opportunity. */
export function blockGrade(start: number, block: number, stock: number, elasticity: number) {
  if (stock <= 0) return 1;
  const first = 1 + start / stock;
  const width = block / (stock + start);
  const a = 1 + elasticity;
  return first ** elasticity * (width > 0 ? Math.expm1(a * Math.log1p(width)) / (a * width) : 1);
}

export function mineEndowments(c: CountryInput, p: Params) {
  const scale = p.worldMetalSales * c.mineralPotential * (c.reserveCoverage ?? 1);
  return newDeposits(c).map(weight => weight * scale);
}

export interface OreRegion {
  country: CountryInput;
  position: MinePosition;
  productivity: number;
  power: number;
  /** Observed conversion of expansion proposals into paid starts. */
  fill: number;
  /** One shared financing estimate across the local deposits. */
  cash: number;
  plant: number;
  gridPerKwh: number;
  annualPlant: number;
  tariff: number;
}

function prepare(r: OreRegion, relative: number[], kwh: number[], p: Params) {
  const { active, pending, extracted } = r.position;
  const { wear, oreElasticity: e } = p.processing;
  const sites = mineEndowments(r.country, p);
  const fields = sites.map((stock, j) => {
    const depleted = extracted[j]! / reserveYears[j]!;
    const surviving = active[j]! * (1 - wear);
    const committed = surviving + pending[j]!;
    const rate = relative[j]! * r.productivity / p.mineralBackstop;
    const operating = blockGrade(depleted, active[j]!, stock, e);
    const queue = blockGrade(depleted + surviving, pending[j]!, stock, e);
    const future = blockGrade(depleted, committed, stock, e);
    const cost = p.mineralBackstop / r.productivity + r.annualPlant + r.tariff * kwh[j]!;
    const capex = r.plant + r.gridPerKwh * kwh[j]!;
    // Invert marginal cost at price p. New capacity is stock ×
    // max(0, slope × p^(1/e) − first). Integrating the same curve
    // gives the cash needed for each additional block of capacity.
    const slope = (relative[j]! / cost) ** (1 / e);
    const first = stock > 0 ? 1 + (depleted + committed) / stock : 1;
    return {
      stock, active: active[j]!, committed, operating, queue, cost, slope, first,
      depth: depleted + committed, today: rate / operating, later: rate / future,
      intercept: stock * capex * first ** (1 + e) / (1 + e),
      coefficient: stock * capex * slope ** (1 + e) / (1 + e),
    };
  });

  // Finance the highest return blocks first. Each occupied deposit
  // spends coefficient × x − intercept, where x = p^((1+e)/e).
  // Removing unprofitable sites can only reduce the cutoff. At most
  // one removal per field is needed. No metal gets its own copy of cash.
  let ceiling = Infinity;
  for (let pass = 0; pass <= fields.length; pass++) {
    let a = 0, b = 0;
    for (const f of fields) if (f.coefficient * ceiling > f.intercept) {
      a += f.coefficient;
      b += f.intercept;
    }
    if (!a || r.cash <= 0) { ceiling = 0; break; }
    const next = (r.cash + b) / a;
    if (next === ceiling) break;
    ceiling = next;
  }
  return {
    fields, ceiling: ceiling ** (1 / (1 + e)), power: r.power, fill: r.fill,
    mix: newDeposits(r.country), pendingKwh: pending.reduce((s, x, j) => s + x * kwh[j]! * fields[j]!.queue, 0),
  };
}

/** The auction buys a share of the equipment for each tender. The
 * first dollars go to the richer part of each deposit. Invert the
 * integrated grade curve to get commissioned tonnes from that share.
 * For a complete tender the two measures coincide. */
function tender(
  fields: ReturnType<typeof prepare>['fields'], proposed: number[], buying: number[], grades: number[],
  relative: number[], price: number, e: number,
) {
  const order = sum(proposed);
  const a = e / (1 + e);
  const costs = proposed.map((q, j) => q * grades[j]!);
  const margin = fields.map((f, j) => ({
    first: buying[j]! * grades[j]! * price * relative[j]! / f.first ** e,
    rise: f.stock > 0 ? (1 + e) * costs[j]! / (f.stock * f.first ** (1 + e)) : 0,
    base: f.stock * f.first,
  }));
  function volume(j: number, fraction: number) {
    const m = margin[j]!;
    return m.base * Math.expm1(Math.log1p(fraction * m.rise) / (1 + e));
  }
  function capacity(funded: number) {
    if (funded <= 0 || !order) return 0;
    if (funded >= order) return order;
    let q = 0;
    for (let j = 0; j < margin.length; j++) q += volume(j, funded / order);
    return q;
  }
  const grade = value(buying, grades);
  function settle(funded: number) {
    if (funded <= 0 || !order) return { capacity: 0, mix: buying, grade };
    if (funded >= order) return { capacity: order, mix: buying, grade };
    const q = proposed.map((_, j) => volume(j, funded / order));
    const total = sum(q);
    return { capacity: total, mix: q.map(x => x / total), grade: funded * grade / total };
  }
  // Marginal gross receipts decline as contracts reach lower grades.
  // The invoice, connection and annual equipment cost all scale in the
  // same proportion, so this demand applies in both resource auctions.
  const forward = sum(margin.map(m => m.first));
  const marginalCost = buying.reduce((s, w, j) => s + w * grades[j]! * fields[j]!.cost, 0);
  const terms = margin.filter(m => m.first > 0 && m.rise > 0);
  const last = sum(terms.map(m => m.first * (1 + m.rise) ** -a));
  const steepest = terms.reduce((s, m) => Math.max(s, m.rise), 0);
  function quantityAtPremium(extra: number) {
    const target = marginalCost + extra;
    if (target >= forward || !order) return 0;
    if (target <= last) return order;
    // The steepest individual curve supplies a lower bound. Convexity
    // keeps each Newton step below the root.
    let share = ((forward / target) ** (1 / a) - 1) / steepest;
    for (let step = 0; step < 32; step++) {
      let receipts = 0, slope = 0;
      for (const m of terms) {
        const scale = 1 + share * m.rise;
        const revenue = m.first * scale ** -a;
        receipts += revenue;
        slope += revenue * m.rise / scale;
      }
      if (receipts <= target * (1 + 1e-11)) break;
      share += (receipts - target) / (a * slope);
    }
    return Math.min(1, share) * order;
  }
  return { forward, marginalCost, grade, quantityAtPremium, settle, capacity };
}

export function oreContracts(
  regions: OreRegion[], relative: number[], forecast: OreDemand, p: Params,
) {
  const kwh = kwhByMetal(p.metalMwhPerTonne);
  const e = p.processing.oreElasticity;
  const sites = regions.map(r => prepare(r, relative, kwh, p));
  function shortage(price: number, forward: boolean) {
    const demand = orePurchases(forecast, price, p.demandElasticity.mineral);
    let supply = forecast.conventional + forecast.scrap;
    const depth = forward ? price ** (1 / e) : 0;
    for (const site of sites) {
      let output = 0;
      const limit = Math.min(depth, site.ceiling);
      for (let j = 0; j < relative.length; j++) {
        const f = site.fields[j]!;
        // A financed project is a commitment. For competition from bids
        // still to be made, use observed contract awards.
        const volume = forward
          ? f.committed * Math.min(1, price * f.later) + f.stock * Math.max(0, limit * f.slope - f.first) * site.fill
          : f.active * Math.min(1, price * f.today);
        output += volume * relative[j]!;
      }
      supply += output * site.power;
    }
    return demand - (forward ? supply : oreSales(forecast, supply, price, p.metalStockDays));
  }
  const operatingPrice = clearingPrice(price => shortage(price, false));
  const clearing = clearingPrice(price => shortage(price, true), operatingPrice);
  return sites.map(({ fields, ceiling, pendingKwh, mix }) => {
    const limit = Math.min(clearing ** (1 / e), ceiling);
    const shifts = fields.map(f => f.active * Math.min(1, operatingPrice * f.today));
    const proposed = fields.map(f => f.stock * Math.max(0, limit * f.slope - f.first));
    const run = sum(shifts), order = sum(proposed);
    const running = run > 0 ? shifts.map(q => q / run) : mix;
    const buying = order > 0 ? proposed.map(q => q / order) : mix;
    const grades = fields.map((f, j) => blockGrade(f.depth, proposed[j]!, f.stock, e));
    return {
      operatingPrice, clearing, run, order, proposed, running, buying, pendingKwh,
      runningKwh: shifts.reduce((s, x, j) => s + x * fields[j]!.operating * kwh[j]!, 0),
      orderKwh: buying.reduce((s, w, j) => s + w * grades[j]! * kwh[j]!, 0),
      ...tender(fields, proposed, buying, grades, relative, clearing, e),
    };
  });
}
