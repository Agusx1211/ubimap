import { average, median } from './fit';
import {
  mixture, fromOccupations, unitMean, wagePowers, type PaySurvey, type Deciles, type PayProfile,
} from '../model/pay-profile';
import { countryBands, earningsBand } from '../model/pay-bands';

interface Observation extends PaySurvey { break?: boolean; scope: string }
export interface WageShapes { rows: Observation[]; deciles: Record<string, Deciles> }
type Matched = Observation & { groups: number[][] };
const matched = (r: Observation): r is Matched => !!r.groups && r.source === r.counts;
const groupTotal = (xs: number[][], weight: (row: number[]) => number) => xs.reduce((s, row) => s + weight(row), 0);

/** Relative occupational earnings and worker counts at the END of each
 * interval are observed. Only the within-field curves come from its start. */
function transported(r: Matched, prior: Matched) {
  const office = r.groups.slice(0, 4);
  const fraction = groupTotal(office, x => x[0]!);
  const payroll = groupTotal(office, x => x[0]! * x[1]!);
  return countryBands(fromOccupations(prior.groups), {
    mean: 1, office: payroll / fraction, physical: (1 - payroll) / (1 - fraction),
  }, { employees: 1, officeEmployees: fraction }).all;
}

function check(rows: Matched[], first: number, last: number) {
  const end = rows.filter(r => r.year >= first && r.year <= last);
  const error = (r: Matched, ratio: number, gini: number) =>
    [Math.abs(ratio - r.ratio) * 100, Math.abs(gini - r.gini) * 100] as const;
  const report = (xs: (readonly [number, number])[]) => ({
    observations: xs.length, medianRatio: average(xs.map(x => x[0])), gini: average(xs.map(x => x[1])),
  });
  const sameSurvey = end.map(r => {
    const fit = earningsBand(mixture(r.groups));
    return error(r, fit.median, fit.gini);
  });
  const pairs = end.flatMap(r => {
    const nearby = rows.filter(x => x.iso === r.iso && x.source === r.source && x.year >= r.year - 5 && x.year <= r.year);
    // Require uninterrupted coverage, so a change in a missing year
    // can't cross the comparison unseen.
    if (nearby.length !== 6 || nearby.some(x => (x.year > r.year - 5 && x.break) || x.scope !== r.scope)) return [];
    const start = nearby.find(x => x.year === r.year - 5);
    return start ? [{ r, start }] : [];
  });
  const fit = pairs.map(({ r, start }) => {
    const x = transported(r, start);
    return error(r, x.median, x.gini);
  });
  return {
    first, last, combined: report(sameSurvey),
    afterFive: report(fit), unchanged: report(pairs.map(({ r, start }) => error(r, start.ratio, start.gini))),
    countries: new Set(pairs.map(({ r }) => r.iso)).size,
  };
}

export function dispersionAudit(data: WageShapes) {
  const sample = data.rows.filter(matched);
  // Prefer a complete occupational survey. Use the same-year employee
  // count survey only where the earnings survey lacks occupation counts.
  const sorted = data.rows.filter(r => r.year >= 2014).sort((a, b) =>
    Number(!!a.groups) - Number(!!b.groups) || a.year - b.year || Number(matched(a)) - Number(matched(b)) ||
    a.source.localeCompare(b.source));
  const surveys: Record<string, PaySurvey> = Object.fromEntries(sorted.map(({ scope, break: flag, ...r }) => [r.iso, r]));
  const recent = Object.values(surveys).filter(r => r.year >= 2019 && r.groups);
  const fields = recent.map(r => fromOccupations(r.groups!));
  const typical = (role: keyof PayProfile) => unitMean(fields[0]![role].map((_, j) =>
    median(fields.map(r => r[role][j]!))));
  const deciles = Object.fromEntries(Object.entries(data.deciles).filter(([iso]) => !surveys[iso]));
  const adjusted = sample.flatMap(x => x.groups).filter(r => wagePowers(r[2]!, r[3]!).adjusted).length;
  return {
    development: check(sample, 1990, 2019), test: check(sample, 2020, 2025),
    adjusted, occupations: sample.length * 9, recent: recent.length,
    surveys, deciles, fallback: { office: typical('office'), physical: typical('physical') },
  };
}

