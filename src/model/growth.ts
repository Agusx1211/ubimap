/** Bound exceptional growth observations at Tukey's outer whiskers.
 * Recompute from the countries available at each forecast date. */
export function trendLimits(values: number[]) {
  if (!values.length || values.some((v) => !Number.isFinite(v))) throw new RangeError('Growth sample must be finite');
  const sorted = [...values].sort((a, b) => a - b);
  const quartile = (q: number) => sorted[Math.floor(q * (values.length - 1))]!;
  const spread = quartile(0.75) - quartile(0.25);
  return { low: quartile(0.25) - 1.5 * spread, high: quartile(0.75) + 1.5 * spread };
}

export function remainingTrend(elapsedYears: number, halfLife: number) {
  return Math.pow(0.5, elapsedYears / halfLife);
}

/** Annual log growth in real output per working-age adult before new
 * automation. Fit the common intercept and the amount that persists. */
export interface GrowthFit {
  intercept: number;
  persistence: number;
}

export function ordinaryTrend(recent: number, fit: GrowthFit) {
  return fit.intercept + fit.persistence * recent;
}
