import type { PayProfile, WagePoint } from './pay-profile';
import type { CountryInput, CountryYear, Salary } from './types';

export interface EarningsBand {
  p10: number; median: number; p90: number; gini: number;
}
export interface EarningsBands { all: EarningsBand; office: EarningsBand; physical: EarningsBand }
type Staff = Pick<CountryYear['payroll'], 'employees' | 'officeEmployees'>;

const empty = (): EarningsBand => ({ p10: 0, median: 0, p90: 0, gini: 0 });
const compare = (a: WagePoint, b: WagePoint) => a.pay - b.pay;

/** Interpolate between the population midpoints of adjacent cells.
 * The Gini compares all pairs, including those in different fields. */
export function earningsBand(sample: WagePoint[]): EarningsBand {
  const x = sample.sort(compare);
  let total = 0;
  for (const p of x) total += p.weight;
  if (!total) return empty();
  const values = [0.1 * total, 0.5 * total, 0.9 * total];
  let people = 0, bill = 0, difference = 0, prior = 0, last = 0, k = 0;
  for (const { pay, weight } of x) {
    if (!weight) continue;
    const mid = people + weight / 2;
    while (k < 3 && mid >= values[k]!) {
      values[k] = !people ? pay : last + (pay - last) * (values[k]! - prior) / (mid - prior);
      k++;
    }
    difference += (2 * mid - total) * pay * weight;
    people += weight;
    bill += pay * weight;
    prior = mid;
    last = pay;
  }
  while (k < 3) values[k++] = last;
  return { p10: values[0]!, median: values[1]!, p90: values[2]!, gini: bill > 0 ? Math.max(0, difference / (total * bill)) : 0 };
}

function add(target: WagePoint[], wage: number, staff: number, curve: number[] = [1]) {
  const weight = staff / curve.length;
  for (const x of curve) target.push({ pay: x * wage, weight });
}
function combine(office: WagePoint[], physical: WagePoint[]) {
  // Sort just once for each occupation. The concatenation has two sorted runs.
  return { office: earningsBand(office), physical: earningsBand(physical), all: earningsBand(office.concat(physical)) };
}

export function countryBands(profile: PayProfile | undefined, gross: Salary, staff: Staff): EarningsBands {
  const office: WagePoint[] = [], physical: WagePoint[] = [];
  add(office, gross.office, staff.officeEmployees, profile?.office);
  add(physical, gross.physical, staff.employees - staff.officeEmployees, profile?.physical);
  return combine(office, physical);
}

export function globalBands(inputs: CountryInput[], rows: Pick<CountryYear, 'salary' | 'payroll'>[]): EarningsBands {
  const office: WagePoint[] = [], physical: WagePoint[] = [];
  inputs.forEach((c, i) => {
    const { payroll, salary } = rows[i]!;
    add(office, salary.office, payroll.officeEmployees, c.pay.profile?.office);
    add(physical, salary.physical, payroll.employees - payroll.officeEmployees, c.pay.profile?.physical);
  });
  return combine(office, physical);
}

