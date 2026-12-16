import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fromDeciles, fromSurvey, allocateProfile, wagePowers } from '../src/model/pay-profile';
import { countryBands, earningsBand, globalBands } from '../src/model/pay-bands';
import { groupRate, personalRate } from '../src/model/payroll';
import { payrollSchedule } from '../src/data/benchmarks';
import { checkDispersion, earningsSurvey, payProfile } from '../src/data/dispersion';
import { dispersionAudit, type WageShapes } from '../src/analysis/dispersion';
import { makeParams, buildInputs, simulate, checkInvariants } from '../src/model';
import dataset from '../data/build/dataset.json';
import { country, sumOf, errors } from './fixture';
import { summarize, standard } from '../src/app/scenario';
import { amounts } from '../src/app/trend';
import { metricValue } from '../src/app/scale';
import { scenarioCsv } from '../src/app/export';

const history: WageShapes = JSON.parse(readFileSync('data/history/dispersion.json', 'utf8'));
const report = JSON.parse(readFileSync('data/benchmarks/dispersion.json', 'utf8'));
const asPoints = (x: number[]) => x.map(pay => ({ pay, weight: 1 }));

describe('Employee pay distributions', () => {
  it('integrates the full upper tail and recovers both moments on either side of parity', () => {
    for (const [m, g] of [[0.5, 0.62], [1, 0.23], [1.1, 0.29], [0.715, 0.437]] as const) {
      const curve = fromSurvey(m, g, 1000);
      expect(sumOf(curve)).toBeCloseTo(curve.length, 8);
      expect(curve).toEqual(curve.slice().sort((x, y) => x - y));
      const b = earningsBand(asPoints(curve));
      expect(b.median).toBeCloseTo(m, 3);
      expect(b.gini).toBeCloseTo(g, 3);
      expect(wagePowers(m, g).adjusted).toBe(false);
    }
    const low = wagePowers(0.45, 0.1);
    expect(low.adjusted).toBe(true);
    expect(2 / (low.a + low.b)).toBeGreaterThan(0.45);
    expect(earningsBand(asPoints(fromSurvey(0.45, 0.1, 1000))).gini).toBeCloseTo(0.1, 3);
    expect(() => fromSurvey(0, 0.1)).toThrow();
  });
  it('honors percentile ratios in a full-time survey and allocates an observed national distribution across fields', () => {
    const x = fromDeciles({ year: 2020, lower: 1.6, upper: 2.4 }, 1000);
    const b = earningsBand(asPoints(x));
    expect(b.median / b.p10).toBeCloseTo(1.6, 3);
    expect(b.p90 / b.median).toBeCloseTo(2.4, 3);
    for (const premium of [0.8, 1, 1.6]) {
      const profile = allocateProfile(x, 0.4, premium);
      const hand = 1 / (0.4 * premium + 0.6);
      const r = countryBands(profile, { mean: 1, office: hand * premium, physical: hand },
        { employees: 100, officeEmployees: 40 });
      expect(r.all.median).toBeCloseTo(b.median, 2);
      expect(r.all.gini).toBeCloseTo(b.gini, 2);
    }
    expect(() => allocateProfile([1, 1], 0.5, 2)).toThrow('Incompatible');
  });
  it('includes the wage gap between countries and weights workers, including fractional counts', () => {
    const points = [{ pay: 1, weight: 0.8 }, { pay: 4, weight: 0.2 }];
    const brute = points.flatMap(p => points.map(q => p.weight * q.weight * Math.abs(p.pay - q.pay)));
    const direct = earningsBand(points);
    expect(direct.gini).toBeCloseTo(sumOf(brute) / (2 * 1.6), 12);
    const c = country('AAA'), d = country('BBB');
    const mk = (pay: number, employees: number) => ({
      salary: { mean: pay, office: pay, physical: pay },
      payroll: { employees, officeEmployees: employees / 2 },
    });
    const combined = globalBands([c, d], [mk(1, 8), mk(4, 2)] as Parameters<typeof globalBands>[1]);
    expect(combined.all.gini).toBeCloseTo(direct.gini);
    expect(combined.office.gini).toBeCloseTo(direct.gini);
  });
  it('aggregates income tax on individual paychecks, not a single representative employee', () => {
    const table = payrollSchedule('USA')!;
    const curve = [0.3, 0.8, 1.05, 1.85];
    const expected = sumOf(curve.map(x => x * personalRate(x, table))) / 4;
    expect(groupRate(1, table, curve)).toBeCloseTo(expected, 12);
    expect(expected).toBeGreaterThan(personalRate(1, table));
    expect(groupRate(1, table, [1, 1])).toBe(personalRate(1, table));
  });
  it('keeps reference shares comparable and reproduces the held-out results', () => {
    checkDispersion();
    const output = dispersionAudit(history);
    expect(output).toEqual(report);
    expect(output.test.combined.observations).toBe(193);
    expect(output.test.afterFive.observations).toBe(66);
    expect(output.test.countries).toBe(20);
    const us = earningsSurvey('USA').observed!;
    expect(us.groups).toHaveLength(9);
    expect(us.gini).toBe(0.437);
    expect(earningsSurvey('JPN').decile?.year).toBe(2025);
    expect(output.recent).toBe(70);
    expect(payProfile('ZZZ', 0.5, 1)).toEqual(report.fallback);
  });
  it('preserves calibrated means, taxes, map values and CSV, and catches invalid bands', () => {
    const p = makeParams('base', {}, { endYear: 2028 });
    const inputs = buildInputs(dataset as unknown as Parameters<typeof buildInputs>[0],
      dataset.geo as unknown as Parameters<typeof buildInputs>[1], p);
    const r = simulate(inputs, p);
    expect(errors(r)).toEqual([]);
    const c = inputs.find(c => c.iso3 === 'USA')!;
    const row = r.countries.USA![0]!;
    expect(row.salary.mean).toBeCloseTo(c.pay.mean, 2);
    expect(row.payBands.all.median).toBeGreaterThan(50_000);
    expect(row.payBands.all.median).toBeLessThan(60_000);
    expect(row.payBands.all.gini).toBeCloseTo(0.437, 2);
    expect(metricValue('median', row, c)).toBe(row.payBands.all.median);
    const sum = summarize(r);
    expect(amounts(sum, inputs, 'USA', 'median')[0]).toBe(row.payBands.all.median);
    expect(amounts(sum, inputs, null, 'median')[0]).toBe(r.world[0]!.payBands.all.median);
    const csv = scenarioCsv(r, standard('base'), 'USA').trim().split('\r\n');
    const headers = csv[0]!.split(',');
    expect(Number(csv[1]!.split(',')[headers.indexOf('employee_earnings_median_2026_ppp')])).toBeCloseTo(row.payBands.all.median, 2);
    row.payBands.all.p90 = -1;
    row.payroll.net.physical += 500;
    const codes = checkInvariants(r).map(i => i.code);
    expect(codes).toContain('pay-bands');
    expect(codes).toContain('pay-band-tax');
  });
});

