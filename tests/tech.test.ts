import { describe, expect, it } from 'vitest';
import { allocateWithCaps, bisectLog, combineTasks, combineWork, firmSolarCost, solarGwPerTwh, solarLandPerTwh, taskThreshold, wrightCost } from '../src/model';

describe('tasks shared between machines and people', () => {
  it('has three regimes with the right boundaries', () => {
    expect(combineTasks(0, 100, 0.5).regime).toBe('humans_only');
    expect(combineTasks(50, 100, 0).regime).toBe('humans_only');
    const threshold = taskThreshold(100, 0.5);
    expect(threshold).toBeCloseTo(100);
    expect(combineTasks(threshold * 0.99, 100, 0.5).regime).toBe('machines_scarce');
    expect(combineTasks(threshold * 1.01, 100, 0.5).regime).toBe('machines_abundant');
  });

  it('with no machines people do all the work and earn all the pay', () => {
    const mix = combineTasks(0, 100, 0.6);
    expect(mix.effective).toBe(100);
    expect(mix.machineShare).toBe(0);
  });

  it('while machines are scarce one machine is worth exactly one worker', () => {
    const mix = combineTasks(30, 100, 0.5);
    expect(mix.effective).toBe(130);
    expect(mix.marginal).toBe(1);
    expect(mix.machineShare).toBeCloseTo(30 / 130);
  });

  it('is continuous in work done, pay share and marginal value at the switch to abundance', () => {
    for (const automatable of [0.2, 0.5, 0.9]) {
      const threshold = taskThreshold(100, automatable);
      const below = combineTasks(threshold * (1 - 1e-9), 100, automatable);
      const above = combineTasks(threshold * (1 + 1e-9), 100, automatable);
      expect(above.effective).toBeCloseTo(below.effective, 4);
      expect(above.machineShare).toBeCloseTo(below.machineShare, 6);
      expect(above.marginal).toBeCloseTo(below.marginal, 6);
    }
  });

  it('once machines are abundant more of them help less and less, and people keep the tasks machines cannot do', () => {
    const few = combineTasks(1e3, 100, 0.8);
    const many = combineTasks(1e6, 100, 0.8);
    expect(many.effective).toBeGreaterThan(few.effective);
    expect(many.marginal).toBeLessThan(few.marginal);
    expect(many.machineShare).toBeCloseTo(0.8);
  });

  it('refuses impossible inputs', () => {
    expect(() => combineTasks(1, 0, 0.5)).toThrow();
    expect(() => combineTasks(1, 10, 1)).toThrow();
  });
});

describe('thinking and physical work together', () => {
  it('is normalised: today’s mix gives 1 and today’s pay split', () => {
    const mix = combineWork(1, 1, 0.4, 0.5);
    expect(mix.total).toBeCloseTo(1);
    expect(mix.thinkingShare).toBeCloseTo(0.4);
  });

  it('unlimited thinking cannot replace physical work when they are complements', () => {
    const mix = combineWork(1e9, 1, 0.4, 0.5);
    expect(mix.total).toBeLessThan(1 / 0.6 + 1e-6);
    expect(mix.total).toBeGreaterThan(1.6);
    expect(mix.thinkingShare).toBeLessThan(1e-6);
  });

  it('matches the Cobb-Douglas limit when the substitution elasticity is 1', () => {
    expect(combineWork(4, 1, 0.5, 1).total).toBeCloseTo(2);
    expect(combineWork(4, 1, 0.5, 1 + 1e-7).total).toBeCloseTo(2, 4);
  });
});

describe('costs and physical conversions', () => {
  it('Wright’s law: cost falls by a fixed share per doubling and stops at the floor', () => {
    expect(wrightCost(100, 10, 10, 0.3, 1)).toBeCloseTo(100);
    expect(wrightCost(100, 10, 20, 0.3, 1) / 100).toBeCloseTo(Math.pow(2, -0.3));
    expect(wrightCost(100, 10, 1e12, 0.3, 7)).toBe(7);
  });

  it('firm solar costs more where the sun is weaker and winters are darker', () => {
    const desert = firmSolarCost(0.5, 0.26, 1.1, 100, 14);
    const north = firmSolarCost(0.5, 0.11, 2.5, 100, 14);
    expect(north).toBeGreaterThan(2 * desert);
    // panels: $/W ÷ kWh a watt yields a year; batteries: 14 h of average load
    expect(desert).toBeCloseTo((0.5 * 1.1) / (0.26 * 8.76) + (100 * 14) / 8760, 9);
  });

  it('land and panels per TWh are consistent with each other', () => {
    const gw = solarGwPerTwh(0.2, 1.5);
    expect(gw * 0.2 * 8.76).toBeCloseTo(1.5); // 1 TWh firm needs 1.5 TWh generated
    expect(solarLandPerTwh(0.2, 1.5, 50)).toBeCloseTo((gw * 1000) / 50);
  });

  it('bisection finds the crossing of a falling function and respects its bounds', () => {
    expect(bisectLog((x) => 10 - x, 1, 100)).toBeCloseTo(10, 6);
    expect(bisectLog((x) => -x, 1, 100)).toBe(1);
    expect(bisectLog((x) => 1e6 - x, 1, 100)).toBe(100);
  });

  it('allocation splits by weight and never exceeds room', () => {
    expect(allocateWithCaps(90, [1, 2], [100, 100])).toEqual([30, 60]);
    const capped = allocateWithCaps(90, [1, 2], [100, 20]);
    expect(capped[1]).toBe(20);
    expect(capped[0]).toBeCloseTo(70);
    expect(allocateWithCaps(100, [1, 1, 0], [10, 20, 500])).toEqual([10, 20, 0]);
  });
});
