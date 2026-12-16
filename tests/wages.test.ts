import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type History } from '../src/analysis/growth';
import { careerAudit, careerWindows } from '../src/analysis/careers';
import { payWindow, wagePair, wageAudit, type WageHistory } from '../src/analysis/wages';
import { growthHistory } from '../src/data/growth';
import { wageTests } from '../src/data/wage-tests';
import type { Dataset } from '../src/data/validate';
import { payBenchmarks, checkBenchmarks } from '../src/data/benchmarks';
import { makeParams } from '../src/model/params';

const macro: History = JSON.parse(readFileSync('data/history/wdi.json', 'utf8'));
const wages: WageHistory = JSON.parse(readFileSync('data/history/wages.json', 'utf8'));
const halfLife = makeParams('base').trendHalfLife;
const fit = growthHistory.frozen;

describe('historical employee-pay checks', () => {
  it('reproduces the published scores, including periods when flat pay did better', () => {
    const audit = wageAudit(macro, wages, fit, halfLife);
    expect(JSON.parse(JSON.stringify(audit))).toEqual(wageTests);
    expect(audit.mean.pooled.projection).toMatchObject({ withinTen: 57, count: 83 });
    expect(audit.mean.pooled.projection.mean).toBeLessThan(audit.mean.pooled.flat.mean);
    expect(audit.mean.late.projection.mean).toBeGreaterThan(audit.mean.late.flat.mean);
    for (const sample of [audit.office, audit.physical]) {
      expect(sample.pooled.projection).toMatchObject({ withinTen: 23, count: 34 });
    }
  });

  it('requires both observations in one survey without a break', () => {
    const observations = [
      { source: 'BA:1', year: 2015, mean: 10, office: 11 },
      { source: 'BA:2', year: 2019, mean: 20, office: 22 },
    ];
    expect(wagePair({ observations }, 'mean', 2015, 2019)).toBeUndefined();
    observations[1]!.source = 'BA:1';
    const gap = { source: 'BA:1', year: 2017, meanBreak: true };
    const reported = { observations: [...observations, gap] };
    expect(wagePair(reported, 'mean', 2015, 2019)).toBeUndefined();
    expect(wagePair(reported, 'office', 2015, 2019)).toMatchObject({ a: 11, b: 22 });
    gap.year = 2015;
    expect(wagePair(reported, 'mean', 2015, 2019)).toMatchObject({ a: 10, b: 20 });
    gap.year = 2019;
    expect(wagePair(reported, 'mean', 2015, 2019)).toBeUndefined();
  });

  it('prefers a labor force survey and ignores future observations when ranking sources', () => {
    const series = (source: string, year: number) => ({ source, year, mean: year });
    const observations = [2015, 2019].flatMap((t) => ['BA:1', 'BA:2', 'DA:1'].map((s) => series(s, t)));
    observations.push(series('BA:2', 2025), series('DA:1', 2013), series('DA:1', 2014));
    expect(wagePair({ observations }, 'mean', 2015, 2019)?.source).toBe('BA:1');
    observations.push(series('BA:2', 2014));
    expect(wagePair({ observations }, 'mean', 2015, 2019)?.source).toBe('BA:2');
  });

  it('deflates the measured pay change without using future wages or labor output as predictors', () => {
    const reports = structuredClone(wages);
    const forecast = () => payWindow(macro, reports, fit, halfLife, 2015, 2019, 'mean').find((x) => x.iso === 'USA')!;
    const record = forecast();
    const us = reports.country.USA!;
    const end = 2019 - reports.first;
    us.cpi![end] = us.cpi![end]! * 3;
    us.perWorker![end] = us.perWorker![end]! * 5;
    const final = us.observations.find((r) => r.year === 2019 && r.source === record.source)!;
    final.mean = final.mean! * 2;
    const changed = forecast();
    expect(changed.projected).toBe(record.projected);
    expect(changed.actual).toBeCloseTo(record.actual * 2 / 3, 10);
    expect(changed.measuredOutput).toBeCloseTo(record.measuredOutput! * 5, 10);
    us.cpi![end] = null;
    expect(forecast()).toBeUndefined();
  });
});

describe('starting employee pay', () => {
  const data: Dataset = JSON.parse(readFileSync('data/build/dataset.json', 'utf8'));
  const reference = payBenchmarks(data);
  const local = (iso: string) => reference(iso, 100000, 0.4).pay;

  it('distinguishes local reports, restricted coverage and estimates', () => {
    checkBenchmarks();
    const records = Object.keys(data.countries).map(local);
    expect(records.filter((x) => x.meanYear)).toHaveLength(87);
    expect(records.filter((x) => x.splitYear)).toHaveLength(74);
    expect(local('SGP')).toMatchObject({ mean: 87281.94, meanYear: 2025, source: { agency: 'SingStat' } });
    expect(local('MDG')).toMatchObject({ mean: 2366.13, meanYear: 2022, source: { agency: 'INSTAT' } });
    expect(local('SAU').source?.scope).toContain('Full-time');
    expect(local('CHN').source?.scope).toContain('Urban private');
    expect(local('USA').meanYear).toBe(2025);
    expect(local('TWN').meanYear).toBeUndefined();
  });

  it('sets the occupation premium using the actual employee counts without replacing the headline mean', () => {
    const sample = JSON.parse(readFileSync('data/history/earnings.json', 'utf8')).QAT;
    const n: number[] = sample.employees;
    const weighted = n.map((count, i) => count * sample.wages[i]);
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    const office = sum(weighted.slice(0, 4)) / sum(n.slice(0, 4));
    const physical = sum(weighted.slice(4)) / sum(n.slice(4));
    expect(sum(weighted) / sum(n)).not.toBeCloseTo(sample.monthly);
    const pay = local('QAT');
    expect(pay).toMatchObject({ splitAgency: 'NPC', splitYear: 2024, mean: 58520.99 });
    expect(pay.premium).toBeCloseTo(office / physical, 6);
    expect(pay.employeeOfficeFraction).toBeCloseTo(sum(n.slice(0, 4)) / sum(n), 6);
  });
});

describe('predicting employment shares', () => {
  const params = makeParams('base');
  it('uses the same occupation placement model and reports how small its advantage is', () => {
    const scores = careerAudit(wages, params);
    const best = scores.slice().sort((a, b) => a.early.model - b.early.model)[0]!;
    expect(best.offerYears).toBe(params.offerYears);
    expect(best.early.observations).toBe(118);
    expect(best.late.observations).toBe(70);
    expect(best.pooled.economies).toBe(26);
    expect(best.pooled.model).toBeCloseTo(0.8018, 4);
    expect(best.pooled.unchanged).toBeCloseTo(0.8043, 4);
    expect(scores[0]!.late.model).toBeLessThan(best.late.model);
    expect(scores[0]!.early.model).toBeGreaterThan(best.early.model);
  });

  it('keeps the target year out of the decision', () => {
    const changed = structuredClone(wages);
    const first = careerWindows(changed, params)[0]!;
    const after = changed.country[first.iso]!.observations.find((r) => r.year === first.year && r.source === first.source)!;
    after.officeShare = after.officeShare! / 2;
    after.office = 1e9;
    expect(careerWindows(changed, params)[0]!).toEqual({ ...first, observed: first.observed / 2 });
    after.jobsBreak = true;
    expect(careerWindows(changed, params)[0]!).not.toEqual(first);
  });
});
