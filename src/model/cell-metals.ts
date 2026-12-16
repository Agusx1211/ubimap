import { sodiumCell, sodiumMetalRatio } from '../data/equipment';
import { materialKinds } from './line-metals';
import { baskets, type priceMix } from './metal-mix';
import type { Params } from './params';

const lfp = materialKinds.indexOf('storage');
const sodium = materialKinds.length;
type Mix = ReturnType<typeof priceMix>;

/** Prices are solved for separate cell designs even though they provide
 * the same kWh of storage. Each can respond to relative material prices. */
export const cellBaskets = (p: Params) => [...baskets(p), sodiumCell.weights];

export function splitBatteries(original: number[], lithiumShare: number) {
  const orders = original.slice();
  orders[lfp] = original[lfp]! * lithiumShare;
  orders.push(original[lfp]! * (1 - lithiumShare) * sodiumMetalRatio);
  return orders;
}

/** All pack bills use one kWh of LFP service as the unit of account.
 * Translate the second recipe to that same basis before comparison. */
export function cellQuotes(prices: number[]) {
  return { lfp: prices[lfp]!, sodium: sodiumMetalRatio * prices[sodium]! };
}

/** Recombine the two kinds after settlement. Use exactly the shares
 * purchased for operating stocks, future recycling and fabrication.
 * Never average ingredients before applying the substitution elasticity. */
export function blendBatteries(market: Mix, lithiumShare: number): Mix {
  const alternate = sodiumMetalRatio * (1 - lithiumShare);
  const average = (a: number, b: number) => lithiumShare * a + alternate * b;
  const blend = (values: number[]) => {
    const combined = values.slice(0, sodium);
    combined[lfp] = average(values[lfp]!, values[sodium]!);
    return combined;
  };
  const recipes = market.recipes.slice(0, sodium);
  const other = market.recipes[sodium]!;
  recipes[lfp] = recipes[lfp]!.map((x, j) => average(x, other[j]!));
  return { ...market, recipes, hardware: blend(market.hardware), equipmentMass: blend(market.equipmentMass),
    weight: (goods, orders) => market.weight(goods, splitBatteries(orders, lithiumShare)) };
}


/** The choice of collector metal moves its own price. Holding total
 * storage weight fixed, clear that choice before quoting the rest of
 * the market. In a thin lithium market a tiny change in copper prices
 * can otherwise send an entire order back and forth between recipes.
 *
 * The inverse demand system weights physical orders by unit cost^sigma.
 * The sodium quantities are expressed in units of their own recipe. */
export function clearCollectors<T extends { cells: { lithiumShare: number } }>(
  shares: number[], sigma: number, price: (weights: number[]) => Mix, buy: (quotes: number[]) => T,
) {
  const capacity = shares[lfp]! + shares[sodium]!;
  const trial = (fraction: number) => {
    const weights = shares.slice();
    weights[lfp] = capacity * fraction;
    weights[sodium] = capacity * (1 - fraction);
    const rawMix = price(weights);
    const order = buy(rawMix.hardware);
    const x = order.cells.lithiumShare;
    const a = x * rawMix.hardware[lfp]! ** sigma;
    const b = (1 - x) * sodiumMetalRatio * rawMix.hardware[sodium]! ** sigma;
    return { rawMix, order, fraction, gap: a / (a + b) - fraction };
  };
  if (capacity === 0) return trial(0);
  // Most markets use just one type of cell. Start at its endpoint.
  const first = trial(shares[lfp]! > shares[sodium]! ? 1 : 0);
  if (first.gap === 0) return first;
  const second = trial(1 - first.fraction);
  if (second.gap === 0) return second;
  let left = first.fraction === 0 ? first : second;
  let right = first.fraction === 1 ? first : second;
  // Secants on smooth stretches, with regular bisection across kinks.
  for (let k = 0; k < 150; k++) {
    const share = k % 3 === 2 ? 0.5 : left.gap / (left.gap - right.gap);
    const next = left.fraction + share * (right.fraction - left.fraction);
    const mid = trial(next);
    if (Math.abs(mid.gap) * capacity < 1e-13) return mid;
    if (mid.gap > 0) left = mid;
    else right = mid;
    if (right.fraction - left.fraction <= 2 * Number.EPSILON) break;
  }
  return Math.abs(left.gap) < Math.abs(right.gap) ? left : right;
}
