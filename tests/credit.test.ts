import { describe, it, expect } from 'vitest';
import history from '../data/history/us-equities.json';
import calibration from '../data/benchmarks/credit.json';
import reports from '../data/benchmarks/market-tests.json';
import { creditAudit, marketAudit, replayEquity } from '../src/analysis/market';
import { checkCredit } from '../src/data/credit';
import { borrowingPath, ratePlan } from '../src/model/borrowing';
import { reprice } from '../src/model/equities';
import { financingLimit } from '../src/model/budget';
import { simulate, makeParams } from '../src/model';
import { readScenario, scenarioKey, standard } from '../src/app/scenario';
import { settingsTarget, topics, changedSettings } from '../src/app/settings';
import { publication } from '../src/app/snapshots';
import { country, toyWorld } from './fixture';

const base = makeParams();
const data = history.rows;

describe('historical equity check', () => {
  it('only credits annual revaluations and distributed income to the existing owner', () => {
    const [opening, close] = data.slice(-2);
    const r = replayEquity([opening!, close!], base.equity);
    const scale = opening!.cpi / close!.cpi;
    expect(r.prices).toBeCloseTo((1 + close!.revaluation / opening!.capitalization) * scale, 10);
    expect(r.observed - r.prices).toBeCloseTo(close!.paid / opening!.capitalization * scale, 10);
    expect(replayEquity([opening!, { ...close!, netIssues: 1e12, capitalization: 1e12 }], base.equity)).toEqual(r);
    expect(() => replayEquity([data[0]!, data[2]!], base.equity)).toThrow('Missing historical');
  });

  it('keeps the later share-price movements out of pricing and the pre-2000 fit', () => {
    const comparison = creditAudit(data, base.equity);
    const changed = data.map((r) => r.year <= 1999 ? r : { ...r, revaluation: r.revaluation + r.capitalization * 0.03 });
    const newTest = creditAudit(changed, base.equity);
    expect(newTest.frozen).toEqual(comparison.frozen);
    expect(newTest.tests[0]!.repriced).not.toEqual(comparison.tests[0]!.repriced);
    for (const [i, test] of newTest.tests.entries()) {
      expect(test.windows.map((w) => w.withRates)).toEqual(comparison.tests[i]!.windows.map((w) => w.withRates));
      expect(Math.min(...test.windows.map((w) => w.from))).toBe(1999);
    }
  });

  it('reproduces the scores and the calibration, including the losses the model misses', () => {
    checkCredit();
    const neutral = marketAudit(data, base.equity);
    const { tests, calibration: calculated } = creditAudit(data, base.equity);
    expect(calculated).toEqual(calibration);
    for (const [i, { all, early, late }] of neutral.entries()) {
      expect(reports.full[i]).toMatchObject({ all, early, late });
      expect(early.projected.count + late.projected.count).toBeLessThanOrEqual(all.projected.count);
      expect(reports.recent[i]).toMatchObject({ neutral: tests[i]!.neutral, repriced: tests[i]!.repriced });
    }
    const annual = tests[0]!;
    expect(annual.windows).toHaveLength(26);
    expect(annual.repriced).toMatchObject({ falling: 6, matchedFalls: 3, predictedFalls: 4 });
    expect(annual.repriced.projected.mean).toBeLessThan(annual.neutral.projected.mean);
    expect(neutral[2]!.all.projected.mean).toBeLessThan(neutral[2]!.all.steady.mean);
    expect(neutral[2]!.late.projected.mean).toBeGreaterThan(neutral[2]!.late.steady.mean);
  });
});

describe('historical borrowing costs', () => {
  it('replays four annual levels, then lets the two changes decay separately', () => {
    const years = Array.from({ length: 10 }, (_, i) => 2029 + i);
    const path = borrowingPath(ratePlan(2007, 2031), years, 7);
    expect(path.map((r) => r.phase)).toEqual(['normal', 'normal', ...Array(4).fill('replay'), ...Array(4).fill('recovery')]);
    expect(path[3]).toMatchObject({ phase: 'replay', sourceYear: 2008 });
    expect(path[3]!.treasury).toBeCloseTo(-0.0214, 6);
    expect(path[3]!.spread).toBeCloseTo(0.0607, 4);
    for (const k of ['treasury', 'spread'] as const) {
      expect(path[6]![k]).toBeCloseTo(path[5]![k] * calibration.persistence[k], 12);
    }
    const adjusted = reprice(base.equity, path[3]!.valuation);
    expect(1 / adjusted.pe + adjusted.discountShift).toBeCloseTo(Math.exp(path[3]!.valuation) / base.equity.pe, 10);
  });

  it('rolls public debt over gradually at the Treasury rate, independently of corporate spreads', () => {
    const c = country('AAA', { publicDebtShare: 0.5, interestShare: 0.025 });
    const path = borrowingPath(ratePlan(1979, 2031), [2031, 2032], 1);
    expect(path[0]!.coupon).toBe(0);
    expect(path[1]!.coupon).toBeCloseTo(path[0]!.treasury / 2);
    const cost = (shift: number) => financingLimit(c, 200, 400, 6, base, shift);
    expect(cost(path[1]!.coupon).interest - cost(0).interest).toBeCloseTo(200 * path[1]!.coupon);
    expect(cost(path[1]!.coupon).limit).toBe(cost(0).limit);
  });

  it('affects prices and financed investment only once the shock arrives', () => {
    const run = (episode: number) => simulate(toyWorld(), makeParams('base', {}, { rates: ratePlan(episode, 2031), endYear: 2036 }));
    const normal = run(0), stress = run(2007);
    expect(stress.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(normal.world.slice(0, 5)).toEqual(stress.world.slice(0, 5));
    expect(stress.world[6]!.stock.price).toBeLessThan(normal.world[6]!.stock.price);
    expect(stress.countries.AAA![6]!.investment).not.toBe(normal.countries.AAA![6]!.investment);
  });

  it('round-trips stress and timing, excludes replays from saved projections and rejects invalid settings', () => {
    const scenario = readScenario(new URLSearchParams('rates=2022&shock=2055&p=fast'));
    expect(scenario.rates).toEqual({ mode: 'historical', episode: 2022, start: 2055 });
    expect(readScenario(new URLSearchParams(scenarioKey(scenario)))).toEqual(scenario);
    expect(publication(scenario)).toBeUndefined();
    expect(readScenario(new URLSearchParams('rates=2022&shock=2026'))).toEqual(standard('base'));
    expect(ratePlan(1908, 2050)).toEqual({ mode: 'neutral' });
    expect(() => makeParams('base', {}, { rates: ratePlan(2000, 2031), requiredReturn: 0.001 })).toThrow(/borrowing/);
  });

  it('groups all changes and moves focus across settings with the keyboard', () => {
    const example = readScenario(new URLSearchParams('t=fusion&tax=35&rates=2000&choice=3&entrants=20'));
    expect(topics.map((k) => changedSettings(example, k))).toEqual([1, 1, 1, 0, 0, 2]);
    for (const k of topics) {
      expect(settingsTarget(settingsTarget(k, 'ArrowLeft'), 'ArrowRight')).toBe(k);
      expect(settingsTarget(settingsTarget(k, 'ArrowDown'), 'ArrowUp')).toBe(k);
      expect(settingsTarget(k, 'Escape')).toBe(k);
      expect(settingsTarget(k, 'Home')).toBe('events');
      expect(settingsTarget(k, 'End')).toBe('finance');
    }
  });
});
