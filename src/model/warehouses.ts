/** Sellers keep title to unsold metal. A stored tonne earns no revenue
 * until delivery and never goes through the mine or smelter twice.
 * Quantities use the same fixed-price tonne units as metal-mix. */
export interface Lots {
  supply: number[][];
  /** Part arising at new mines and recyclers, so a sale of old stock
   * goes to the right owner and is assessed at the original rate. */
  processing: number[][];
  available: number[];
}

function scaleLots(x: Lots, factors: number[]): Lots {
  const scale = (row: number[]) => row.map((v, j) => v * factors[j]!);
  return { supply: x.supply.map(scale), processing: x.processing.map(scale), available: scale(x.available) };
}

export function warehouse(production: Lots, carry: Lots | undefined, prices: number[], days: number) {
  const fraction = days / 365;
  const opening = carry ?? scaleLots(production, prices.map(() => fraction));
  const combine = (x: number[], y: number[]) => x.map((v, j) => v + y[j]!);
  const gross: Lots = {
    supply: production.supply.map((row, i) => combine(row, opening.supply[i]!)),
    processing: production.processing.map((row, i) => combine(row, opening.processing[i]!)),
    available: combine(production.available, opening.available),
  };
  // At normal prices stock/sales equals the target cover. At a premium
  // to the expected future price, sell more of what is actually on hand.
  const strike = prices.map((price) => fraction * price);
  return {
    opening, gross, strike,
    close: (release: number[]) => scaleLots(gross, release.map((s) => 1 - s)),
  };
}

export function saleFraction(price: number, strike: number) {
  return price / (price + strike);
}

/** For component j, demand is proportional to (inverse_j/z_j)^sigma,
 * where z is the relative price. Supply sold is spot/(spot + strike).
 * The product of sold fraction and (z_j/inverse_j)^sigma is therefore
 * common to all metals. Normalize the ordinary CES bundle to cost one.
 * Joint Newton steps in logs need just a weighted average, since each
 * component only couples to the others through this normalization. */
export function warehouseQuotes(
  inverse: number[], ordinary: number[], sigma: number, initial: number[], level: number, strike: number[],
) {
  const z = [...initial], n = z.length;
  const elasticity = new Float64Array(n), gap = new Float64Array(n);
  const cobb = Math.abs(1 - sigma) < 1e-8;
  for (let iteration = 0; iteration < 32; iteration++) {
    let mass = 0, logCost = 0, weightedGap = 0, weight = 0;
    for (let j = 0; j < n; j++) {
      const rate = z[j]!;
      const sold = saleFraction(level * rate, strike[j]!);
      const slope = elasticity[j] = sigma + 1 - sold;
      const residual = gap[j] = Math.log(sold) + sigma * Math.log(rate / inverse[j]!);
      const share = ordinary[j]! * (cobb ? 1 : rate ** (1 - sigma));
      mass += share;
      if (cobb) logCost += share * Math.log(rate);
      weight += share / slope;
      weightedGap += residual * share / slope;
    }
    if (!cobb) logCost = Math.log(mass) / (1 - sigma);
    const target = (weightedGap - logCost * mass) / weight;
    let error = 0;
    for (let j = 0; j < n; j++) {
      const step = (target - gap[j]!) / elasticity[j]!;
      z[j] = z[j]! * Math.exp(step);
      error = Math.max(error, Math.abs(step));
    }
    if (error <= 1e-11) return z;
  }
  throw new RangeError('Stored and newly produced metal did not clear at consistent relative prices');
}

/** Quantities and log-price derivative, in ordinary metal baskets.
 * Keep mix fixed during the scalar price step, then re-clear the mix. */
export interface SaleCurve { gross: number[]; strike: number[]; relative: number[] }
export function released(curve: SaleCurve, price: number) {
  let sales = 0, slope = 0;
  for (let j = 0; j < curve.gross.length; j++) {
    const z = curve.relative[j]!;
    const part = saleFraction(price * z, curve.strike[j]!);
    const volume = z * curve.gross[j]! * part;
    sales += volume;
    slope += volume * (1 - part);
  }
  return { sales, slope };
}
