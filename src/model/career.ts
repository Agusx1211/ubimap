import { roles, type Transitions, type Workers, type JobAccount } from './employment';
import { householdPay, type Household, type IncomeRates, type PayLevel } from './household';
import { advanceTenure, inField, type Fields, type Tenure } from './learning';
import type { CountryInput, CountryYear, Salary } from './types';

export type Field = 'office' | 'physical';
/** The flag describes paid employment at year-end observations. Returning
 * to either occupation cannot erase an earlier interruption. */
export interface CareerState { continuous: Workers; interrupted: Workers }
const empty = (): Workers => ({ office: 0, physical: 0, seeking: 0, outside: 0 });
const total = (q: Workers) => q.office + q.physical + q.seeking + q.outside;

export function startCareer(field: Field): CareerState {
  const continuous = empty();
  continuous[field] = 1;
  return { continuous, interrupted: empty() };
}

/** Condition each flow on the population in its source role. Changes in
 * the size of the workforce do not move a worker to a new occupation. */
export function careerStep(previous: CareerState, flows: Transitions): CareerState {
  const continuous = empty(), interrupted = empty();
  for (const from of roles) {
    const active = previous.continuous[from], gap = previous.interrupted[from];
    if (!active && !gap) continue;
    const source = total(flows[from]);
    if (!(source > 0)) throw new RangeError('Missing transitions for an occupied role');
    for (const to of roles) {
      const rate = flows[from][to] / source;
      if (to === 'office' || to === 'physical') {
        continuous[to] += active * rate;
        interrupted[to] += gap * rate;
      } else {
        interrupted[to] += (active + gap) * rate;
      }
    }
  }
  return { continuous, interrupted };
}

export interface Career extends Workers {
  /** Workforce and pay of the starting role, for aggregation across countries. */
  workers: number;
  gross: number;
  uninterrupted: number;
  yearsPaid: number;
  /** Within each destination, the experience mix of this starting group. */
  tenure: Fields<Tenure>;
}
export interface Careers { from: number; office: Career; physical: Career }
interface Workforce { year: number; jobs: JobAccount; thinkerShare: number; salary: Salary }

/** A fixed reporting window, with no effect on hiring or production.
 * Do not interpret 74 years of labor turnover as one person's career. */
export const careerYears = 10;
export function careerPaths(past: Workforce[], current: Workforce): Careers {
  const i = Math.max(0, past.length - careerYears);
  const first = past[i] ?? current;
  const follow = (field: Field): Career => {
    let v = startCareer(field), yearsPaid = 0;
    const tenure = { office: first.jobs.training.office.mix, physical: first.jobs.training.physical.mix };
    for (let j = i + 1; j <= past.length; j++) {
      const year = past[j] ?? current;
      if (year.year !== first.year + j - i) throw new RangeError('Missing year in job history');
      const prior = v;
      v = careerStep(v, year.jobs.flows);
      for (const role of ['office', 'physical'] as const) {
        const previous = prior.continuous[role] + prior.interrupted[role];
        const flows = year.jobs.flows[role];
        const stay = previous ? previous * flows[role] / total(flows) : 0;
        tenure[role] = advanceTenure(tenure[role], stay, v.continuous[role] + v.interrupted[role]);
      }
      yearsPaid += v.continuous.office + v.continuous.physical + v.interrupted.office + v.interrupted.physical;
    }
    const { continuous: a, interrupted: b } = v;
    return {
      workers: first.jobs.employed * (field === 'office' ? first.thinkerShare : 1 - first.thinkerShare),
      gross: first.salary[field], tenure, uninterrupted: total(a), yearsPaid,
      office: a.office + b.office, physical: a.physical + b.physical,
      seeking: b.seeking, outside: b.outside,
    };
  };
  return { from: first.year, office: follow('office'), physical: follow('physical') };
}

export function payTilt(x: Career, r: CountryYear, field: Field) {
  return inField(x.tenure[field], r.jobs.training[field].tilt);
}

/** Pay conditional on where someone started and how recently they
 * entered their current field. The recorded salary and tax totals
 * already cover every pay rank once, including all new hires. */
export function careerEarnings(x: Career, r: CountryYear) {
  const earnings = (field: Field) => {
    const tilt = payTilt(x, r, field);
    return {
      gross: x[field] * r.salary[field] * (1 + tilt * r.jobs.training[field].gradient),
      net: x[field] * r.payroll.net[field] * (1 + tilt * r.payroll.netGradient[field]),
      first: x[field] * x.tenure[field].first,
    };
  };
  const a = earnings('office'), b = earnings('physical');
  return { gross: a.gross + b.gross, takeHome: a.net + b.net, first: a.first + b.first };
}

