import { farmEstimate, foodFit, foodSource, openingPrice } from '../data/food';
import { MIN_GENERAL_BUDGET_SHARE } from './consumption';
import { clearingPrice } from './tech';

export interface FoodYear {
  /** Share of the grocery price attributable to farm production. */
  farm: number;
  /** Price of the retail basket, relative to the reference in general goods. */
  retail: number;
  /** Reference grocery cost per person per day in 2026 purchasing power. */
  cost: number | null;
  /** Availability per person per day at retail, before household waste. */
  calories: number | null;
  protein: number | null;
  /** Whole-country demand and locally produced volume at opening farm prices. */
  quantity: number;
  production: number;
  /** Local harvest and processing consumed at home, at opening prices. */
  home: number;
  /** Fraction of the desired food volume affordable after budget rationing. */
  fill: number;
}

/** Anchor observed household spending in constant 2021 PPP dollars to
 * local consumption in general goods. Only the ratio of simulated levels
 * is used, since the national accounts include government consumption. */
export function foodReference(iso: string, spending: number, farmSpend: number, crossing = 0) {
  const source = foodSource(iso);
  const x = source.spending?.value ?? spending / openingPrice;
  const farm = source.margin?.farm ?? farmEstimate(x);
  const start = x / (x + foodFit.scale);
  return { source, farm, spending, farmSpend, start, crossing };
}

type Reference = ReturnType<typeof foodReference>;
export interface FoodBid { factor: number; fixed: number; variable: number }

/** A = X / (X + K) for purchasing power X at retail and fitted K.
 * The desired farm volume is Q0 × (A/A0)^elasticity. Precompute
 * A0/A = fixed + variable × farm price for each iteration. */
export function foodBid(r: Reference, population: number, consumption: number): FoodBid {
  const unit = (1 - r.start) * r.spending * population / consumption;
  return {
    factor: r.farmSpend * population,
    fixed: r.start + unit * (1 - r.farm), variable: unit * r.farm,
  };
}

export function foodQuantity(bid: FoodBid, price: number) {
  return bid.factor * (bid.fixed + bid.variable * price) ** -foodFit.volume;
}

export function retailCost(farm: number, price: number) {
  return 1 + farm * (price - 1);
}

/** The product of export/home and import/home ratios measures
 * cross-hauling. Hold this country-specific preference fixed as supply
 * S and purchases D change. Solve (S-H)(D-H) = crossing × H² for
 * domestic sourcing H, using the stable root including crossing = 1. */
export function localFood(s: number, d: number, crossing: number) {
  if (!crossing || !s || !d) return Math.min(s, d);
  return 2 * s * d / (s + d + Math.sqrt((s - d) ** 2 + 4 * crossing * s * d));
}

export function foodAccount(
  ref: Reference, bid: FoodBid, price: number, costIndex: number, quantity: number, production: number,
): FoodYear {
  const ratio = 1 / (bid.fixed + bid.variable * price);
  const desired = bid.factor * ratio ** foodFit.volume;
  const fill = desired ? Math.min(1, quantity / desired) : 1;
  const { farm, source } = ref;
  const retail = retailCost(farm, price);
  return {
    farm, retail, quantity, production, fill, home: localFood(production, quantity, ref.crossing),
    cost: source.basket ? source.basket.value * openingPrice * retail / costIndex : null,
    calories: source.calories ? source.calories.value * ratio ** foodFit.calories.elasticity * fill : null,
    protein: source.protein ? source.protein.value * ratio ** foodFit.protein.elasticity * fill : null,
  };
}

/** Clear current farm and factory production. Income and the other
 * sector's price stay fixed for this scalar step. A budget shortfall
 * scales both contested expenditures in the same proportion. */
export function clearFood(
  bids: FoodBid[], consumption: number[], travel: number[], housing: number, capacity: number, supplyPower: number,
  synthetic: number, initial: number,
) {
  const cap = 1 - housing - MIN_GENERAL_BUDGET_SHARE;
  function balance(price: number) {
    let desired = 0, slope = 0;
    for (let i = 0; i < bids.length; i++) {
      const bid = bids[i]!, expense = bid.variable * price;
      const base = bid.fixed + expense;
      const volume = bid.factor * base ** -foodFit.volume;
      const own = volume * price / consumption[i]!;
      const joint = own + travel[i]!;
      const elasticity = foodFit.volume * expense / base;
      if (joint <= cap) {
        desired += volume;
        slope += volume * elasticity;
      } else {
        const limited = volume * cap / joint;
        desired += limited;
        slope += limited * (elasticity + (1 - elasticity) * own / joint);
      }
    }
    const farm = capacity * price ** supplyPower;
    return { gap: desired - farm - synthetic, slope: slope + supplyPower * farm, desired };
  }
  // Newton in log price. The original, monotone market equation is
  // used for a bracketed search on unusually large or flat steps.
  let price = initial;
  for (let step = 0; step < 8; step++) {
    const { gap, slope, desired } = balance(price);
    if (Math.abs(gap) <= 1e-12 * desired) return price;
    const change = gap / slope;
    if (!(Math.abs(change) < 3)) break;
    price *= Math.exp(change);
  }
  return clearingPrice((p) => balance(p).gap, initial);
}
