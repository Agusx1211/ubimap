export const average = (v: number[]) => v.reduce((s, n) => s + n, 0) / v.length;
export function median(values: number[]) {
  const x = [...values].sort((a, b) => a - b);
  return (x[Math.floor((x.length - 1) / 2)]! + x[Math.floor(x.length / 2)]!) / 2;
}

export interface Pair { x: number; y: number }

/** Huber regression by iteratively reweighted least squares. One
 * observation per country and forecast origin. The residual scale is the
 * median absolute residual relative to zero, in normal standard deviations. */
export function fitTrend(data: Pair[]) {
  if (data.length < 3 || !data.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))) {
    throw new RangeError('Fit requires at least three finite observations');
  }
  let weights = data.map(() => 1);
  let intercept = 0, persistence = 0;
  for (let step = 0; step < 100; step++) {
    let mass = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const [i, { x, y }] of data.entries()) {
      const w = weights[i]!;
      mass += w;
      sx += x * w;
      sy += y * w;
      sxx += x * x * w;
      sxy += x * y * w;
    }
    const variation = sxx - sx * sx / mass;
    const slope = variation > 1e-18 ? (sxy - sx * sy / mass) / variation : 0;
    const base = (sy - slope * sx) / mass;
    const residual = data.map(({ x, y }) => Math.abs(y - base - slope * x));
    const delta = Math.max(Math.abs(base - intercept), Math.abs(slope - persistence));
    intercept = base;
    persistence = slope;
    const scale = median(residual) / 0.67449;
    if ((step > 0 && delta < 1e-12) || residual.every((x) => x < 1e-14)) return { intercept, persistence };
    const breakpoint = 1.345 * Math.max(scale, 1e-14);
    weights = residual.map((r) => r <= breakpoint ? 1 : breakpoint / r);
  }
  throw new RangeError('Trend regression did not converge');
}

/** Errors are log differences times 100. A ratio and its reciprocal
 * have the same absolute miss. Keep signed bias visible as well. */
export function accuracy(errors: number[]) {
  if (!errors.length || !errors.every(Number.isFinite)) throw new RangeError('Missing historical comparisons');
  const misses = errors.map((x) => 100 * Math.abs(x));
  return {
    count: errors.length, mean: average(misses), median: median(misses),
    medianGap: median(errors.map((x) => Math.abs(Math.expm1(x)))),
    withinTen: errors.filter((x) => Math.abs(Math.expm1(x)) <= 0.1).length,
    rms: Math.sqrt(average(misses.map((x) => x ** 2))), bias: 100 * average(errors),
  };
}
