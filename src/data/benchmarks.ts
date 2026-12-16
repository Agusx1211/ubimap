import { earningsSurvey, payProfile } from './dispersion';
import { hiringBasis } from './training';
import type { PayProfile } from '../model/pay-profile';
import { checkValuations } from './multiples';
import { workBenchmark } from './work';
import personal from '../../data/benchmarks/payroll.json';
import pay from '../../data/benchmarks/pay.json';
import business from '../../data/benchmarks/tax.json';
import equity from '../../data/benchmarks/equity.json';
import { COUNTRIES } from './countries';
import type { Dataset } from './validate';

interface PaySource {
  agency: string;
  scope: string;
  links: string[];
}

interface Report {
  source?: PaySource;
  splitAgency?: string;
  employeeFraction?: number;
  employmentYear?: number;
  officeFraction?: number;
  employeeOfficeFraction?: number;
  jobsYear?: number;
  premium?: number;
  splitYear?: number;
  annual2026?: number;
  payYear?: number;
}

export interface PayrollSchedule { rates: number[]; lowContributions: number }
const schedules: Record<string, PayrollSchedule> = personal.country;
export const payrollYear = personal.year;
export function payrollSchedule(iso: string) { return schedules[iso]; }

const reports: Record<string, Report> = pay.country;
const taxRates: Record<string, { percent: number; source: string; year: number }> = business.country;
export function businessRate(iso: string) {
  const x = taxRates[iso];
  if (!x || !(x.percent >= 0 && x.percent <= 100) || ![2025, 2026].includes(x.year)) {
    throw new Error(`${iso}: missing statutory business tax rate`);
  }
  return { corporateRate: x.percent / 100, corporateSource: x.source, corporateYear: x.year };
}
const weights: Record<string, number> = equity.weights;
export function equityWeight(iso3: string) { return weights[iso3] ?? 0; }
export const equityDate = equity.asOf;
export const equityCoverage = equity.coverage;

export interface PayBenchmark {
  source?: PaySource;
  splitAgency?: string;
  /** Employee earnings rebased to 2026 purchasing power. */
  mean: number;
  premium: number;
  meanYear?: number;
  splitYear?: number;
  jobsYear?: number;
  /** Employees only, distinct from the composition of all work. */
  employeeOfficeFraction: number;
  employeeFraction?: number;
  employmentYear?: number;
  taxation?: PayrollSchedule;
  profile?: PayProfile;
  hiring?: ReturnType<typeof hiringBasis>;
}

function median(xs: number[]) {
  xs.sort((a, b) => a - b);
  return (xs[Math.floor(xs.length / 2)]! + xs[Math.ceil(xs.length / 2) - 1]!) / 2;
}

/** Missing pay uses the cross-country median pay / GDP per worker ratio.
 * Use the median observed pay premium where occupation pay is missing.
 * Save the years so the viewer can disclose each distinct imputation. */
export function payBenchmarks(dataset: Dataset) {
  const fractions = Object.values(reports).flatMap((r) => r.employeeFraction ?? []);
  const employees = median(fractions);
  const employeesInOecd = median(Object.keys(schedules).flatMap((iso) => reports[iso]?.employeeFraction ?? []));
  const premium = median(Object.values(reports).flatMap((r) => r.premium ?? []));
  const ratios = Object.entries(dataset.countries).flatMap(([iso, d]) => {
    const pay = reports[iso]?.annual2026;
    return pay ? [pay * d.labor_force! * (1 - workBenchmark(iso).unemployment) / d.gdp_ppp!] : [];
  });
  const fraction = ratios.length ? median(ratios) : 1 - 0.35;
  return (iso: string, outputPerWorker: number, proxyJobs: number) => {
    const r = reports[iso];
    const cognitiveShare = r?.officeFraction ?? proxyJobs;
    const pay: PayBenchmark = {
      mean: r?.annual2026 ?? outputPerWorker * fraction,
      premium: r?.premium ?? premium,
      meanYear: r?.payYear, source: r?.source, splitAgency: r?.splitAgency,
      splitYear: r?.splitYear,
      jobsYear: r?.jobsYear,
      employeeOfficeFraction: r?.employeeOfficeFraction ?? cognitiveShare,
      employeeFraction: r?.employeeFraction ?? (schedules[iso] ? employeesInOecd : employees),
      employmentYear: r?.employmentYear, taxation: schedules[iso],
    };
    pay.hiring = hiringBasis(earningsSurvey(iso).observed);
    pay.profile = payProfile(iso, pay.employeeOfficeFraction, pay.premium);
    return { cognitiveShare, pay };
  };
}

export function checkBenchmarks() {
  const valid = new Set(COUNTRIES.map((c) => c.iso3));
  checkValuations(valid);
  for (const code of valid) businessRate(code);
  for (const [iso, s] of Object.entries(schedules)) {
    if (!valid.has(iso) || payrollYear !== 2025 || s.rates.length !== 201 ||
        ![s.lowContributions, ...s.rates].every((r) => r >= 0 && r < 1)) throw new Error(`${iso}: invalid tax schedule`);
  }
  for (const [iso, r] of Object.entries(reports)) {
    if (!valid.has(iso)) throw new Error(`Unknown earnings market ${iso}`);
    const src = r.source;
    if (src && (!src.agency || !src.scope || !src.links.length || !src.links.every((url) => new URL(url).protocol === 'https:'))) {
      throw new Error(`${iso}: invalid earnings source`);
    }
    if (r.splitAgency && r.splitAgency !== src?.agency) throw new Error(`${iso}: missing occupational source`);
    for (const [value, year] of [[r.annual2026, r.payYear], [r.premium, r.splitYear],
      [r.employeeFraction, r.employmentYear], [r.officeFraction, r.jobsYear], [r.employeeOfficeFraction, r.splitYear]] as const) {
      if (value === undefined && year === undefined) continue;
      if (!(value && value > 0) || !Number.isFinite(value) || !year || year < 2019 || year > 2025) {
        throw new Error(`${iso}: invalid earnings benchmark`);
      }
    }
    if ((r.employeeFraction ?? 0) > 1 || (r.officeFraction ?? 0) >= 1 || (r.employeeOfficeFraction ?? 0) >= 1) {
      throw new Error(`${iso}: invalid occupation mix`);
    }
  }
  let sum = 0;
  for (const [iso, f] of Object.entries(weights)) {
    if (!valid.has(iso) || !(f > 0 && f <= 1)) throw new Error(`${iso}: invalid equity weight`);
    sum += f;
  }
  if (Math.abs(sum - 1) > 1e-8 || equityCoverage < 0.95 || equityCoverage > 1) throw new Error('Invalid equity basket');
}

