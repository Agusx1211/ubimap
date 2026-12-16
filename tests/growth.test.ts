import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { growthAudit, observations, predictors, type History } from '../src/analysis/growth';
import { accuracy, fitTrend } from '../src/analysis/fit';
import { checkGrowth, growthEstimate, growthHistory, growthRecord, growthFit } from '../src/data/growth';
import { ordinaryTrend, trendLimits } from '../src/model/growth';
import { makeParams } from '../src/model/params';

const data: History = JSON.parse(readFileSync('data/history/wdi.json', 'utf8'));

describe('historical growth estimates', () => {
  it('rebuilds the estimates in the app from annual observations', () => {
    checkGrowth();
    const result = growthAudit(data, makeParams('base').trendHalfLife);
    expect(result.benchmark).toEqual(JSON.parse(readFileSync('data/benchmarks/growth.json', 'utf8')));
    expect(result.candidates.sort((a, b) => a.mean - b.mean)[0]!.feature).toBe('signal');
    expect(growthHistory.observations).toBe(792);
    expect(growthHistory.pooled.fitted.count).toBe(197);
    expect(growthHistory.decade.fitted.withinTen).toBe(57);
    expect(growthHistory.pooled.fitted.mean).toBeLessThan(growthHistory.pooled.incumbent.mean);
    expect(growthHistory.late.fitted.mean).toBeGreaterThan(growthHistory.late.incumbent.mean);
  });

  it('cannot use future revisions to change forecast inputs or the frozen fit', () => {
    const altered = structuredClone(data);
    for (const [i, country] of Object.values(altered.country).entries()) {
      for (let t = 2016 - data.first; t < country.gdp.length; t++) {
        if (country.gdp[t]) country.gdp[t] = country.gdp[t]! * (i % 5 + 2);
      }
    }
    expect(predictors(altered, 2015)).toEqual(predictors(data, 2015));
    const { benchmark } = growthAudit(altered, 12);
    expect(benchmark.performance.frozen).toEqual(growthHistory.frozen);
    expect(benchmark.performance.decade.fitted.mean).toBeGreaterThan(100);
    expect(benchmark.country.USA!.decade!.projected).toEqual(growthRecord('USA')!.decade!.projected);
    expect(benchmark.estimates).not.toEqual(growthFit);
  });

  it('excludes missing outcomes from scoring without changing other forecasts', () => {
    const incomplete = structuredClone(data);
    incomplete.country.GUY!.gdp[2025 - data.first] = null;
    const scores = observations(incomplete, 2015, 10, 12);
    expect(scores).toEqual(observations(data, 2015, 10, 12).filter((x) => x.iso !== 'GUY'));
    expect(() => observations(data, 2020, 10, 12)).toThrow(/beyond/);
  });

  it('uses a disclosed fallback for missing series and bounds extraordinary recent booms', () => {
    expect(growthRecord('TWN')).toBeUndefined();
    expect(growthRecord('YEM')).toBeUndefined();
    expect(growthEstimate('TWN', 0.02)).toBe(ordinaryTrend(0.02, growthFit));
    expect(growthRecord('AFG')!.year).toBe(2024);
    expect(growthRecord('GUY')!.signal).toBeLessThan(growthRecord('GUY')!.recent);
    expect(growthEstimate('USA', 1)).toBe(growthRecord('USA')!.trend);
    expect(() => trendLimits([NaN])).toThrow(/Growth/);
  });

  it('reports the absolute gap relative to observed levels separately from log errors', () => {
    const score = accuracy([Math.log(0.8), Math.log(1.25)]);
    expect(score.medianGap).toBeCloseTo(0.225);
    expect(score.mean).toBeCloseTo(100 * Math.log(1.25));
    expect(score.bias).toBeCloseTo(0);
    expect(score.withinTen).toBe(0);
  });

  it('recovers a linear relationship with a gross outlier', () => {
    const data = Array.from({ length: 21 }, (_, i) => ({ x: i - 10, y: 1 + 3 * (i - 10) }));
    data[2]!.y -= 2000;
    const result = fitTrend(data);
    expect(result.intercept).toBeCloseTo(1, 8);
    expect(result.persistence).toBeCloseTo(3, 8);
    expect(() => fitTrend([])).toThrow(/observations/);
  });
});
