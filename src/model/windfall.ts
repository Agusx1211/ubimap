import type { WorldYear } from './types';
import { perFuel, fuels, type ByFuel } from '../data/fuels';
import type { FuelBalance } from './fuel';
import { metals } from '../data/metals';
import { byAsset, value } from './metal-mix';

/** Use only information available before contracting this year. Keep
 * absolute prices in the same general good as income and investment. */
export function normalPrices(history: WorldYear[], years: number) {
  const prior = history.slice(-years);
  const mean = (f: (w: WorldYear) => number) => prior.length ? prior.reduce((s, w) => s + f(w), 0) / prior.length : 1;
  return { fuel: perFuel((k) => mean((w) => w.fuels[k].price)), metals: metals.map((_, j) => mean((w) => w.metals[j]!.price)) };
}

/** Reprice today's actual metal inputs at yesterday's benchmark, keeping
 * their quantities fixed. Use the same mix for the two valuations to
 * avoid treating a new mine or a switch to aluminium as a price shock. */
export function replacementCosts(
  ordinary: number[], recipes: number[][], prices: ReturnType<typeof normalPrices>,
) {
  return { ordinary: value(ordinary, prices.metals), equipment: byAsset(recipes.map((a) => value(a, prices.metals))) };
}

/** Measure a producer's price shock for the same barrels, gas and coal
 * sold today. A fall in imported oil is not a gas exporter windfall. */
export function fuelWindfall(x: ByFuel<FuelBalance>, normal: ByFuel, prices: ByFuel) {
  let total = 0;
  for (const k of fuels) {
    const surplus = Math.max(0, x[k].extracted - x[k].used);
    if (surplus > 0) total += x[k].revenue - x[k].purchases - normal[k] * prices[k] * surplus;
  }
  return total;
}

export interface ResourceSaving {
  /** Export surplus gained or lost from metal and fuel price movements. */
  shock: number;
  /** Normal gross propensity out of income left after domestic transfers. */
  base: number;
  /** Adjusted propensity, before borrowing or investment placement. */
  rate: number;
}

/** A transitory terms-of-trade gain is more likely to be saved than a
 * permanent increase in production. Scale the response by the exposed
 * share of non-housing income. On a reversal, suspend some or all new
 * saving. This is not permission to spend undelivered investment returns,
 * withdraw borrowed funds or create income from a negative trade balance. */
export function resourceSaving(
  metalsNow: number, metalsNormal: number, fuelGain: number,
  income: number, base: number, marginal: number,
): ResourceSaving {
  const shock = Math.max(0, metalsNow) - Math.max(0, metalsNormal) + fuelGain;
  const exposed = income > 0 ? Math.min(1, shock / income) : 0;
  return { shock, base, rate: Math.max(0, base + Math.max(0, marginal - base) * exposed) };
}
