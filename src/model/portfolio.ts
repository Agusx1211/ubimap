import { fuels } from '../data/fuels';
import type { Quantities } from './construction';

export const productive = ['robots', 'compute', 'mines', 'lithium', 'food', 'retrofit', ...fuels] as const;
type Product = typeof productive[number];
export type Equipment = Pick<Quantities, Product>;
export interface Project {
  /** Expected receipts on the first additional unit and the annual cost
   * at which buying the final requested unit breaks even. */
  first: number;
  cost: number;
  /** Up-front funding and TWh for one unit, including its connection. */
  cash: number;
  twh: number;
  /** Optional economic demand at an extra annual cost per unit. */
  quantityAtPremium?: (extra: number) => number;
}
export type Valuations = Record<Product, Project>;

/** A country can have many times its annual savings in viable proposals.
 * Use actual marginal demand where available. Otherwise interpolate inverse revenue
 * between the first and last units of each proposed expansion. At share f,
 * 1 / revenue(f) = (1−f) / first + f / cost. Solve for the common extra
 * annual return needed per dollar or per TWh to fit the resource budget.
 * A project that is twice as big does not have twice the priority. */
export function allocateProjects(
  requested: Equipment, prices: Valuations, constraint: 'cash' | 'twh', available: number, use: (q: Equipment) => number,
): Equipment {
  const full = use(requested);
  if (full <= available) return { ...requested };
  const quantity: Equipment = { robots: 0, compute: 0, mines: 0, lithium: 0, food: 0, retrofit: 0, oil: 0, gas: 0, coal: 0 };
  // Upstream producers use their own fuel. Retrofits reduce power use.
  // Both need cash, equipment, metals and workshop power to build.
  for (const k of productive) if (!prices[k][constraint]) quantity[k] = requested[k];
  if (available <= 0) return quantity;
  let max = 0;
  for (const k of productive) {
    const p = prices[k];
    if (requested[k] > 0 && p[constraint] > 0) max = Math.max(max, (p.first - p.cost) / p[constraint]);
  }
  function fill(shadow: number, tie: number) {
    for (const k of productive) {
      const p = prices[k], extra = shadow * p[constraint];
      if (p[constraint] === 0) continue;
      if (p.quantityAtPremium && requested[k] > 0) {
        quantity[k] = extra > 0 ? Math.min(requested[k], p.quantityAtPremium(extra)) : requested[k];
        continue;
      }
      const margin = p.first - p.cost;
      const share = margin > 0 ? Math.max(0, 1 - extra / margin) * p.cost / (p.cost + extra) : tie;
      quantity[k] = requested[k] * share;
    }
    return use(quantity);
  }
  // With zero quoted surplus, builders are indifferent. Share the
  // remaining room in proportion to these bids only.
  const rationTies = fill(0, 0) <= available;
  const allocate = rationTies ? (x: number) => fill(0, x) : (x: number) => fill(max * (1 - x), 0);
  let low = 0, high = 1;
  for (let k = 0; k < 37; k++) {
    const mid = (low + high) / 2;
    if (allocate(mid) <= available) low = mid;
    else high = mid;
  }
  // At the exact break-even premium a demand curve can still return a
  // few ulps of a unit. If even that exceeds the budget, keep only the
  // projects that do not use this resource.
  if (allocate(low) > available) {
    for (const k of productive) if (prices[k][constraint]) quantity[k] = 0;
  }
  return quantity;
}
