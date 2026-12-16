import { listingEvidence } from '../data/listings';
import type { BusinessAccount } from '../model/capital';
import { countryQuote, openingQuote, reprice } from '../model/equities';
import type { Params } from '../model/params';
import { accuracy, average } from './fit';

export interface EquityRecord {
  year: number;
  cpi: number;
  operating: number;
  investment: number;
  depreciation: number;
  saving: number;
  taxes: number;
  paid: number;
  capitalization: number;
  netIssues: number;
  revaluation: number;
  treasury: number | null;
  spread: number | null;
}

function account(r: EquityRecord): BusinessAccount {
  // Retained plus distributed earnings belong to all corporate owners.
  // The account does not separately identify construction in progress.
  const { operating, investment, taxes, depreciation } = r;
  const earnings = r.saving + r.paid;
  return { operating, investment, taxes, depreciation, pending: 0, rents: 0,
    gross: earnings + depreciation + taxes, earnings, cashFlow: earnings + depreciation - investment };
}

interface Sensitivity { treasury: number; spread: number }

function change(start: EquityRecord, row: EquityRecord, b: Sensitivity) {
  if (row.treasury === null || start.treasury === null || row.spread === null || start.spread === null) {
    throw new RangeError('Missing bond yields');
  }
  return (row.treasury - start.treasury) * b.treasury + (row.spread - start.spread) * b.spread;
}

/** A conditional price replay. Start from the valuation and dividend yield
 * at each origin, then feed only realized business accounts and inflation to
 * the map's valuation code. Subsequent share values and distributions in
 * the scoring path never set a multiple or a distribution for the model. */
export function replayEquity(rows: EquityRecord[], assumptions: Params['equity'], sensitivity?: Sensitivity) {
  if (rows.length < 2) throw new RangeError('Need opening and closing accounts');
  const start = rows[0]!, initial = account(start);
  const local = { ...assumptions, pe: start.capitalization / initial.earnings,
    yield: start.paid / start.capitalization, discountShift: 0 };
  let quote = openingQuote(local);
  let observed = 1, prices = 1;
  for (let t = 1; t < rows.length; t++) {
    const row = rows[t]!, previous = rows[t - 1]!;
    if (row.year !== previous.year + 1) throw new RangeError('Missing historical equity year');
    const valuation = sensitivity ? reprice(local, change(start, row, sensitivity)) : local;
    quote = countryQuote(account(row), account(previous), initial, quote,
      row.cpi / start.cpi, previous.cpi / start.cpi, valuation);
    // Price movement = revaluation only. Net subscriptions or redemptions
    // change the size of the market without a gain to a continuing holder.
    observed *= (1 + (row.revaluation + row.paid) / previous.capitalization) * previous.cpi / row.cpi;
    prices *= (1 + row.revaluation / previous.capitalization) * previous.cpi / row.cpi;
  }
  return {
    from: start.year, to: rows.at(-1)!.year, observed, prices,
    projected: quote.totalReturn / 100, priceOnly: quote.price / 100,
    // At flat real earnings and maintenance-only investment, free cash
    // equals earnings, annual appreciation is zero and owners earn E/P.
    steady: (1 + 1 / local.pe) ** (rows.length - 1),
  };
}

type Case = ReturnType<typeof replayEquity>;

function score(rows: Case[]) {
  const evaluate = (f: (r: Case) => number) => accuracy(rows.map((r) => Math.log(f(r))));
  const cagr = (f: (r: Case) => number) => Math.expm1(average(rows.map((r) => Math.log(f(r)) / (r.to - r.from))));
  return {
    projected: evaluate((r) => r.projected / r.observed), steady: evaluate((r) => r.steady / r.observed),
    flat: evaluate((r) => 1 / r.observed), priceOnly: evaluate((r) => r.priceOnly / r.prices),
    falling: rows.filter((r) => r.observed < 1).length,
    predictedFalls: rows.filter((r) => r.projected < 1).length,
    matchedFalls: rows.filter((r) => r.projected < 1 && r.observed < 1).length,
    observedReturn: cagr((r) => r.observed), replayReturn: cagr((r) => r.projected),
  };
}

