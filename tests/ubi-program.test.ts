import { describe, expect, it } from 'vitest';
import { NO_PROGRAM, stepUbiProgram, ubiPayoutFraction, type UbiProgram } from '../src/model/ubi-program';

const rule = { triggerDisplacement: 0.2, phaseInYears: 3 };

describe('UBI programme state machine', () => {
  it('stays off below the trigger', () => {
    expect(stepUbiProgram(NO_PROGRAM, 2030, 0.19, rule)).toEqual({ state: 'none' });
    expect(ubiPayoutFraction(NO_PROGRAM, rule)).toBe(0);
  });

  it('phases in over the configured years, then stays active', () => {
    let p: UbiProgram = NO_PROGRAM;
    const fractions: number[] = [];
    for (let year = 2030; year < 2036; year++) {
      p = stepUbiProgram(p, year, 0.5, rule);
      fractions.push(ubiPayoutFraction(p, rule));
    }
    expect(fractions[0]).toBeCloseTo(1 / 3);
    expect(fractions[1]).toBeCloseTo(2 / 3);
    expect(fractions.slice(2)).toEqual([1, 1, 1, 1]);
    expect(p).toEqual({ state: 'active', startedYear: 2030 });
  });

  it('never goes backwards when displacement dips', () => {
    let p = stepUbiProgram(NO_PROGRAM, 2030, 0.3, rule);
    p = stepUbiProgram(p, 2031, 0, rule);
    expect(p.state).toBe('phase_in');
    p = stepUbiProgram(p, 2032, 0, rule);
    expect(p.state).toBe('active');
    expect(stepUbiProgram(p, 2033, 0, rule)).toBe(p);
  });

  it('activates immediately with a one-year phase-in', () => {
    expect(stepUbiProgram(NO_PROGRAM, 2031, 0.2, { triggerDisplacement: 0.2, phaseInYears: 1 })).toEqual({ state: 'active', startedYear: 2031 });
  });
});
