import type { PayrollSchedule } from '../data/benchmarks';
import type { CountryInput, Salary } from './types';
import { officeWeight } from './earnings';
import { rankGradient, type Fields } from './learning';

export interface Payroll {
  /** Fractional change in mean take-home pay for a unit tilt toward higher ranks. */
  netGradient: Fields<number>;
  /** Tax and employee contributions as a fraction of gross earnings. */
  rate: Salary;
  /** Annual employee pay after these charges, before any UBI. */
  net: Salary;
  /** Workers with jobs times reported/estimated employee shares by occupation. */
  employees: number;
  officeEmployees: number;
  /** Part of total labor income on which the separate schedule is applied. */
  covered: number;
  personal: number;
  /** Average tax rate on all labor, including unincorporated work. */
  effective: number;
}

/** OECD points are one percentage point apart from 50% to 250% of
 * national mean pay. Index thresholds with that mean. Below the first
 * point, taper the income-tax component to zero and keep payroll charges.
 * Beyond the last point keep the final average rate. Neither extreme
 * purports to reconstruct a future tax code. */
export function personalRate(x: number, table: PayrollSchedule) {
  const { rates, lowContributions } = table;
  if (x < 0.5) return lowContributions + (rates[0]! - lowContributions) * x * 2;
  if (x >= 2.5) return rates[200]!;
  const point = x * 100 - 50, below = Math.floor(point);
  return rates[below]! + (rates[below + 1]! - rates[below]!) * (point - below);
}

/** Average tax on wages is wage-weighted. Progressive schedules make
 * taxes on the group's average paycheck a different quantity. */
export function groupRate(ratio: number, table: PayrollSchedule, curve?: number[]) {
  if (!curve) return personalRate(ratio, table);
  let charge = 0;
  for (const factor of curve) charge += factor * personalRate(ratio * factor, table);
  return charge / curve.length;
}

function rates(x: Salary, table: PayrollSchedule, profile: CountryInput['pay']['profile']) {
  const mean = x.mean || 1;
  return { office: groupRate(x.office / mean, table, profile?.office),
    physical: groupRate(x.physical / mean, table, profile?.physical) };
}

export interface PayrollBasis {
  officeEmployment: number;
  physicalEmployment: number;
  officeCoverage: number;
  physicalCoverage: number;
  ordinary: number;
}

/** Calibrate once. Separate observed employee deductions from the
 * residual ordinary tax that also covers self-employment, indirect taxes
 * and other income. A factor share, a wage and an employee count are
 * different statistics. Scale their overlap together when survey payroll
 * would exceed factor income or the measured public budget. */
export function payrollBasis(c: CountryInput, wages: number, base: number, revenue: number): PayrollBasis {
  const f = c.pay.employeeOfficeFraction;
  const share = Math.min(c.pay.employeeFraction ?? 1, c.cognitiveShare / f, (1 - c.cognitiveShare) / (1 - f));
  const officeEmployment = share * f / c.cognitiveShare;
  const physicalEmployment = share * (1 - f) / (1 - c.cognitiveShare);
  const simple = { officeEmployment, physicalEmployment, officeCoverage: 0, physicalCoverage: 0,
    ordinary: Math.max(0, Math.min(1, revenue / base)) };
  if (!c.pay.taxation || revenue <= 0 || revenue >= base) return simple;
  const physical = c.pay.mean / (1 - f + f * c.pay.premium);
  const office = physical * c.pay.premium;
  const rate = rates({ mean: c.pay.mean, office, physical }, c.pay.taxation, c.pay.profile);
  const officeWages = wages * officeWeight(c);
  const handWages = wages - officeWages;
  const first = c.laborForce * (1 - c.work.unemployment) * share * f * office;
  const second = c.laborForce * (1 - c.work.unemployment) * share * (1 - f) * physical;
  const assessed = first * rate.office + second * rate.physical;
  const coverage = Math.min(1, officeWages / first, handWages / second, assessed ? revenue / assessed : 1,
    (base - revenue) / (first + second - assessed));
  const remainder = base - coverage * (first + second);
  return {
    officeEmployment, physicalEmployment, officeCoverage: coverage * first / officeWages,
    physicalCoverage: coverage * second / handWages,
    ordinary: remainder > 0 ? Math.max(0, Math.min(1, (revenue - coverage * assessed) / remainder)) : simple.ordinary,
  };
}

export function payroll(
  c: CountryInput, basis: PayrollBasis, gross: Salary, officeWorkers: number, otherWorkers: number,
  officeIncome: number, otherIncome: number,
): Payroll {
  const { ordinary } = basis;
  const r = c.pay.taxation ? rates(gross, c.pay.taxation, c.pay.profile) : { office: ordinary, physical: ordinary };
  const officeEmployees = officeWorkers * basis.officeEmployment;
  const otherEmployees = otherWorkers * basis.physicalEmployment;
  const employees = officeEmployees + otherEmployees;
  const office = gross.office * (1 - r.office), physical = gross.physical * (1 - r.physical);
  const mean = (office * officeEmployees + physical * otherEmployees) / employees;
  const covered = officeIncome * basis.officeCoverage + otherIncome * basis.physicalCoverage;
  const personal = officeIncome * basis.officeCoverage * r.office + otherIncome * basis.physicalCoverage * r.physical;
  const wages = officeIncome + otherIncome;
  const effective = wages > 0 ? (personal + ordinary * (wages - covered)) / wages : 0;
  const table = c.pay.taxation;
  const gradient = (field: 'office' | 'physical') => {
    const ratio = gross[field] / (gross.mean || 1);
    return rankGradient(c.pay.profile?.[field], table ? x => x * (1 - personalRate(ratio * x, table)) : undefined);
  };
  return {
    netGradient: { office: gradient('office'), physical: gradient('physical') },
    rate: { ...r, mean: gross.mean ? 1 - mean / gross.mean : 0 }, net: { office, physical, mean },
    employees, officeEmployees, covered, personal, effective,
  };
}

/** The tax schedule uses relative earnings, so one household price
 * deflator converts both gross and take-home pay after prices clear. */
export function realPay(x: Salary, priceIndex: number): Salary {
  return { mean: x.mean / priceIndex, office: x.office / priceIndex, physical: x.physical / priceIndex };
}
