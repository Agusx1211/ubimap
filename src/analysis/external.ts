/** Estimate the scale of a large external draw conditional on a deficit.
 * This is an observed use of external finance, not a measure of a credit
 * line or the probability that a country can raise a particular sum. */
export interface ExternalHistory {
  first: number;
  last: number;
  deficits: Record<string, (number | null)[]>;
}
type Sample = { value: number; weight: number };
type Fit = { halfLife: number | null; prior: number };
const probability = 0.9;

function quantile(rows: Sample[]) {
  let left = probability * rows.reduce((a, x) => a + x.weight, 0);
  for (const { value, weight } of rows.sort((a, b) => a.value - b.value)) {
    left -= weight;
    if (left <= 1e-10) return value;
  }
  throw new RangeError('External series has no deficit observations');
}

export function countryDepth(h: ExternalHistory, until: number, fit: Fit) {
  const local: Record<string, Sample[]> = {};
  const all: Sample[] = [];
  for (const [iso, values] of Object.entries(h.deficits)) {
    const rows: Sample[] = [];
    for (let y = h.first; y < until; y++) {
      const value = values[y - h.first];
      if (!value || value <= 0) continue;
      const weight = fit.halfLife ? 2 ** ((y - until + 1) / fit.halfLife) : 1;
      rows.push({ value, weight });
    }
    all.push(...rows);
    local[iso] = rows;
  }
  const pooled = quantile(all);
  const country: Record<string, number> = {};
  const counts: Record<string, number> = {};
  for (const [iso, rows] of Object.entries(local)) {
    if (!rows.length) continue;
    const weight = rows.reduce((s, x) => s + x.weight, 0);
    country[iso] = (weight * quantile(rows) + fit.prior * pooled) / (weight + fit.prior);
    counts[iso] = rows.length;
  }
  return { pooled, country, counts };
}

type Guess = { actual: number; estimated: number };
function decade(h: ExternalHistory, year: number, fit: Fit, origin = year) {
  if (origin > year || year + 9 > h.last) throw new RangeError('Check the deficit test period');
  const { country, pooled } = countryDepth(h, origin, fit);
  const rows: Guess[] = [];
  for (const [iso, values] of Object.entries(h.deficits)) {
    for (let y = year; y < year + 10; y++) {
      const actual = values[y - h.first];
      if (actual && actual > 0) rows.push({ actual, estimated: country[iso] ?? pooled });
    }
  }
  return { rows, pooled };
}

/** A miss above the forecast costs nine times a miss below. Score in
 * percentage points of GDP. A well calibrated upper decile covers 90%. */
function score(rows: Guess[], scale = 1) {
  if (!rows.length) throw new RangeError('No observations to score');
  let hits = 0, loss = 0;
  for (const { actual, estimated } of rows) {
    const e = actual - estimated * scale;
    if (e <= 0) hits++;
    loss += Math.max(probability * e, (probability - 1) * e);
  }
  return { tests: rows.length, coverage: hits / rows.length, loss: 100 * loss / rows.length };
}

export function selectDepth(h: ExternalHistory) {
  const candidates = [];
  for (const halfLife of [5, 10, 20, null]) for (const prior of [0, 2, 5, 10, 20, 50]) {
    const fit = { halfLife, prior };
    const training = [1996, 2006].flatMap((t) => decade(h, t, fit).rows);
    // A multiplicative correction fitted to the earlier decades. Since
    // loss is homogeneous, each ratio is weighted by its prediction.
    const scale = quantile(training.map((x) => ({ value: x.actual / x.estimated, weight: x.estimated })));
    candidates.push({ fit, scale, development: score(training, scale) });
  }
  return candidates.sort((a, b) => a.development.loss - b.development.loss)[0]!;
}

export function externalAudit(h: ExternalHistory) {
  const { fit, scale, development } = selectDepth(h);
  const { rows } = decade(h, 2016, fit);
  const pooled = countryDepth(h, 2016, { prior: 0, halfLife: null }).pooled;
  const test = {
    fitted: score(rows, scale),
    pooled: score(rows.map((x) => ({ ...x, estimated: pooled }))),
    fixed: score(rows.map((x) => ({ ...x, estimated: 0.12 }))),
    tenYearsOlder: score(decade(h, 2016, fit, 2006).rows, scale),
    twentyYearsOlder: score(decade(h, 2016, fit, 1996).rows, scale),
  };
  const full = countryDepth(h, 2026, fit);
  const country = Object.fromEntries(Object.entries(full.country).map(([iso, value]) => [iso, value * scale]));
  return {
    fit, scale, development, test, fallback: full.pooled * scale, country, counts: full.counts,
  };
}
