/**
 * UBI rollout as an explicit state machine, one per country.
 *
 *   none ──(displacement ≥ trigger)──▶ phase_in(1) ─▶ … ─▶ phase_in(n-1) ─▶ active
 *
 * There are no backward transitions: once a programme exists it is not
 * repealed, even if measured displacement dips.
 */

export type UbiProgram =
  | { state: 'none' }
  | { state: 'phase_in'; startedYear: number; yearsPaid: number }
  | { state: 'active'; startedYear: number };

export interface UbiRule {
  triggerDisplacement: number;
  phaseInYears: number;
}

export const NO_PROGRAM: UbiProgram = { state: 'none' };

/** State for `year`, given last year's state and this year's displacement. */
export function stepUbiProgram(prev: UbiProgram, year: number, displacement: number, rule: UbiRule): UbiProgram {
  switch (prev.state) {
    case 'none': {
      if (displacement < rule.triggerDisplacement) return prev;
      return rule.phaseInYears <= 1
        ? { state: 'active', startedYear: year }
        : { state: 'phase_in', startedYear: year, yearsPaid: 1 };
    }
    case 'phase_in': {
      const yearsPaid = prev.yearsPaid + 1;
      return yearsPaid >= rule.phaseInYears
        ? { state: 'active', startedYear: prev.startedYear }
        : { state: 'phase_in', startedYear: prev.startedYear, yearsPaid };
    }
    case 'active':
      return prev;
  }
}

/** Fraction of the full UBI paid out in the given state. */
export function ubiPayoutFraction(program: UbiProgram, rule: UbiRule): number {
  switch (program.state) {
    case 'none':
      return 0;
    case 'phase_in':
      return program.yearsPaid / rule.phaseInYears;
    case 'active':
      return 1;
  }
}
