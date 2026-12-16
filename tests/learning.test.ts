import { describe, expect, it } from 'vitest';
import { country, toyWorld, errors } from './fixture';
import { payrollSchedule } from '../src/data/benchmarks';
import { defaultTraining, hiringBasis } from '../src/data/training';
import { earningsSurvey, payProfile } from '../src/data/dispersion';
import { checkInvariants, makeParams, simulate } from '../src/model';
import { initialLabor, jobAccount, placeWorkers } from '../src/model/employment';
import { advanceTenure, initialTenure, nextTenure, inField, rankAt, training, stages, tenureReport } from '../src/model/learning';
import { careerEarnings, careerRates, householdPaths } from '../src/model/career';
import { locationRates, monthlyIncome } from '../src/model/household';
import { readScenario, scenarioParams, scenarioKey } from '../src/app/scenario';

const opening = { first: 0, second: 0, established: 1 };

describe('experience when a worker changes field', () => {
  it('moves each hire through two explicit years and resets on re-entry', () => {
    const first = advanceTenure(opening, 0, 4);
    expect(first).toEqual({ first: 1, second: 0, established: 0 });
    const second = advanceTenure(first, 4, 4);
    expect(second).toEqual({ first: 0, second: 1, established: 0 });
    expect(advanceTenure(second, 4, 4)).toEqual(opening);
    expect(advanceTenure(first, 1, 4)).toEqual({ first: 0.75, second: 0.25, established: 0 });
    expect(advanceTenure(opening, 0, 0)).toEqual({ first: 0, second: 0, established: 0 });
  });

  it('calibrates a stationary hiring rate without a mechanical second-year increase', () => {
    const c = country('AAA', { work: { office: 40, physical: 39, unemployment: 0.08, longTerm: 0.4 } });
    const start = initialLabor(c), p = makeParams();
    const moved = placeWorkers(start.people, c.work, 0, 0, 0, p);
    const tenure = nextTenure(start.tenure, moved.flows, moved.people);
    for (const stage of stages) {
      expect(tenure.physical[stage]).toBeCloseTo(initialTenure(c.work)[stage]!, 12);
      expect(tenure.office[stage]).toBeCloseTo(initialTenure(c.work)[stage]!, 12);
    }
    const now = jobAccount(c, { ...start, ...moved, tenure }, c.laborForce, p.jobChoice);
    expect(now.physicalFit).toBeCloseTo(1, 12);
    expect(now.officeFit).toBeCloseTo(1, 12);
    const allNew = { ...start, tenure: { ...tenure, office: advanceTenure(opening, 0, 1) } };
    expect(jobAccount(c, allNew, c.laborForce, p.jobChoice).officeFit).toBeLessThan(1);
    expect(jobAccount(c, allNew, c.laborForce, p.jobChoice, 0).officeFit).toBeCloseTo(1, 12);
  });

  it('preserves every observed salary cell with steep and narrow distributions', () => {
    const mix = { first: 0.4, second: 0.2, established: 0.4 };
    expect(hiringBasis()).toEqual(defaultTraining);
    expect(hiringBasis(earningsSurvey('USA').observed)).not.toEqual(defaultTraining);
    for (const curve of [[1], [0.999, 1.001], [0.25, 0.5, 0.75, 2.5]]) {
      const t = training(mix, opening, defaultTraining.office, 1, curve);
      expect(t.relative).toBeLessThan(1);
      expect(inField(mix, t.tilt)).toBeCloseTo(0, 12);
      for (let j = 0; j < curve.length; j++) {
        const mass = stages.map(stage => mix[stage] * (1 + t.tilt[stage] * ((2 * j + 1) / curve.length - 1)));
        expect(mass.every(x => x >= 0)).toBe(true);
        expect(mass.reduce((a, b) => a + b)).toBeCloseTo(1, 12);
      }
    }
    for (const tilt of [-1, -0.5, 0, 0.5, 1]) for (const p of [0, 0.1, 0.5, 0.9, 1]) {
      const q = rankAt(p, tilt);
      expect(q + tilt * (q * q - q)).toBeCloseTo(p, 12);
    }
  });

  it('links experience to output, household wages and payroll tax without paying anyone twice', () => {
    const inputs = toyWorld();
    for (const c of inputs) {
      c.work = { ...c.work, unemployment: 0.05, longTerm: 0.3 };
      c.pay.profile = payProfile('USA', 0.4, 1.8);
      c.pay.taxation = payrollSchedule('USA');
    }
    const p = makeParams('base', {}, { endYear: 2036 });
    const r = simulate(inputs, p);
    expect(errors(r)).toEqual([]);
    const c = inputs[0]!, t = 10, row = r.countries[c.iso3]![t]!;
    for (const field of ['office', 'physical'] as const) {
      const { bands } = tenureReport([row], field);
      expect(bands[0]!.gross).toBeLessThan(bands[2]!.gross);
      expect(bands.reduce((a, b) => a + b.share * b.gross, 0)).toBeCloseTo(row.salary[field], 7);
      expect(bands.reduce((a, b) => a + b.share * b.net, 0)).toBeCloseTo(row.payroll.net[field], 7);
    }
    const family = { office: 1, physical: 1, others: 2, dividends: false };
    const rates = locationRates(r, c.iso3, t);
    const { ubi } = monthlyIncome(rates, { household: family, investment: 0 });
    const paths = householdPaths(row.career, family, rates, ubi, careerRates(c, row, rates));
    const a = careerEarnings(row.career.office, row), b = careerEarnings(row.career.physical, row);
    expect(paths.mean).toBeCloseTo(ubi + (a.takeHome + b.takeHome) / 12, 8);
    const instant = simulate(inputs, makeParams('base', {}, { endYear: 2036, trainingExposure: 0 }));
    expect(instant.world[0]!.gdp).toBeCloseTo(r.world[0]!.gdp, 1);
    expect(instant.world[t]!.gdp).not.toEqual(r.world[t]!.gdp);
    row.jobs.training.physical.mix.second = 0.99;
    expect(checkInvariants(r).some(x => x.code === 'learning')).toBe(true);
  });

  it('links immediate proficiency and double gaps through the URL and validates exposure', () => {
    for (const x of [0, 100, 200]) {
      const s = readScenario(new URLSearchParams('training=' + x));
      const p = scenarioParams(readScenario(new URLSearchParams(scenarioKey(s))));
      expect(p.trainingExposure).toBe(x / 100);
    }
    expect(() => simulate(toyWorld(), makeParams('base', {}, { trainingExposure: -0.2 }))).toThrow(/training gaps/);
  });
});
