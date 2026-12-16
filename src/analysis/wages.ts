import { ordinaryTrend, remainingTrend, type GrowthFit } from '../model/growth';
import { predictors, type Series, type History } from './growth';
import { accuracy } from './fit';

type Measure = 'mean' | 'office' | 'physical';
interface PayObservation {
  source: string;
  year: number;
  mean?: number;
  office?: number;
  physical?: number;
  officeShare?: number;
  employeeShare?: number;
  jobsBreak?: boolean;
  meanBreak?: boolean;
  rolesBreak?: boolean;
}
interface Reports {
  /** Current unemployment rate and fraction of spells lasting a year. */
  search?: Record<number, [number, number]>;
  cpi?: Series;
  perWorker?: Series;
  observations: PayObservation[];
}
export interface WageHistory {
  first: number;
  last: number;
  country: Record<string, Reports>;
}

/** Never splice employers and households, or an old series to a revised
 * one. Among compatible sources prefer labour-force surveys, then the
 * one with most reported observations available by the starting date. */
export function wagePair(reports: Reports, kind: Measure, from: number, to: number) {
  const sources = new Map<string, PayObservation[]>();
  for (const obs of reports.observations) {
    if (obs.year > to) continue;
    if (!sources.has(obs.source)) sources.set(obs.source, []);
    sources.get(obs.source)!.push(obs);
  }
  const flag = kind === 'mean' ? 'meanBreak' : 'rolesBreak';
  return [...sources].flatMap(([source, survey]) => {
    if (survey.some((r) => r.year > from && r[flag])) return [];
    const a = survey.find((r) => r.year === from)?.[kind], b = survey.find((r) => r.year === to)?.[kind];
    if (!a || !b) return [];
    return [{ source, a, b, priority: Number(source.startsWith('BA:')),
      past: survey.filter((r) => r.year <= from && r[kind]).length }];
  }).sort((a, b) => b.priority - a.priority || b.past - a.past || a.source.localeCompare(b.source))[0];
}

export interface PayComparison {
  iso: string;
  from: number;
  to: number;
  source: string;
  projected: number;
  actual: number;
  /** A diagnostic using realized output. Never used to make the projection. */
  measuredOutput?: number;
}

/** With unchanged employment, hours, factor shares, relative prices and
 * composition, the background trend passes through to real earnings.
 * Check that restricted rule against each survey and against flat pay.
 * This is a test of the starting trend, not of future AI displacement. */
export function payWindow(
  macro: History, pay: WageHistory, fit: GrowthFit, halfLife: number, from: number, to: number, kind: Measure,
) {
  if (from < pay.first || from >= to || to > pay.last) throw new RangeError('Outside the wage history');
  const i = from - pay.first, j = to - pay.first;
  const duration = Array.from({ length: to - from }, (_, t) => remainingTrend(t, halfLife)).reduce((a, b) => a + b, 0);
  return predictors(macro, from).flatMap(({ iso, signal }): PayComparison[] => {
    const reports = pay.country[iso];
    const cpi0 = reports?.cpi?.[i], cpi1 = reports?.cpi?.[j];
    if (!reports || !cpi0 || !cpi1) return [];
    const observed = wagePair(reports, kind, from, to);
    if (!observed) return [];
    const start = reports.perWorker?.[i], end = reports.perWorker?.[j];
    return [{
      iso, from, to, source: observed.source, projected: Math.exp(duration * ordinaryTrend(signal, fit)),
      actual: observed.b / observed.a * cpi0 / cpi1, measuredOutput: start && end ? end / start : undefined,
    }];
  });
}

function summarize(rows: PayComparison[]) {
  const measured = rows.filter((x) => x.measuredOutput);
  return {
    projection: accuracy(rows.map((x) => Math.log(x.projected / x.actual))),
    flat: accuracy(rows.map((x) => -Math.log(x.actual))),
    measured: accuracy(measured.map((x) => Math.log(x.measuredOutput! / x.actual))),
  };
}

export function wageAudit(macro: History, pay: WageHistory, fit: GrowthFit, halfLife: number) {
  const compare = (kind: Measure) => {
    const first = payWindow(macro, pay, fit, halfLife, 2015, 2019, kind);
    const second = payWindow(macro, pay, fit, halfLife, 2020, 2024, kind);
    const all = [...first, ...second];
    return { early: summarize(first), late: summarize(second), pooled: summarize(all), rows: all };
  };
  return { mean: compare('mean'), office: compare('office'), physical: compare('physical') };
}
