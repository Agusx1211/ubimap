import type { BuildKind, Quantities } from './construction';
import { emptyProjects } from './construction';

import { clearingPrice } from './tech';

export type WorkshopConstraint = 'no_bids' | 'workshops' | 'fabrication_power' | 'no_power';

export interface Workshop {
  /** Annual value of goods the industrial base can switch to making. */
  output: number;
  /** Annual electricity available after essential demand, and the part currently unused. */
  availableTwh: number;
  unusedTwh: number;
  /** Value of competing production powered by the contested part of the grid. */
  opportunityCost: number;
}

export interface Auction {
  constraint: WorkshopConstraint;
  /** Fabrication rate budgeted before the auction, then its actual clearing price. */
  expected: number;
  multiplier: number;
  volume: number;
  availableTwh: number;
  workshops: number;
  bids: number;
  requestedTwh: number;
}

/** The same share of manufacturers reviews component and workshop
 * costs each year. This affects designs and budgets, never sale prices. */
export function updateQuote(estimate: number, paid: number, years: number) {
  return estimate * (paid / estimate) ** (1 / years);
}

/**
 * Buyers submit physical orders and earmark fabrication budgets at the
 * expected rate. A surprise price increase reduces the quantities.
 * A price they already budgeted for does not ration the same order twice.
 * Ordinary workshops with different costs
 * of retooling enter when the premium covers their costs. Their aggregate
 * offer is V(1 - m^-e), with V the value of current manufacturing output.
 * V includes small producers, existing factories and powered robot work.
 * There is no prerequisite stock of last year's robot makers.
 *
 * A second, physical offer curve is the actual electricity available for
 * fabrication after basic services. Find the lowest price clearing both.
 * Production at the 2026 baseline is already in recorded national accounts.
 */
export function clearWorkshops(
  bids: number, requestedTwh: number, sites: Workshop[], elasticity: number, expected: number,
): { auction: Auction; shares: number[] } {
  const workshops = sites.reduce((s, site) => s + site.output, 0);
  const availableTwh = sites.reduce((s, site) => s + site.availableTwh, 0);
  const values = { bids, workshops, requestedTwh, availableTwh, expected };
  if (bids <= 0 || !sites.some((s) => s.output > 0 && (s.availableTwh > 0 || requestedTwh === 0))) {
    return { auction: { ...values, constraint: bids <= 0 ? 'no_bids' : 'no_power', multiplier: 1, volume: bids <= 0 ? 1 : 0 },
      shares: sites.map(() => 0) };
  }
  // Workshops need a local power contract. A region can win orders on
  // cheap unclaimed electricity or compensate other users for cutting back.
  // Never combine a workshop in one country with a free socket in another.
  const intensity = requestedTwh / bids;
  const fill = (price: number) => Math.min(1, expected / price);
  const offers = sites.map((s) => {
    const contested = Math.max(0, s.availableTwh - s.unusedTwh);
    const opportunity = contested > 0 ? intensity * s.opportunityCost / contested : 0;
    return (markup: number, entry: number) => {
      const room = s.unusedTwh + contested * (opportunity > 0 ? markup / (markup + opportunity) : 1);
      const power = intensity > 0 ? room / intensity : Infinity;
      const capacity = s.output * entry;
      return { value: Math.min(capacity, power), energyBound: power < capacity };
    };
  });
  const multiplier = clearingPrice((price) => {
    if (price <= 1) return bids;
    const entry = 1 - price ** -elasticity;
    let supply = 0;
    for (const offer of offers) supply += offer(price - 1, entry).value;
    return bids * fill(price) - supply;
  });
  const entry = 1 - multiplier ** -elasticity;
  const result = offers.map((offer) => offer(multiplier - 1, entry));
  const supplied = result.reduce((s, x) => s + x.value, 0);
  const limited = result.reduce((s, x) => s + (x.energyBound ? x.value : 0), 0);
  const constraint = limited > supplied / 2 ? 'fabrication_power' : 'workshops';
  return {
    auction: { ...values, constraint, multiplier, volume: fill(multiplier) },
    shares: result.map((s) => s.value / supplied),
  };
}

export type RobotConstraint = 'capability' | 'unprofitable' | 'power' | 'finance' | 'workshops' | 'fabrication_power' | 'construction' | 'demand';
export type GridConstraint = 'adequate' | 'land_and_fuel' | 'finance' | 'workshops' | 'fabrication_power' | 'construction';
export type MetalConstraint = 'conventional' | 'recycling' | 'construction' | 'ore_grade' | 'power' | 'finance' | 'fabrication_power' | 'workshops';

/** Counts at successive stages of one year's purchasing decisions.
 * Deliveries are a separate cohort and may exceed current orders. */
export const robotStages = ['desired', 'affordable', 'powered', 'bid', 'contracted'] as const;
export type RobotStages = Record<typeof robotStages[number], number>;
export interface RobotOrders extends RobotStages {
  /** Expected local equipment cost and price of adding a firm kWh/year. */
  machine: number;
  generation: number;
  /** Annual load across the initially affordable batch, including induced production. */
  demandTwh: number;
  /** Annual TWh left after previously committed uses, before new generation. */
  spareTwh: number;
}

export function robotGaps(order: RobotStages, paid: number) {
  return {
    capital: order.desired - order.affordable,
    power: order.affordable - order.powered,
    bids: order.powered - order.bid,
    manufacturing: order.bid - order.contracted,
    settlement: order.contracted - paid,
  };
}

export interface BuildReport {
  frontier: number;
  robots: RobotStages & { constraint: RobotConstraint; ordered: number; delivered: number };
  grid: { constraint: GridConstraint; desired: number; sited: number; bid: number; ordered: number; delivered: number };
  metals: {
    constraint: MetalConstraint; primary: number; lowGrade: number; recycled: number; orders: number; oreCost: number;
    desired: number; affordable: number; powered: number; bid: number; contracted: number; commissioned: number;
    operatingPrice: number; powerBidPrice: number; forwardPrice: number;
  };
  auction: Auction;
  buildTwh: number;
  rents: number;
}

export function mainConstraint<T extends string>(otherwise: T, gaps: [T, number][]): T {
  let answer = otherwise;
  let maximum = 1e-8;
  for (const [label, gap] of gaps) {
    if (gap > maximum) {
      maximum = gap;
      answer = label;
    }
  }
  return answer;
}

export const gridOutput = (q: Quantities) => q.solar + q.wind + q.offshore + q.transmitted + q.thermal + q.coalPlant + q.fusion + q.geothermal;
export function scaleOrder(input: Quantities, factor: number) {
  const result = emptyProjects();
  for (const key of Object.keys(result) as BuildKind[]) result[key] = input[key] * factor;
  return result;
}

