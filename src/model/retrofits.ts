import type { Params } from './params';
import type { CountryYear } from './types';

export interface RetrofitAccount {
  /** Opening productive equipment in dollars at fixed fabrication costs. */
  stock: number;
  /** Annual full-shift plant load, before upgrades or the technology trend. */
  referenceTwh: number;
  /** Electricity per unit vs. the same plant without the upgrades. */
  intensity: number;
  /** TWh avoided at the current output, holding operating hours fixed. */
  avoidedTwh: number;
  /** Actual dollars including materials and workshop charges. */
  investment: number;
  /** Recent marginal connection costs used in the investment decision. */
  expectedPerMwh: number;
}

/** One-off electricity spikes need not last over a project's lifetime.
 * Use only connection prices known when the annual credit auction opens. */
export function expectedElectricity(history: CountryYear[], p: Params) {
  const count = Math.min(history.length, p.retrofits.priceYears);
  if (!count) return p.retrofits.pricePerKwh;
  let log = 0;
  for (let age = 1; age <= count; age++) {
    const price = history[history.length - age]!.energy.newSupplyCostPerMwh / 1000;
    if (price <= 0) return 0;
    log += Math.log(price);
  }
  return Math.exp(log / count);
}

/** For unmodified annual load D and installed efficiency equipment H,
 * electricity use relative to ordinary plant is
 *
 *     z = (1 + a H / (D b))^(-1/a),
 *
 * where a = (1 - elasticity)/elasticity and b is the reference project
 * cost per annual kWh avoided. The first kWh is cheapest. At the optimum,
 * marginal annual power saving equals the annual cost of the equipment.
 * Faster production spreads a fixed amount of equipment more thinly. */
export function retrofitCurve(referenceTwh: number, p: Params) {
  const { pricePerKwh, elasticity } = p.retrofits;
  const b = pricePerKwh / (p.requiredReturn + p.processing.wear);
  const a = elasticity > 0 ? (1 - elasticity) / elasticity : 0;
  const scale = b * referenceTwh * 1e9;
  const intensity = (stock: number) => scale && a ? Math.exp(-Math.log1p(a * stock / scale) / a) : 1;
  function bid(
    stock: number, pending: number, price: number, technology: number, unitCost: number, hurdle: number,
  ) {
    const future = stock * (1 - p.processing.wear) + pending;
    const cost = unitCost * (hurdle + p.processing.wear);
    if (!a || !scale || price <= 0) return { order: 0, first: 0, cost };
    const value = price * technology / b;
    const first = value * intensity(future) / (1 + a * future / scale);
    if (first <= cost) return { order: 0, first, cost };
    const target = scale / a * Math.expm1((1 - elasticity) * Math.log(value / cost));
    return { order: Math.max(0, target - future), first, cost };
  }
  return { referenceTwh, intensity, bid };
}
