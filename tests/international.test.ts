import { describe, expect, it } from 'vitest';
import history from '../data/history/external.json';
import benchmark from '../data/benchmarks/external.json';
import { countryDepth, externalAudit, selectDepth, type ExternalHistory } from '../src/analysis/external';
import { foreignDepth } from '../src/data/external';
import { externalOffer, matchSaving, prospects, type Prospect } from '../src/model/international';
import { checkParams, makeParams } from '../src/model/params';
import { readScenario, scenarioKey, scenarioParams } from '../src/app/scenario';
import type { CountryYear } from '../src/model/types';

const h: ExternalHistory = history;
describe('external finance estimates', () => {
  it('reproduces the shipped fit without optimizing for the last decade', () => {
    const audit = externalAudit(h);
    expect(audit).toEqual(benchmark);
    const stale = { ...h, last: 2015, deficits: Object.fromEntries(
      Object.entries(h.deficits).map(([iso, xs]) => [iso, xs.slice(0, 2016 - h.first)]),
    ) };
    expect(selectDepth(stale)).toEqual(selectDepth(h));
    expect(audit.test.fitted.tests).toBe(600);
    expect(audit.test.fitted.loss).toBeLessThan(audit.test.pooled.loss);
    expect(audit.test.fitted.loss).toBeLessThan(audit.test.fixed.loss);
    expect(benchmark.test.fitted.coverage).toBeCloseTo(563 / 600);
  });
  it('ignores surpluses and missing values and never interprets a missing draw as a credit ban', () => {
    const result = countryDepth({
      first: 2010, last: 2014, deficits: { A: [-1, null, 0.02, 0.01, 0.4], B: [-1, -2, null, null, null] },
    }, 2014, { halfLife: null, prior: 2 });
    expect(result).toEqual({ pooled: 0.02, country: { A: 0.02 }, counts: { A: 2 } });
    expect(foreignDepth('XXX')).toEqual({ share: benchmark.fallback, years: 0 });
    expect(foreignDepth('JPN')).toEqual(foreignDepth('XXX'));
    expect(foreignDepth('MNG').share).toBeGreaterThan(foreignDepth('USA').share);
  });
});

const bid = (multiple: number, assets = 0, depth = 0.1): Prospect => ({
  assets, hurdle: 0.05, yield: 0.05 * multiple, depth,
});
describe('matching foreign saving to funded projects', () => {
  it('can send saving towards a higher return even with unmet projects everywhere', () => {
    const a = matchSaving([bid(2), bid(0.5)], [100, 100], [100, 100], [10, 10]);
    expect(a.scarcity).toBeGreaterThan(0.5);
    expect(a.scarcity).toBeLessThan(2);
    expect(a.investment[0]).toBeGreaterThan(10);
    expect(a.investment[1]).toBeGreaterThan(0);
    expect(a.investment[0]! + a.investment[1]!).toBeCloseTo(20, 10);
    expect(a.sought).toEqual([20, 5]);
  });
  it('keeps equally attractive investments at home in the absence of surplus cash', () => {
    const z = matchSaving([bid(1), bid(1)], [100, 100], [200, 200], [2, 20]);
    expect(z.investment[0]).toBeCloseTo(2);
    expect(z.investment[1]).toBeCloseTo(20);
    const closed = matchSaving([bid(100, 0, 0), bid(0, 0, 0)], [10, 10], [4, 4], [0, 80]);
    expect(closed.investment).toEqual([0, 4]);
    expect(matchSaving([bid(1)], [10], [5], [0]).investment).toEqual([0]);
  });
  it('can exceed the historical scale, liquidates each claim at most once and respects actual contracts', () => {
    expect(externalOffer(bid(3, 5), 100)).toBeCloseTo(35);
    expect(externalOffer(bid(0.5, 5), 100)).toBeCloseTo(7.5);
    expect(externalOffer(bid(0.5, 5), 100, 1)).toBe(0);
    const ample = matchSaving([bid(3, 5), bid(0)], [100, 100], [20, 1], [0, 100]);
    expect(ample.scarcity).toBe(0);
    expect(ample.investment).toEqual([20, 1]);
    expect(ample.sought).toEqual([20, 0]);
  });
  it('deducts existing claims, excludes foreign lending returns and increases the common hurdle in booms', () => {
    const prev = (earnings: number, foreignIncome: number, fundingIn: number) => ({
      business: { earnings, operating: 80, pending: 20 }, foreignIncome, crossBorder: { fundingIn },
    }) as CountryYear;
    const bids = prospects([prev(15, -3, 0), prev(8, 5, 5)], [-5, 5], [0.04, 0.09], 0.04, [0.05, 0.1]);
    expect(bids[0]!.assets).toBe(0);
    expect(bids[1]!.assets).toBe(5);
    expect(bids[0]!.yield).toBeCloseTo(0.12);
    expect(bids[1]!.yield).toBeCloseTo(0.08);
    expect(bids[0]!.hurdle).toBeCloseTo(0.1);
    expect(bids[1]!.hurdle).toBeCloseTo(0.15);
  });
  it('represents open and closed capital markets in shareable scenarios', () => {
    expect(() => checkParams({ ...makeParams('base'), externalScale: -1 })).toThrow(/cross-border/);
    const s = readScenario(new URLSearchParams('flows=0'));
    expect(scenarioParams(s).externalScale).toBe(0);
    expect(scenarioKey(s)).toBe('p=base&flows=0');
  });
});
