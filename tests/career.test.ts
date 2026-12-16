import { describe, expect, it } from 'vitest';
import { country, toyWorld, errors } from './fixture';
import { careerOutcomes, careerStep, startCareer, householdPaths, type Careers } from '../src/model/career';
import { householdPay, householdRates, locationRates, monthlyIncome, payLevels, single } from '../src/model/household';
import { checkInvariants, makeParams, simulate } from '../src/model';
import type { Transitions } from '../src/model/employment';
import { payrollSchedule } from '../src/data/benchmarks';
import { personalRate } from '../src/model/payroll';
import { payProfile } from '../src/data/dispersion';
import { standard, summarize } from '../src/app/scenario';
import { readLocation, locationFor } from '../src/app/navigation';
import { metricValue } from '../src/app/scale';
import { amounts } from '../src/app/trend';
import { scenarioCsv } from '../src/app/export';

const flows: Transitions = {
  office: { office: 0.1, physical: 0.2, seeking: 0.1, outside: 0.1 },
  physical: { office: 0, physical: 0.1, seeking: 0, outside: 0 },
  seeking: { office: 0.2, physical: 0, seeking: 0, outside: 0 },
  outside: { office: 0, physical: 0.1, seeking: 0.1, outside: 0 },
};
const established = { first: 0, second: 0, established: 1 };
const tenure = { office: established, physical: established };
const paths: Careers = {
  from: 2026,
  office: { ...startCareer('office').continuous, office: 0.2, physical: 0.4, seeking: 0.2, outside: 0.2,
    tenure, workers: 100, gross: 20_000, yearsPaid: 0.6, uninterrupted: 0.6 },
  physical: { ...startCareer('physical').continuous, physical: 0.5, seeking: 0.5,
    tenure, workers: 200, gross: 40_000, yearsPaid: 0.5, uninterrupted: 0.5 },
};
const rates = { office: 12_000, physical: 24_000, ubi: 18_000, cashPerDollar: 0.02 };

describe('Following an original group of workers', () => {
  it('distinguishes uninterrupted paid work from returning to a job after a gap', () => {
    const first = careerStep(startCareer('office'), flows);
    expect(first.continuous).toEqual({ office: 0.2, physical: 0.4, seeking: 0, outside: 0 });
    expect(first.interrupted).toEqual({ office: 0, physical: 0, seeking: 0.2, outside: 0.2 });
    const later = careerStep(first, flows);
    expect(later.continuous.office).toBeCloseTo(0.04);
    expect(later.continuous.physical).toBeCloseTo(0.48);
    expect(later.interrupted.office).toBeCloseTo(0.2);
    expect(later.interrupted.physical).toBeCloseTo(0.1);
    expect(later.interrupted.seeking).toBeCloseTo(0.14);
    expect(later.interrupted.outside).toBeCloseTo(0.04);
    expect(() => careerStep(first, { ...flows, outside: startCareer('office').interrupted })).toThrow('Missing transitions');
  });
  it('enumerates joint employment outcomes, preserving nonwage cash and never assigning workers to dependents', () => {
    const h = { office: 1, physical: 1, others: 2, dividends: true };
    const x = householdPaths(paths, h, rates, 6300);
    expect(x.nonePaid).toBeCloseTo(0.2);
    expect(x.allPaid).toBeCloseTo(0.30);
    expect(x.p10).toBe(6300);
    expect(x.mean).toBeCloseTo(8300);
    expect(x.uninterrupted).toBeCloseTo(0.30);
    expect(x.distribution.reduce((s, v) => s + v.mass, 0)).toBeCloseTo(1);
    expect(x.distribution.every(q => q.office + q.physical <= 2)).toBe(true);
    const all = householdPaths(paths, { ...h, office: 12, physical: 12 }, rates, 0);
    expect(all.distribution.reduce((s, v) => s + v.mass, 0)).toBeCloseTo(1, 10);
    expect(all.mean).toBeCloseTo(24000, 7);
    expect(() => householdPaths(paths, { ...h, office: -1 }, rates, 0)).toThrow('Invalid');
  });

  it('normalizes each starting field and rolls forward at most ten years of transitions', () => {
    const inputs = toyWorld();
    inputs.forEach(c => { c.work = { ...c.work, unemployment: 0.05, longTerm: 0.25 }; });
    const r = simulate(inputs, makeParams('base', {}, { endYear: 2042 }));
    expect(errors(r)).toEqual([]);
    const series = r.countries.AAA!;
    expect(series[0]!.career.physical.physical).toBe(1);
    expect(series[10]!.career.from).toBe(2026);
    expect(series[11]!.career.from).toBe(2027);
    for (const x of series) for (const start of ['office', 'physical'] as const) {
      const job = x.career[start];
      expect(job.office + job.physical + job.seeking + job.outside).toBeCloseTo(1, 12);
      expect(job.uninterrupted).toBeLessThanOrEqual(job.office + job.physical + 1e-10);
    }
    const last = series.at(-1)!;
    expect(last.career.office.gross).toBe(series[6]!.salary.office);
    const cohort = careerOutcomes([last], 'office');
    expect(cohort.gross).toBeCloseTo(last.salary.office * cohort.office + last.salary.physical * cohort.physical);
    last.career.office.seeking = 1;
    expect(checkInvariants(r).find(i => i.code === 'career-paths')?.year).toEqual(2042);
  });
});

