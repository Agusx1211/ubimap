import { bondRates as rates, persistence, sensitivity } from '../data/credit';
import { FIRST_YEAR, LAST_YEAR } from './horizon';

export const episodes = {
  1979: '1979–82 · inflation',
  2000: '2000–03 · tech bust',
  2007: '2007–10 · credit crisis',
  2022: '2022–25 · rate hikes',
} as const;
type Episode = keyof typeof episodes;
export type RatePlan = { mode: 'neutral' } | { mode: 'historical'; episode: Episode; start: number };

export type BorrowingYear = (
  | { phase: 'normal' }
  | { phase: 'replay'; sourceYear: number }
  | { phase: 'recovery'; yearsAfter: number }
) & {
  /** Changes in decimal rates relative to the December preceding the replay. */
  treasury: number;
  spread: number;
  /** Change to the rate on the outstanding, partially refinanced debt. */
  coupon: number;
  /** Log change to each market's valuation rate. */
  valuation: number;
};

export function ratePlan(episode: number, start: number): RatePlan {
  return Object.hasOwn(episodes, episode) && Number.isInteger(start) && start > FIRST_YEAR && start <= LAST_YEAR ?
    { mode: 'historical', episode: episode as Episode, start } : { mode: 'neutral' };
}

const normal: BorrowingYear = { phase: 'normal', treasury: 0, spread: 0, coupon: 0, valuation: 0 };

/** A replay starts at the December *before* a selected four-year episode.
 * Transfer changes in Treasury yields and corporate spreads, never the
 * historical stock return. After four observations, the two differences
 * decay separately using their fitted annual autoregressive coefficients. */
export function borrowingPath(plan: RatePlan, years: number[], refinancingHalfLife: number): BorrowingYear[] {
  const renewal = 1 - 0.5 ** (1 / refinancingHalfLife);
  let coupon = 0;
  return years.map((year): BorrowingYear => {
    if (plan.mode === 'neutral' || year < plan.start) return normal;
    const t = year - plan.start, origin = rates.get(plan.episode - 1)!;
    const last = rates.get(plan.episode + Math.min(t, 3))!;
    const after = Math.max(0, t - 3);
    const shift = (key: 'treasury' | 'spread') =>
      (last[key] - origin[key]) * persistence[key] ** after;
    const treasury = shift('treasury'), spread = shift('spread');
    const pricing = { treasury: treasury / 100, spread: spread / 100, coupon,
      valuation: sensitivity.treasury * treasury + sensitivity.spread * spread };
    // This year's interest was contracted at an earlier close. Only the
    // portion rolled over this year changes the next year's coupon.
    coupon += renewal * (pricing.treasury - coupon);
    return after ? { phase: 'recovery', yearsAfter: after, ...pricing } :
      { phase: 'replay', sourceYear: last.year, ...pricing };
  });
}

