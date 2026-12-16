/** Each cell is the mean in an equally populated slice of an earnings
 * distribution. Within one field their arithmetic mean is exactly one. */
export interface PayProfile {
  office: number[];
  physical: number[];
}
export interface PaySurvey {
  iso: string; year: number; source: string;
  /** National ratio of median to mean, and employee earnings Gini. */
  ratio: number; gini: number;
  counts?: string;
  /** Share, relative pay, median/mean, Gini in each of ISCO groups 1–9. */
  groups?: number[][];
}
export interface Deciles { year: number; lower: number; upper: number }
export interface WagePoint { pay: number; weight: number }

export const slices = 100;
const total = (a: number[]) => a.reduce((s, x) => s + x, 0);
export function unitMean(a: number[]) {
  const scale = a.length / total(a);
  return a.map(x => x * scale);
}

/** Use one power for ranks below the median and one for the upper tail.
 * Q(u) / median = (2u)^l or [2(1-u)]^-h. The lower and upper means,
 * relative to the median, are a=1/(1+l) and b=1/(1-h). Integrate each
 * slice, including the open-ended top. Never truncate the top wage.
 */
function powerCells(a: number, b: number, n: number) {
  if (!(a > 0 && a <= 1 && b >= 1 && n >= 2 && n % 2 === 0)) throw new RangeError('Check earnings powers');
  const q = new Array<number>(n);
  const half = n / 2;
  for (let j = 0; j < half; j++) {
    const low = j / half, high = (j + 1) / half;
    q[j] = a * half * (high ** (1 / a) - low ** (1 / a));
    q[n - j - 1] = b * half * (high ** (1 / b) - low ** (1 / b));
  }
  return unitMean(q);
}

export function fromDeciles({ lower, upper }: Deciles, n = slices) {
  // D5/D1 = 5^l and D9/D5 = 5^h.
  return powerCells(1 / (1 + Math.log(lower) / Math.log(5)), 1 / (1 - Math.log(upper) / Math.log(5)), n);
}

/** Integrating (2u-1)Q(u)/mean gives a decreasing function of a for
 * fixed a+b. A handful of small job groups report a Gini below the
 * least dispersed attainable with their median. Move the median only
 * as far towards the mean as needed to reproduce that Gini. */
export function wagePowers(medianRatio: number, gini: number) {
  if (!(medianRatio > 0 && medianRatio < 2 && gini >= 0 && gini < 1)) throw new RangeError('Invalid earnings data');
  const spread = (s: number, a: number) => {
    const b = s - a;
    return (b * b / (1 + b) - a * a / (1 + a)) / s;
  };
  const maxA = (s: number) => Math.min(s - 1, 1);
  let s = 2 / medianRatio;
  if (spread(s, 0) <= gini) throw new RangeError('Check extreme earnings observations');
  const adjusted = spread(s, maxA(s)) > gini;
  if (adjusted) {
    let bad = s, good = 2;
    for (let j = 0; j < 52; j++) {
      const m = (bad + good) / 2;
      if (spread(m, maxA(m)) > gini) bad = m;
      else good = m;
    }
    s = good;
  }
  let low = 0, high = maxA(s);
  for (let j = 0; j < 52; j++) {
    const a = 0.5 * (low + high);
    if (spread(s, a) > gini) low = a;
    else high = a;
  }
  return { a: high, b: s - high, adjusted };
}

export function fromSurvey(ratio: number, gini: number, n = slices) {
  const { a, b } = wagePowers(ratio, gini);
  return powerCells(a, b, n);
}

/** Regroup the empirical mixture into equal numbers of employees.
 * Splitting a source cell between two bins preserves its entire wage bill. */
function regroup(points: WagePoint[]) {
  points.sort((a, b) => a.pay - b.pay);
  const scale = slices / points.reduce((s, p) => s + p.weight, 0);
  const result = Array<number>(slices).fill(0);
  let at = 0;
  for (const { pay, weight } of points) {
    const end = Math.min(slices, at + weight * scale);
    while (at < end) {
      const j = Math.floor(at), next = Math.min(j + 1, end);
      result[j] = result[j]! + (next - at) * pay;
      at = next;
    }
  }
  return unitMean(result);
}

export function mixture(groups: number[][], curve = fromSurvey) {
  return groups.flatMap((row) => {
    const [pop, pay, median, gini] = row as [number, number, number, number];
    const xs = curve(median, gini);
    return xs.map((v) => ({ pay: v * pay, weight: pop / xs.length }));
  });
}
export function fromOccupations(groups: number[][]): PayProfile {
  if (groups.length !== 9) throw new RangeError('Need nine occupations');
  return { office: regroup(mixture(groups.slice(0, 4))), physical: regroup(mixture(groups.slice(4))) };
}

/** For surveys with no occupation split, maximize the entropy of assignment
 * subject to observed head counts and the calibration's payroll shares.
 * These two constraints give a logistic membership probability per cell.
 * Leave the measured mean of each field to the existing salary model. */
export function allocateProfile(q: number[], share: number, premium: number): PayProfile {
  if (!(share > 0 && share < 1 && premium > 0)) throw new RangeError('Check occupation shares');
  const target = share * premium / (share * premium + 1 - share);
  const probabilities = (b: number) => {
    const logOdds = Math.log(share / (1 - share));
    let low = logOdds - b * q.at(-1)!, high = logOdds - b * q[0]!;
    if (low > high) [low, high] = [high, low];
    const prob = (a: number) => q.map(x => 1 / (1 + Math.exp(-a - b * x)));
    for (let j = 0; j < 52; j++) {
      const a = (low + high) / 2;
      if (total(prob(a)) < share * q.length) low = a;
      else high = a;
    }
    return prob((low + high) / 2);
  };
  const bill = (b: number) => total(probabilities(b).map((w, j) => w * q[j]!)) / q.length;
  let left = -1, right = 1;
  for (let i = 0; i < 30 && bill(left) > target; i++) left *= 2;
  for (let i = 0; i < 30 && bill(right) < target; i++) right *= 2;
  if (bill(left) > target || bill(right) < target) throw new RangeError('Incompatible job and earnings distributions');
  for (let j = 0; j < 42; j++) {
    const b = (left + right) / 2;
    if (bill(b) < target) left = b;
    else right = b;
  }
  const weights = probabilities((left + right) / 2);
  return {
    office: regroup(q.map((pay, j) => ({ pay, weight: weights[j]! }))),
    physical: regroup(q.map((pay, j) => ({ pay, weight: 1 - weights[j]! }))),
  };
}

