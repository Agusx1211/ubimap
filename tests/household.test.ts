import { describe, it, expect } from 'vitest';
import { country, toyWorld, errors } from './fixture';
import { payrollSchedule } from '../src/data/benchmarks';
import { simulate, makeParams, checkInvariants } from '../src/model';
import { payrollBasis, personalRate, payroll } from '../src/model/payroll';
import { locationRates, monthlyIncome, householdRates, single } from '../src/model/household';
import { worldPay } from '../src/model/outcomes';
import { readLocation, locationFor, householdFrom } from '../src/app/navigation';
import { amounts } from '../src/app/trend';
import { summarize, standard } from '../src/app/scenario';
import { scenarioCsv } from '../src/app/export';
import { metricValue } from '../src/app/scale';

const us = payrollSchedule('USA')!;
const family = { household: { office: 1, physical: 1, others: 2, dividends: true }, investment: 100_000 };

describe('employee counts and labor taxes', () => {
  it('uses the single-earner OECD curve, with explicit behavior on either side', () => {
    expect(personalRate(1, us)).toBeCloseTo(0.24314295, 6);
    expect(personalRate(1.005, us)).toBeCloseTo((us.rates[50]! + us.rates[51]!) / 2, 10);
    expect(personalRate(0, us)).toBe(us.lowContributions);
    expect(personalRate(0.5, us)).toBeCloseTo(us.rates[0]!, 12);
    expect(personalRate(5, us)).toBe(us.rates.at(-1));
    expect(payrollSchedule('AAA')).toBeUndefined();
  });

  it('separates direct employee deductions from other ordinary revenue', () => {
    const c = country('AAA', { pay: { premium: 1, employeeFraction: 0.6, employeeOfficeFraction: 0.4,
      mean: 40_000, taxation: us } });
    const wages = 4e11, base = 1e12, target = 2e11;
    const basis = payrollBasis(c, wages, base, target);
    const net = payroll(c, basis, { office: 40_000, physical: 40_000, mean: 40_000 },
      0.4 * c.laborForce, 0.6 * c.laborForce, 0.4 * wages, 0.6 * wages);
    expect(net.employees).toBeCloseTo(0.6 * c.laborForce);
    expect(net.net.mean).toBeCloseTo(40_000 * (1 - personalRate(1, us)));
    expect(net.personal + basis.ordinary * (base - net.covered)).toBeCloseTo(target, 2);
    expect(net.effective * wages).toBeCloseTo(net.personal + basis.ordinary * (wages - net.covered), 2);
    const low = payrollBasis(c, wages, base, 5e9);
    expect(low.officeCoverage).toBeLessThan(basis.officeCoverage);
  });

  it('keeps wages, contributions and nonemployee income consistent as jobs migrate', () => {
    const world = toyWorld();
    world[0]!.pay = { premium: 1.65, employeeOfficeFraction: 0.68, employeeFraction: 0.81,
      mean: 65_000, taxation: us };
    const r = simulate(world, makeParams('base', {}, { endYear: 2041 }));
    expect(errors(r)).toEqual([]);
    const [opening, later] = [r.countries.AAA![0]!, r.countries.AAA!.at(-1)!];
    expect(opening.salary.mean).toBeCloseTo(65_000);
    expect(opening.salary.office / opening.salary.physical).toBeCloseTo(1.65);
    expect(opening.payroll.officeEmployees / opening.payroll.employees).toBeCloseTo(0.68);
    expect(worldPay([later], 'net').mean).toBeCloseTo(later.payroll.net.mean);
    expect(later.salary.mean).not.toEqual(opening.salary.mean);
    later.payroll.net.mean += 50;
    expect(checkInvariants(r).some((i) => i.code === 'payroll')).toBe(true);
  });
});

describe('household scenarios', () => {
  const result = simulate(toyWorld(), makeParams('base', {}, { endYear: 2036 }));
  const summary = summarize(result);
  it('adds every resident once, pays dividends as cash and never spends the initial balance', () => {
    const income = { office: 72_000, physical: 48_000, ubi: 6_000, cashPerDollar: 0.024 };
    expect(monthlyIncome(income, family)).toEqual({ pay: 10_000, ubi: 2_000, cash: 200, total: 12_200, perPerson: 3_050 });
    const noJob = { office: 0, physical: 0, others: 3, dividends: false };
    expect(monthlyIncome(income, { ...family, household: noJob }).total).toBe(1_500);
    expect(monthlyIncome(locationRates(result, 'AAA', 0), family).cash).toBe(0);
    expect(() => monthlyIncome(income, { ...family, household: { ...noJob, others: 0 } })).toThrow();
  });
  it('converts only foreign cash, without deflating real earnings or UBI twice', () => {
    const r = { ...result.countries.AAA![1]!, priceIndex: 2 };
    const rates = householdRates({ ...result.inputs[0]!, priceLevel: 0.25 }, r, 0.05);
    expect(rates.cashPerDollar).toBeCloseTo(0.1);
    expect(rates.ubi).toBe(r.ubiPerPerson);
    expect(rates.office).toBe(r.payroll.net.office);
  });
  it('round-trips dependents, dates and cash options and rejects malformed profiles', () => {
    const valid = new Set(['USA']);
    const state = readLocation('#m=household&hh=0.1.3&div=1&cash=30000&c=USA&y=2087', valid);
    expect(state.household).toEqual({ office: 0, physical: 1, others: 3, dividends: true });
    expect(readLocation(locationFor(state), valid)).toEqual(state);
    for (const raw of ['0.0.0', '1.1.21', '1.-1.1', '1.2.', '1.2.0.0', '1. NaN.2', null]) {
      expect(householdFrom(raw, false)).toEqual(single);
    }
  });
  it('agrees across the map, chart, comparison run and downloadable accounts', () => {
    const world = amounts(summary, result.inputs, null, 'household', family);
    const csv = scenarioCsv(result, standard('base'), 'AAA', family.investment, family.household).trim().split('\r\n');
    const header = csv[0]!.split(',');
    const line = amounts(summary, result.inputs, 'AAA', 'household', family);
    result.years.forEach((_, t) => {
      const row = result.countries.AAA![t]!;
      const total = monthlyIncome(locationRates(result, 'AAA', t), family).total;
      expect(metricValue('household', row, result.inputs[0]!, family, result)).toBeCloseTo(total, 8);
      expect(world[t]).toBeCloseTo(monthlyIncome(locationRates(result, null, t), family).total, 8);
      expect(line[t]).toBeCloseTo(total, 8);
      const fields = csv[t + 1]!.split(',');
      expect(fields.length).toBe(header.length);
      expect(Number(fields[header.indexOf('monthly_household_total_2026_ppp')])).toBeCloseTo(total, 8);
    });
  });
});
