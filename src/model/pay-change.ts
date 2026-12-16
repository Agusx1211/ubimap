import type { CountryYear, Salary } from './types';

type Role = Exclude<keyof Salary, 'mean'>;
const roles: Role[] = ['office', 'physical'];
const employeeCount = (r: CountryYear, group: keyof Salary) => group === 'mean' ? r.payroll.employees :
  group === 'office' ? r.payroll.officeEmployees : r.payroll.employees - r.payroll.officeEmployees;

/** Each observation contributes its pay times its weight in this mean.
 * Apart from fixed factor and survey calibration, pay is the product
 * of output per hour, own hours, the role's share of the task bill,
 * the share left to people, and the inverses of its hours share and CPI. */
function cell(r: CountryYear, role: Role, sample: number) {
  const office = role === 'office';
  const people = office ? r.thinkerShare : 1 - r.thinkerShare;
  const { employed, officeHours, physicalHours } = r.jobs;
  const average = r.thinkerShare * officeHours + (1 - r.thinkerShare) * physicalHours;
  const own = office ? officeHours : physicalHours;
  const weight = employeeCount(r, role) / sample;
  return {
    value: r.salary[role] * weight,
    factors: {
      productivity: r.grossGeneralOutput / (employed * average * 52),
      afterLeases: r.afterLeases,
      schedule: own * 52,
      taskValue: office ? r.officeTaskShare : 1 - r.officeTaskShare,
      automation: 1 - (office ? r.officeAutomated : r.physicalAutomated),
      competition: average / (own * people),
      purchasingPower: 1 / r.priceIndex,
      mix: weight,
    },
  };
}

export type PayFactors = ReturnType<typeof cell>['factors'];
const logRatio = (end: number, start: number) => Math.abs(end - start) < start / 2 ?
  Math.log1p((end - start) / start) : Math.log(end) - Math.log(start);

/** Additive logarithmic mean Divisia decomposition. Weight each change in
 * log factor by the log mean of that cell's two contributions. This
 * reconciles exactly to the pay change regardless of ordering. Factors
 * move together, so dollar contributions are accounting, not isolated
 * policy effects. Inputs must follow the same country order. */
export function payChange(start: CountryYear[], end: CountryYear[], group: keyof Salary) {
  if (!start.length || start.length !== end.length) throw new RangeError('Compare the same countries for earnings');
  const sample = (rows: CountryYear[]) => rows.reduce((sum, r) => sum + employeeCount(r, group), 0);
  const a = sample(start), b = sample(end);
  let before = 0, after = 0;
  const change: PayFactors = { productivity: 0, afterLeases: 0, schedule: 0, taskValue: 0, automation: 0, competition: 0, purchasingPower: 0, mix: 0 };
  const keys = Object.keys(change) as (keyof PayFactors)[];
  for (const [i, row] of start.entries()) {
    for (const role of roles) {
      if (group !== 'mean' && role !== group) continue;
      const x = cell(row, role, a), y = cell(end[i]!, role, b);
      if (!(x.value > 0 && y.value > 0)) throw new RangeError('Pay comparison requires positive survey weights and earnings');
      before += x.value;
      after += y.value;
      const weight = x.value === y.value ? x.value : (y.value - x.value) / logRatio(y.value, x.value);
      for (const key of keys) change[key] += weight * logRatio(y.factors[key], x.factors[key]);
    }
  }
  return { before, after, change };
}
