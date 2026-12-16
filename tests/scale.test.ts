import { describe, expect, it } from 'vitest';
import { locationFor, readLocation } from '../src/app/navigation';
import { colorFor, METRICS, position, scaleTicks } from '../src/app/scale';

describe('map color scale', () => {
  const values = Array.from({ length: 101 }, (_, i) => (1 + i) * 1_000);

  it('compares cooling and warming on a linear scale with finite colors at zero', () => {
    const ticks = scaleTicks('warming', 'year', [-2, -1, 0, 0.5, 2]);
    expect(ticks).toEqual([-2, -1, 0, 0.5, 2]);
    expect(position('warming', -0.5, ticks)).toBeCloseTo(0.375);
    expect(position('warming', 0, ticks)).toBe(0.5);
    expect(colorFor('warming', 0, ticks)).not.toContain('NaN');
  });
  it('distinguishes large late-century payments while excluding zeros and clipping extreme exporters', () => {
    const ticks = scaleTicks('ppp', 'year', [...values, 0, 0, 0, 1e9]);
    expect(ticks).toEqual([6_000, 26_000, 52_000, 77_000, 97_000]);
    expect(colorFor('ppp', 10_000, ticks)).not.toEqual(colorFor('ppp', 50_000, ticks));
    expect(scaleTicks('ppp', 'fixed', values)).toEqual(METRICS.ppp.ticks);
    expect(position('ppp', 1, ticks)).toBe(0);
    expect(position('ppp', 52_000, ticks)).toBe(0.5);
    expect(position('ppp', 1e9, ticks)).toBe(1);
  });

  it('makes a flat opening fund neutral with or without reinvestment and preserves that anchor every year', () => {
    for (const mode of ['fixed', 'year'] as const) {
      for (const metric of ['return', 'etf', 'prices'] as const) {
        const neutral = metric === 'etf' ? 100 : 1;
        for (const data of [values, Array(100).fill(neutral), [0.2, 0.3, 0.4, 0.7, 0.75, 1.25, 1.5, 2]]) {
          const ticks = scaleTicks(metric, mode, data);
          expect(position(metric, neutral, ticks)).toBe(0.5);
          expect(position(metric, neutral * 0.9, ticks)).toBeLessThan(0.5);
          expect(position(metric, neutral * 1.1, ticks)).toBeGreaterThan(0.5);
        }
      }
    }
  });

  it('preserves bounded percentages, handles zeros and ties, and never divides by zero', () => {
    for (const metric of ['utilization', 'jobs', 'clean', 'automation'] as const) {
      expect(scaleTicks(metric, 'year', [0.01, 0.1, 0.2, 0.22, 0.3])).toEqual(METRICS[metric].ticks);
    }
    for (const list of [[], Array(50).fill(0), Array(50).fill(5), [1, 1, 1, 1, 1, 1, 1, 1e6]]) {
      const ticks = scaleTicks('ppp', 'year', list);
      expect(ticks.every((v, i) => !i || v > ticks[i - 1]!)).toBe(true);
      expect(Number.isFinite(position('ppp', 1, ticks))).toBe(true);
    }
  });

  it('restores fixed colors in a link', () => {
    const state = readLocation('#m=etf&y=2081&scale=fixed', new Set());
    expect(state.scale).toBe('fixed');
    expect(readLocation(locationFor(state), new Set())).toEqual(state);
    expect(readLocation('#scale=unexpected', new Set()).scale).toBe('year');
  });
});
