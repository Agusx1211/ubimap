import { describe, expect, it } from 'vitest';
import { checkSwings, swings } from '../src/data/swings';
import { defaultReplay, monthAt, parseReplay, spans, stressPlan } from '../src/model/swings';
import { holdings } from '../src/model/investment';
import { locationFor, readLocation } from '../src/app/navigation';

const series = {
  etf: Array.from({ length: 75 }, (_, i) => 100 * 1.03 ** i),
  dividend: Array.from({ length: 75 }, (_, i) => 3 * 1.03 ** (i - 1)),
};
const annual = { buy: 2028, annual: 4000, feeBps: 25 };
const plan = holdings(series, { investment: 17_500, schedule: annual });
const flat = { from: 198912, deviations: Array(120).fill(0) as number[] };

describe('Historical global equity stress', () => {
  it('recovers the observed real peak and trough from centered returns', () => {
    checkSwings();
    expect(swings.deviations).toHaveLength(213);
    expect(swings.worstDrop).toMatchObject({ from: 200805, to: 200902 });
    expect(swings.worstDrop.loss).toBeCloseTo(0.4986652);
    expect(monthAt(200811, 2)).toBe(200901);
    expect(monthAt(200811, 0)).toBe(200811);
  });
  it('starts on the first balance that actually faces a monthly return', () => {
    expect(stressPlan(plan, 1, swings).phase).toBe('unfunded');
    expect(stressPlan(plan, 2, swings).phase).toBe('unfunded');
    const later = holdings(series, { investment: 0, schedule: annual });
    expect(stressPlan(later, 3, swings).phase).toBe('unfunded');
    const r = stressPlan(later, 6, swings);
    expect(r.phase).toBe('ready');
    if (r.phase === 'ready') {
      expect(r.count).toBe(213 - 3 * 12 + 1);
      expect(r.opening.year).toBe(2029);
      expect(r.points[0]?.balance).toBeCloseTo(4_000, 8);
      expect(r.points.at(-1)?.month).toBe(203212);
    }
    const empty = holdings(series, { investment: 0 });
    expect(stressPlan(empty, 74, swings).phase).toBe('unfunded');
  });
  it('with no swings, matches the original path including dividends, annual fees and deposits at every close', () => {
    for (const span of spans) for (const t of [3, 5, 10, 55, 74]) {
      const r = stressPlan(plan, t, flat, { span, episode: 'low' });
      if (r.phase !== 'ready') throw new Error('Expected funded position');
      expect(r.result.loss).toBe(0);
      expect(r.result.balance / plan[t]!.reinvested).toBeCloseTo(1, 12);
      for (const x of r.points.filter((_, j) => j % 12 === 0)) {
        const pos = plan[Math.floor(x.month / 100) - 2026]!;
        expect(x.reference).toBe(pos.reinvested);
        expect(x.balance / pos.reinvested).toBeCloseTo(1, 12);
        expect(x.deposit).toBe(pos.deposit);
      }
    }
  });
  it('measures a unit loss independently of the cash the user deposits to cover it', () => {
    const p = holdings({ etf: [100, 100, 100], dividend: [0, 0, 0] },
      { investment: 100, schedule: { buy: 2026, annual: 500, feeBps: 0 } });
    const sample = { from: 198912, deviations: Array(24).fill(0) };
    sample.deviations[11] = Math.log(0.5);
    sample.deviations[12] = Math.log(2);
    const r = stressPlan(p, 2, sample);
    if (r.phase !== 'ready') throw new Error('Expected funded position');
    expect(r.count).toBe(1);
    expect(r.points[12]?.balance).toBe(550);
    expect(r.points[12]?.drawdown).toBe(0.5);
    expect(r.result).toMatchObject({ loss: 0.5, peak: 0, trough: 12, balance: 1600 });
    expect(r.belowDeposits).toBe(0);
  });
  it('keeps time order within each overlapping window and ranks outcomes independently', () => {
    const before = JSON.stringify(plan);
    const r = stressPlan(plan, 12, swings, { span: 5, episode: 202012 });
    if (r.phase !== 'ready') throw new Error('Expected funded position');
    expect(r.result.from).toBe(202012);
    expect(r.result.to).toBe(202512);
    expect(r.count).toBe(154);
    expect(r.low.balance).toBeLessThan(r.middle.balance);
    expect(r.middle.balance).toBeLessThan(r.high.balance);
    expect(r.drawdown.loss).toBe(Math.max(...r.windows.map(w => w.loss)));
    expect(r.windows[0]?.from).toBe(200803);
    for (const { offset, balance } of r.windows) {
      let cash = r.opening.reinvested;
      for (let j = 0; j < 5; j++) {
        const k = offset + 12 * j;
        cash *= 1.06 * 0.9975 * Math.exp(swings.deviations.slice(k, k + 12).reduce((a, b) => a + b));
        cash += 4000;
      }
      expect(balance / cash).toBeCloseTo(1, 12);
    }
    expect(JSON.stringify(plan)).toBe(before);
  });
  it('rejects bad input and falls back when a chosen window no longer fits', () => {
    const c = new Set<string>();
    const s = readLocation('#m=return&detail=swings&y=2036&span=10&swing=201003', c);
    expect(s.replay).toEqual({ span: 10, episode: 201003 });
    expect(readLocation(locationFor(s), c)).toEqual(s);
    expect(parseReplay('8', '202213', swings)).toEqual(defaultReplay);
    expect(parseReplay('', '196111', swings)).toEqual(defaultReplay);
    const r = stressPlan(plan, 15, swings, { span: 5, episode: 202412 });
    if (r.phase !== 'ready') throw new Error('Expected funded position');
    expect(r.episode).toBe('drawdown');
    expect(() => stressPlan(plan, 15, { from: 202501, deviations: [0] })).toThrow();
    expect(() => stressPlan(plan, 12, { ...flat, deviations: [NaN, ...flat.deviations] })).toThrow();
  });
});

