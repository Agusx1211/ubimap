import { FIRST_YEAR, LAST_YEAR } from './horizon';
import { monthAt, type Swings } from './swings';

/** Real cost of a household's entire monthly basket, in 2026 US
 * purchasing power. A stop year is the first full year without wages. */
export interface Spending {
  monthly: number;
  stop?: number;
}
export const defaultSpending: Readonly<Spending> = { monthly: 3_000 };
export const maxSpending = 1_000_000_000;

export function parseSpending(monthly: string | null, stop: string | null): Spending {
  const cleaned = monthly?.replace(/[$,\s]/g, '') ?? '';
  const n = Number(cleaned), year = Number(stop);
  const target = /^\d+$/.test(cleaned) && n > 0 && n <= maxSpending ? n : defaultSpending.monthly;
  return Number.isInteger(year) && year > FIRST_YEAR && year <= LAST_YEAR ?
    { monthly: target, stop: year } : { monthly: target };
}

export interface SpendingYear {
  year: number;
  /** Annual net salaries, annual UBI and purchasing power of one
   * constant US dollar in the country of residence. */
  salary: number;
  ubi: number;
  power: number;
  /** One-year capital and reinvested distributions, including expenses. */
  growth: number;
}

export type Coverage =
  | { phase: 'opening' }
  | { phase: 'covered'; source: 'income' | 'fund' }
  | { phase: 'short'; since: number; months: number };

export function coverage(previous: Coverage, month: number, sale: number, missing: number): Coverage {
  if (missing > 0) {
    return previous.phase === 'short' ? { ...previous, months: previous.months + 1 }
      : { phase: 'short', since: month, months: 1 };
  }
  return { phase: 'covered', source: sale > 0 ? 'fund' : 'income' };
}

export interface SpendingMonth {
  date: number;
  state: Coverage;
  /** Rates and gaps in household purchasing power, transactions and
   * balances in the fund's 2026 US dollars. */
  salary: number; ubi: number; power: number; missing: number;
  opening: number; growth: number; sale: number; deposit: number; balance: number;
}

/** Find the weakest consecutive year in the observed series. Preserve
 * all twelve monthly deviations in order. Apply these exact deviations
 * once in either timing case so timing alone drives the comparison. */
export function weakYear(sample: Swings) {
  const history = sample.deviations;
  if (history.length < 12 || !history.every(Number.isFinite)) throw new RangeError('Need a full year of returns');
  let low = Infinity, at = 0;
  for (let i = 0; i + 12 <= history.length; i++) {
    let move = 0;
    for (let j = 0; j < 12; j++) move += history[i + j]!;
    if (move < low) { low = move; at = i; }
  }
  return {
    from: monthAt(sample.from, at), to: monthAt(sample.from, at + 12),
    factors: history.slice(at, at + 12).map(x => Math.exp(x)), relative: Math.exp(low),
  };
}
export type WeakYear = ReturnType<typeof weakYear>;

export interface SpendingAccount extends Spending {
  bought: number;
  capital: number;
  annual: number;
}

/** Salary and UBI arrive evenly. Spend from those flows first, then
 * sell only enough of the all-world fund to close the gap. A contribution
 * can only come from actual surplus at year-end. No credit, personal
 * investment taxes, carry of unmet bills or interest on cash are assumed. */
export function followSpending(
  account: SpendingAccount, years: SpendingYear[], stress?: { year: number; episode: WeakYear },
  record?: (row: SpendingMonth) => void,
) {
  const { bought, monthly, stop, capital, annual } = account;
  if (!(monthly > 0 && capital >= 0 && annual >= 0 && Number.isFinite(monthly + capital + annual) &&
      Number.isInteger(bought) && bought >= FIRST_YEAR && bought <= LAST_YEAR &&
      (stop === undefined || (Number.isInteger(stop) && stop > FIRST_YEAR && stop <= LAST_YEAR)))) {
    throw new RangeError('Invalid spending plan');
  }
  let balance = capital, deposits = 0, sales = 0, shortfall = 0, unpaid = 0, longest = 0, totalSales = 0;
  let firstGap: number | undefined, firstSale: number | undefined, restored: number | undefined;
  let state: Coverage = { phase: 'opening' };
  for (const [t, year] of years.entries()) {
    const { power, ubi, growth } = year;
    if (year.year !== bought + t + 1 || year.year > LAST_YEAR ||
        !(power > 0 && growth > 0 && year.salary >= 0 && ubi >= 0 && Number.isFinite(power + growth + year.salary + ubi))) {
      throw new RangeError('Missing year, pay, price or return in the spending plan');
    }
    const salary = stop !== undefined && year.year >= stop ? 0 : year.salary / 12;
    const transfer = ubi / 12;
    const need = monthly - salary - transfer;
    const factor = growth ** (1 / 12);
    const take = Math.max(0, need / power);
    const save = Math.min(annual, Math.max(0, -need * 12 / power));
    const history = stress?.year === year.year ? stress.episode.factors : undefined;
    for (let m = 1; m <= 12; m++) {
      const date = year.year * 100 + m;
      const opening = balance;
      const change = factor * (history ? history[m - 1]! : 1);
      const available = balance * change;
      const sale = Math.min(available, take);
      const deposit = m === 12 ? save : 0;
      balance = available - sale + deposit;
      // Floating-point dust from compounding twelve roots is not an
      // unpaid bill. The tolerance is well below one cent.
      const missing = (take - sale) * power;
      const gap = missing < 1e-6 ? 0 : missing;
      const next = coverage(state, date, sale, gap);
      if (sale > 0) firstSale ??= date;
      if (next.phase === 'short') {
        firstGap ??= date;
        unpaid++;
        longest = Math.max(longest, next.months);
        shortfall += gap;
      } else if (state.phase === 'short') restored ??= date;
      state = next;
      sales += sale;
      totalSales += sale * power;
      deposits += deposit;
      record?.({ date, state, salary, ubi: transfer, power, missing: gap, opening, growth: change, sale, deposit, balance });
    }
  }
  const months = years.length * 12;
  return { balance, deposits, sales, totalSales, shortfall, months, unpaid, longest, firstGap, firstSale, restored, state,
    share: months ? 1 - shortfall / (months * monthly) : undefined };
}

export type SpendingResult = ReturnType<typeof followSpending>;
export function compareSpending(account: SpendingAccount, years: SpendingYear[], episode: WeakYear) {
  if (!years.length) return { phase: 'waiting' as const, bought: account.bought };
  const last = years.at(-1)!.year;
  const first = Math.max(account.bought + 1, account.stop ?? account.bought + 1);
  const baseline = followSpending(account, years);
  if (first > last) return { phase: 'before-stop' as const, baseline, first, last };
  const early = followSpending(account, years, { year: first, episode });
  const late = last === first ? early : followSpending(account, years, { year: last, episode });
  return { phase: 'ready' as const, first, last, baseline, early, late };
}
