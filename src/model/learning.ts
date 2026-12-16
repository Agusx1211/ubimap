import type { Transitions, Workers } from './employment';
import type { CountryInput, CountryYear } from './types';

export const stages = ['first', 'second', 'established'] as const;
export type Tenure = Record<typeof stages[number], number>;
export type Fields<T> = { office: T; physical: T };
export interface TrainingBasis { output: number; pay: number }
export interface Training {
  /** Fractions of current workers in the first, second or a later year of a spell. */
  mix: Tenure;
  /** Output per paid hour relative to an experienced worker and to the opening mix. */
  productivity: number; relative: number;
  /** Tilt in the field's observed wage distribution, and gross pay per unit tilt. */
  tilt: Tenure; gradient: number;
}

export const inField = (mix: Tenure, values: Tenure) =>
  mix.first * values.first + mix.second * values.second + mix.established * values.established;

/** When all roles are stationary each field replaces the fraction of
 * workers separating, matched by hires out of unemployment. */
export function initialTenure(work: Pick<CountryInput['work'], 'unemployment' | 'longTerm'>): Tenure {
  const entry = (1 - work.longTerm) * work.unemployment / (1 - work.unemployment);
  return { first: entry, second: (1 - entry) * entry, established: (1 - entry) ** 2 };
}

/** Condition on employment in the destination field. A job after any
 * gap or a direct change of field starts a new spell. Current workers
 * who stay advance one stage. Established workers retain their skills. */
export function advanceTenure(previous: Tenure, continuing: number, current: number): Tenure {
  if (!current) return { first: 0, second: 0, established: 0 };
  const retain = Math.max(0, Math.min(1, continuing / current));
  return { first: 1 - retain, second: retain * previous.first,
    established: retain * (previous.second + previous.established) };
}

export function nextTenure(previous: Fields<Tenure>, flows: Transitions, people: Workers) {
  return {
    office: advanceTenure(previous.office, flows.office.office, people.office),
    physical: advanceTenure(previous.physical, flows.physical.physical, people.physical),
  };
}

/** The mean of pay times 2*rank-1. With normalized gross pay it is
 * the grouped Gini. After payroll taxes we scale by mean take-home pay. */
export function rankGradient(curve?: number[], weight: (w: number) => number = x => x) {
  if (!curve || curve.length < 2) return 0;
  let amount = 0, weighted = 0;
  for (let i = 0; i < curve.length; i++) {
    const pay = weight(curve[i]!);
    amount += pay;
    weighted += pay * ((2 * i + 1) / curve.length - 1);
  }
  return amount > 0 ? weighted / amount : 0;
}

/** A node at each pay rank u receives conditional mass proportional to
 * 1 + tilt * (2u - 1). The three tilts have mean zero, so recombining
 * tenures preserves every observed earnings bin and all tax payments.
 * An unusually narrow survey limits how large a gap can be inferred. */
function rankTilts(mix: Tenure, gap: number, gradient: number) {
  if (gradient <= 0 || !gap) return { first: 0, second: 0, established: 0 };
  // Starting pay catches up linearly over two years.
  const factors = { first: 1 - gap * 0.75, second: 1 - gap * 0.25, established: 1 };
  const mean = inField(mix, factors);
  const scale = Math.max(gradient * mean, Math.abs(factors.first - mean), Math.abs(factors.established - mean));
  return {
    first: (factors.first - mean) / scale,
    second: (factors.second - mean) / scale,
    established: (factors.established - mean) / scale,
  };
}

export function training(mix: Tenure, opening: Tenure, basis: TrainingBasis, exposure: number, curve?: number[]): Training {
  // Output is observed for the first quarter and the end of year two.
  // Hold that initial quarter fixed and integrate a linear catch-up
  // over the remaining 21 months of the first two years on the job.
  const gap = basis.output * exposure;
  const output = { first: 1 - gap * (3 + 9 * (1 - 4.5 / 21)) / 12,
    second: 1 - gap * 6 / 21, established: 1 };
  const productivity = inField(mix, output);
  const gradient = rankGradient(curve);
  return { mix, productivity, relative: productivity / inField(opening, output),
    tilt: rankTilts(mix, basis.pay * exposure, gradient), gradient };
}

/** Inverse CDF of the tilted pay ranks, expressed as a percentile in
 * the unconditioned survey. The stable root also works at zero tilt. */
export function rankAt(probability: number, tilt: number) {
  if (probability <= 0 || probability >= 1) return probability;
  const base = 1 - tilt;
  return 2 * probability / (base + Math.sqrt(base * base + 4 * tilt * probability));
}

/** Weight salaries by employees in the group. Hold the current country
 * weights fixed in the productivity comparison to isolate experience. */
export function tenureReport(rows: CountryYear[], field: keyof Fields<unknown>) {
  const count = (r: CountryYear) => field === 'office' ? r.payroll.officeEmployees :
    r.payroll.employees - r.payroll.officeEmployees;
  const employees = rows.reduce((s, r) => s + count(r), 0);
  const relative = rows.reduce((s, r) => s + count(r) * r.jobs.training[field].relative, 0) / employees;
  const bands = stages.map(stage => {
    let people = 0, gross = 0, net = 0;
    for (const r of rows) {
      const { mix, tilt, gradient } = r.jobs.training[field];
      const n = count(r) * mix[stage];
      people += n;
      gross += n * r.salary[field] * (1 + tilt[stage] * gradient);
      net += n * r.payroll.net[field] * (1 + tilt[stage] * r.payroll.netGradient[field]);
    }
    return { stage, people, share: people / employees, gross: people ? gross / people : 0, net: people ? net / people : 0 };
  });
  return { employees, relative, bands };
}
