import { ordinaryTrend, remainingTrend, trendLimits, type GrowthFit } from '../model/growth';
import { accuracy, average, fitTrend, median } from './fit';

export type Series = (number | null)[];
export interface History {
  first: number;
  last: number;
  country: Record<string, { gdp: Series; people: Series; workingAge: Series; investment: Series }>;
}

const clamp = (x: number, limits: { low: number; high: number }) => Math.max(limits.low, Math.min(limits.high, x));
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

function logOutput(history: History, iso: string, t: number) {
  const x = history.country[iso]!;
  const g = x.gdp[t], work = x.workingAge[t];
  return g && work ? Math.log(g / work) : undefined;
}

/** Everything used to make the forecast is available by this origin.
 * A missing outcome never removes a country from the origin's quartiles. */
export function predictors(history: History, origin: number) {
  const end = origin - history.first;
  const rows = Object.entries(history.country).flatMap(([iso, row]) => {
    const people = row.people[end], last = row.people[end - 1];
    const gdp = row.gdp.slice(end - 10, end + 1);
    const past = range(11).map((i) => logOutput(history, iso, end - 10 + i));
    if (end < 10 || !people || !last || gdp.length !== 11 || !gdp.every((n) => n && n > 0) || past.includes(undefined)) return [];
    const annual = average(range(10).map((j) => gdp[j + 1]! / gdp[j]! - 1));
    const decade = (past[10]! - past[0]!) / 10;
    const recent = (past[10]! - past[5]!) / 5;
    const slopes = past.flatMap((v, j) => past.slice(0, j).map((u, i) => (v! - u!) / (j - i)));
    const investment = row.investment.slice(end - 4, end + 1).filter((x) => x !== null);
    return [{
      iso, annual, recent, decade, sen: median(slopes), population: people / last - 1,
      investment: investment.length ? average(investment) / 100 - 0.25 : 0,
    }];
  });
  const forGDP = trendLimits(rows.map((row) => row.annual));
  const forLabor = trendLimits(rows.map((row) => row.recent));
  return rows.map(({ iso, annual, recent, decade, sen, population, investment }) => ({
    iso, origin, recent, decade, sen, investment,
    incumbent: clamp(annual, forGDP) - population, signal: clamp(recent, forLabor),
  }));
}

export type Predictors = ReturnType<typeof predictors>[number];

export function observations(history: History, origin: number, years: number, halfLife: number) {
  if (origin + years > history.last) throw new RangeError('Historical forecast extends beyond the observations');
  const duration = range(years).reduce((s, j) => s + remainingTrend(j, halfLife), 0);
  return predictors(history, origin).flatMap((data) => {
    const end = origin - history.first;
    const actual = logOutput(history, data.iso, end + years);
    if (actual === undefined) return [];
    const realized = actual - logOutput(history, data.iso, end)!;
    return [{ ...data, realized, duration, target: realized / duration }];
  });
}

type Example = ReturnType<typeof observations>[number];
type Feature = 'signal' | 'incumbent' | 'recent' | 'decade' | 'sen' | 'investment';
const fit = (rows: Example[], feature: Feature = 'signal') =>
  fitTrend(rows.map((r) => ({ x: r[feature], y: r.target })));
const score = (rows: Example[], rule: (x: Example) => number) =>
  accuracy(rows.map((x) => rule(x) * x.duration - x.realized));

function compare(rows: Example[], fitted: GrowthFit) {
  return {
    fitted: score(rows, (x) => ordinaryTrend(x.signal, fitted)),
    incumbent: score(rows, (x) => x.incumbent),
    flat: score(rows, () => 0),
  };
}

/** Select the specification with 2005 and 2010 origins. Refit through
 * 2015 and lock coefficients for the two five-year windows and the
 * decade. Only after scoring do we train through 2025 for deployment. */
export function growthAudit(history: History, halfLife: number) {
  const periods = range(11).map((i) => observations(history, 1970 + 5 * i, 5, halfLife));
  const training = periods.slice(0, 7).flat();
  const validation = periods.slice(7, 9).flat();
  const development = periods.slice(0, 9).flat();
  const holdout = periods.slice(9).flat();
  const decade = observations(history, 2015, 10, halfLife);
  const candidates = (['incumbent', 'decade', 'sen', 'recent', 'investment', 'signal'] as const).map((feature) => {
    const fitted = fit(training, feature);
    return { feature, ...score(validation, (x) => ordinaryTrend(x[feature], fitted)) };
  });
  const frozen = fit(development);
  const estimates = fit(periods.flat());
  const performance = {
    fittedThrough: 2015, frozen, observations: development.length,
    validation: compare(validation, fit(training)),
    early: compare(periods[9]!, frozen), late: compare(periods[10]!, frozen),
    pooled: compare(holdout, frozen), decade: compare(decade, frozen),
  };
  const tracked = new Map(decade.map((x) => {
    const baseYear = x.origin - history.first;
    const start = logOutput(history, x.iso, baseYear)!;
    const annual = ordinaryTrend(x.signal, frozen);
    const observed = range(11).map((t) => {
      const realized = logOutput(history, x.iso, baseYear + t);
      return realized === undefined ? null : Math.exp(realized - start);
    });
    let cumulative = 0;
    const projected = range(11).map((t) => {
      const estimate = Math.exp(cumulative);
      cumulative += annual * remainingTrend(t, halfLife);
      return estimate;
    });
    return [x.iso, { observed, projected }] as const;
  }));
  const medians = (key: 'observed' | 'projected') => range(11).map((t) =>
    median([...tracked.values()].flatMap((series) => series[key][t] ?? [])));
  const country: Record<string, {
    year: number; recent: number; signal: number; trend: number; decade?: { projected: number[]; observed: Series };
  }> = {};
  for (let year = history.last; year >= 2019; year--) {
    for (const { iso, recent, signal } of predictors(history, year)) {
      country[iso] ??= { year, recent, signal, trend: ordinaryTrend(signal, estimates), decade: tracked.get(iso) };
    }
  }
  return {
    candidates,
    benchmark: { halfLife, performance, estimates, observations: periods.flat().length,
      median: { projected: medians('projected'), observed: medians('observed') }, country },
  };
}