export function careerOutcomes(rows: CountryYear[], field: Field) {
  const from = rows[0]!.career.from;
  const count = rows.reduce((s, r) => s + r.career[field].workers, 0);
  const avg = (fn: (x: Career, r: CountryYear) => number) => rows.reduce((s, r) => {
    if (r.career.from !== from) throw new Error('Different starting dates for career outcomes');
    const x = r.career[field];
    return s + fn(x, r) * (x.workers / count);
  }, 0);
  return {
    from, count, office: avg(x => x.office), physical: avg(x => x.physical),
    seeking: avg(x => x.seeking), outside: avg(x => x.outside),
    uninterrupted: avg(x => x.uninterrupted), yearsPaid: avg(x => x.yearsPaid),
    original: avg(x => x.gross), sameField: avg((_, r) => r.salary[field]),
    first: avg((x, r) => careerEarnings(x, r).first),
    gross: avg((x, r) => careerEarnings(x, r).gross),
    takeHome: avg((x, r) => careerEarnings(x, r).takeHome),
    ubi: avg((_, r) => r.ubiPerPerson),
  };
}

interface JobsHeld { office: number; physical: number; mass: number; wages: number }

/** A selected percentile now refers to people entering this field from
 * the same starting job. Compute its survey rank before payroll taxes. */
export function careerRates(c: CountryInput, r: CountryYear, rates: IncomeRates, level: PayLevel = 'average') {
  const from = (x: Career) => {
    const tilt = { office: payTilt(x, r, 'office'), physical: payTilt(x, r, 'physical') };
    if (level !== 'average') return householdPay(c, r.salary, rates, level, tilt);
    return {
      office: rates.office * (1 + tilt.office * r.payroll.netGradient.office),
      physical: rates.physical * (1 + tilt.physical * r.payroll.netGradient.physical),
    };
  };
  return { office: from(r.career.office), physical: from(r.career.physical) };
}

/** Enumerate the finite job mixes exactly. All earners face the same
 * country's economic conditions. Personal transitions are independent
 * given those conditions. No-salary dependents remain dependents. */
export function householdPaths(
  paths: Careers, h: Household, rates: IncomeRates, monthlyNonWage: number,
  pay: Fields<Fields<number>> = { office: rates, physical: rates },
) {
  const size = h.office + h.physical;
  if (![h.office, h.physical].every(x => Number.isInteger(x) && x >= 0)) throw new RangeError('Invalid earner counts');
  let cases: JobsHeld[] = [{ office: 0, physical: 0, mass: 1, wages: 0 }];
  for (const field of ['office', 'physical'] as const) {
    const probabilities = paths[field];
    for (let i = 0; i < h[field]; i++) {
      const next = new Map<number, JobsHeld>();
      for (const x of cases) for (const job of roles) {
        const mass = x.mass * probabilities[job];
        if (!mass) continue;
        const office = x.office + Number(job === 'office'), physical = x.physical + Number(job === 'physical');
        const key = office * (size + 1) + physical;
        const found = next.get(key);
        // Keep total wage mass for each job mix. Two households with
        // the same jobs today can have different starting occupations.
        const wage = job === 'office' || job === 'physical' ? pay[field][job] : 0;
        const wages = (x.wages + x.mass * wage) * probabilities[job];
        if (found) {
          found.mass += mass;
          found.wages += wages;
        } else next.set(key, { office, physical, mass, wages });
      }
      cases = [...next.values()];
    }
  }
  const distribution = cases.map(({ wages, mass, ...jobs }) => ({
    ...jobs, mass, income: monthlyNonWage + wages / (12 * mass),
  })).sort((a, b) => a.income - b.income);
  const rank = (p: number) => {
    let cumulative = 0;
    return (distribution.find(x => (cumulative += x.mass) >= p - 1e-12) ?? distribution.at(-1)!).income;
  };
  return {
    distribution, p10: rank(0.1), median: rank(0.5), p90: rank(0.9),
    mean: distribution.reduce((s, x) => s + x.mass * x.income, 0),
    allPaid: cases.reduce((s, x) => s + (x.office + x.physical === size ? x.mass : 0), 0),
    nonePaid: cases.find(x => !x.office && !x.physical)?.mass ?? 0,
    uninterrupted: paths.office.uninterrupted ** h.office * paths.physical.uninterrupted ** h.physical,
  };
}