export function marketAudit(series: EquityRecord[], assumptions: Params['equity']) {
  const test = (years: number) => {
    const rows = series.slice(years).map((_, i) => replayEquity(series.slice(i, i + years + 1), assumptions));
    // Keep windows spanning the split out of both subsamples.
    const early = rows.filter((r) => r.to <= 1985), late = rows.filter((r) => r.from >= 1985);
    return { years, early: score(early), late: score(late), all: score(rows), windows: rows };
  };
  return [1, 5, 10].map(test);
}

/** Conditional on *contemporaneous* interest rates. Fit log changes in
 * valuation rates by minimizing squared log errors of one-year returns.
 * There is no intercept. Unchanged borrowing costs leave the model alone.
 * The two columns of the Jacobian are obtained by finite differences. */
function fitSensitivity(rows: EquityRecord[], p: Params['equity']): Sensitivity {
  const cases = rows.slice(1).map((next, i) => [rows[i]!, next]);
  function errors(b: Sensitivity) {
    return cases.map((window) => {
      const { projected, observed } = replayEquity(window, p, b);
      return Math.log(projected / observed);
    });
  }
  const dot = (a: number[], b: number[]) => a.reduce((v, x, i) => v + x * b[i]!, 0);
  let b = { treasury: 0, spread: 0 };
  for (let k = 0; k < 60; k++) {
    const e = errors(b), loss = dot(e, e);
    const step = 1e-6;
    const derivative = (key: keyof Sensitivity) => errors({ ...b, [key]: b[key] + step })
      .map((x, i) => (x - e[i]!) / step);
    const x = derivative('treasury'), y = derivative('spread');
    const xx = dot(x, x), yy = dot(y, y), xy = dot(x, y), xe = dot(x, e), ye = dot(y, e);
    const det = xx * yy - xy * xy;
    if (!(det > 1e-12)) throw new RangeError('Bond data cannot identify two separate sensitivities');
    const dt = (xy * ye - yy * xe) / det;
    const ds = (xy * xe - xx * ye) / det;
    if (Math.max(Math.abs(dt), Math.abs(ds)) < 1e-9) return b;
    let next: Sensitivity | undefined;
    for (let f = 1; f > 1e-9; f /= 2) {
      const proposal = { treasury: b.treasury + f * dt, spread: b.spread + f * ds };
      const trial = errors(proposal);
      if (dot(trial, trial) < loss) { next = proposal; break; }
    }
    if (!next) return b;
    b = next;
  }
  throw new Error('Equity sensitivity fit did not converge');
}

function persistence(values: number[]) {
  const previous = values.slice(0, -1), mean = average(previous);
  return previous.reduce((s, v, i) => s + (v - mean) * values[i + 1]!, 0) /
    previous.reduce((s, v) => s + (v - mean) ** 2, 0);
}

/** Calibrate through December 1999. No overlapping training outcomes
 * enter the later windows. The annual market losses are not independent
 * observations when testing longer holding periods. */
export function creditAudit(series: EquityRecord[], p: Params['equity'], early = listingEvidence.before2000) {
  const history = series.filter((r) => r.year >= 1973);
  const end = 1999;
  // Freeze both the ownership coefficient and rate response before the
  // first scoring window. The user-facing refit uses all available data.
  if (early.to !== end) throw new RangeError('Entry calibration crosses the credit test cutoff');
  const prior = p.listingBasis === 'investment' ? { ...p, entrantShare: Math.round(100 * early.investment) / 100 } : p;
  const frozen = fitSensitivity(history.filter((r) => r.year <= end), prior);
  const comparison = (observations: EquityRecord[], years: number) => {
    const samples = observations.slice(years).map((_, i) => observations.slice(i, i + years + 1));
    const neutral = samples.map((s) => replayEquity(s, prior));
    const repriced = samples.map((s) => replayEquity(s, prior, frozen));
    return {
      years, neutral: score(neutral), repriced: score(repriced),
      windows: neutral.map((r, i) => ({ ...r, withRates: repriced[i]!.projected, withRatesPrice: repriced[i]!.priceOnly })),
    };
  };
  const training = comparison(history.filter((r) => r.year <= end), 1);
  const tests = [1, 5, 10].map((h) => comparison(history.filter((r) => r.year >= end), h));
  const calibration = {
    fitted: fitSensitivity(history, p),
    persistence: { treasury: persistence(history.map((r) => r.treasury!)), spread: persistence(history.map((r) => r.spread!)) },
    data: history.map(({ year, treasury, spread }) => ({ year, treasury: treasury!, spread: spread! })),
  };
  return { end, frozen, training, tests, calibration };
}