describe('Household pay rank', () => {
  it('taxes the individual annual income relative to the national mean', () => {
    const c = country('AAA');
    c.pay.taxation = payrollSchedule('USA');
    c.pay.profile = { office: [0.4, 0.8, 1, 1.8], physical: [0.1, 0.3, 0.7, 2.9] };
    const gross = { mean: 20_000, office: 30_000, physical: 15_000 };
    const y = householdPay(c, gross, rates, 'median');
    expect(y.grossOffice).toBe(27_000);
    expect(y.grossPhysical).toBe(7500);
    expect(y.office).toBeCloseTo(27000 * (1 - personalRate(1.35, c.pay.taxation!)), 9);
    expect(y.ubi).toBe(rates.ubi);
    expect(y.cashPerDollar).toBe(rates.cashPerDollar);
  });
  it('persists valid rank choices and keeps earlier links on average pay', () => {
    const codes = new Set(['USA']);
    const state = readLocation('#m=household&c=USA&earn=p10&hh=1.1.1', codes);
    expect(state.household.level).toBe('p10');
    expect(readLocation(locationFor(state), codes)).toEqual(state);
    expect(readLocation('#earn=500', codes).household).toEqual(single);
  });
  it('agrees across the household controls, trend, individual and world summaries and exports', () => {
    const inputs = toyWorld();
    for (const [i, c] of inputs.entries()) {
      c.pay.profile = payProfile('USA', 0.4, 1.8);
      if (i % 2) c.pay.taxation = payrollSchedule('USA');
    }
    const r = simulate(inputs, makeParams('base', {}, { endYear: 2036 }));
    const summary = summarize(r), iso = 'AAA', c = inputs[0]!;
    for (const level of payLevels) {
      const h = { office: 1, physical: 1, others: 2, dividends: true, level };
      const plan = { household: h, investment: 125_000 };
      const line = amounts(summary, inputs, iso, 'household', plan);
      const global = amounts(summary, inputs, null, 'household', plan);
      const csv = scenarioCsv(r, standard('base'), iso, plan.investment, h).trim().split('\r\n');
      const headers = csv[0]!.split(',');
      for (const [t, year] of r.years.entries()) {
        const row = r.countries.AAA![t]!;
        const local = locationRates(r, iso, t, level), overall = locationRates(r, null, t, level);
        if (level !== 'average') {
          expect(local.grossOffice).toBeCloseTo(row.payBands.office[level], 5);
          expect(local.grossPhysical).toBeCloseTo(row.payBands.physical[level], 5);
        }
        const total = monthlyIncome(local, plan).total;
        expect(metricValue('household', row, c, plan, r)).toBeCloseTo(total, 8);
        expect(line[t]).toBeCloseTo(total, 8);
        expect(global[t]).toBeCloseTo(monthlyIncome(overall, plan).total, 8);
        const fields = csv[t + 1]!.split(',');
        expect(fields).toHaveLength(headers.length);
        expect(Number(fields[headers.indexOf('monthly_household_total_2026_ppp')])).toBeCloseTo(total, 7);
        expect(fields[headers.indexOf('household_salary_level')]).toBe(level);
        expect(Number(fields[headers.indexOf('starting_job_year')])).toBe(Math.max(2026, year - 10));
        expect(householdRates(c, row, 0).ubi).toBe(row.ubiPerPerson);
      }
    }
  });
});

