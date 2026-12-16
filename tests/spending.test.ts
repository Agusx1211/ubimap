import { describe, expect, it } from 'vitest';
import { compareSpending, coverage, followSpending, parseSpending, weakYear,
  type SpendingAccount, type SpendingMonth, type SpendingYear } from '../src/model/spending';
import { lumpSum } from '../src/model/investment';
import { summarize } from '../src/app/scenario';
import { positions } from '../src/app/funds';
import { spendingCsv, spendingInputs } from '../src/app/spending-report';
import { makeParams, simulate } from '../src/model';
import { toyWorld } from './fixture';

const account: SpendingAccount = { bought: 2026, capital: 12_000, monthly: 1_000, annual: 12_000 };
const point = (year: number, x: Partial<SpendingYear> = {}): SpendingYear => ({ year, salary: 0, ubi: 0, power: 1, growth: 1, ...x });
const fall = weakYear({ from: 200812, deviations: [Math.log(0.5), ...Array(11).fill(0)] });
const plan = { household: { office: 1, physical: 1, others: 1, dividends: true, level: 'median' as const },
  investment: 100_000, schedule: { ...lumpSum, annual: 500, feeBps: 25 }, spending: { monthly: 10 } };

describe('paying household expenses from income and the world fund', () => {
  it('changes coverage from income to selling, to a gap and back, tracking separate interruptions', () => {
    const start = coverage({ phase: 'opening' }, 202701, 0, 0);
    expect(start).toEqual({ phase: 'covered', source: 'income' });
    const paid = coverage(start, 202702, 300, 0);
    expect(paid).toEqual({ phase: 'covered', source: 'fund' });
    const first = coverage(paid, 202703, 50, 250);
    const second = coverage(first, 202704, 0, 300);
    expect(second).toEqual({ phase: 'short', since: 202703, months: 2 });
    const recovered = coverage(second, 202705, 0, 0);
    expect(coverage(recovered, 202706, 0, 100)).toEqual({ phase: 'short', since: 202706, months: 1 });
  });
  it('uses net pay first, stops that pay on the selected date and caps deposits at surplus', () => {
    const rows: SpendingMonth[] = [];
    const result = followSpending({ ...account, stop: 2029 }, [
      point(2027, { salary: 14_400 }), point(2028, { salary: 100_000 }),
      point(2029, { salary: 100_000, ubi: 2_400 }),
    ], undefined, r => rows.push(r));
    expect(rows[10]!.deposit).toBe(0);
    expect(rows[11]!.deposit).toBe(2_400);
    expect(rows[23]!.deposit).toBe(12_000);
    expect(rows[24]!.salary).toBe(0);
    expect(result.firstSale).toBe(202901);
    expect(result.sales).toBe(9_600);
    expect(result.balance).toBe(16_800);
    expect(result.unpaid).toBe(0);
    expect(result.share).toBe(1);
  });
  it('converts only the required withdrawals, never borrows and lets UBI restore coverage and savings', () => {
    const rows: SpendingMonth[] = [];
    const result = followSpending({ ...account, capital: 1_230 }, [
      point(2027, { power: 2 }), point(2028, { ubi: 18_000, power: 0.5 }), point(2029),
    ], undefined, r => rows.push(r));
    expect(rows[2]).toMatchObject({ sale: 230, missing: 540, balance: 0 });
    expect(result).toMatchObject({ firstGap: 202703, restored: 202801, shortfall: 9_540,
      sales: 13_230, totalSales: 14_460, deposits: 12_000, unpaid: 10, longest: 10, balance: 0 });
    for (const r of rows) {
      expect(r.balance).toBeGreaterThanOrEqual(0);
      expect(r.balance + r.sale).toBeCloseTo(r.opening * r.growth + r.deposit, 8);
      expect(r.salary + r.ubi + r.sale * r.power + r.missing).toBeGreaterThanOrEqual(account.monthly);
    }
  });
  it('picks the worst consecutive year and changes only its timing', () => {
    const sample = weakYear({ from: 200712, deviations: [1, ...Array(11).fill(0), Math.log(0.5), 1] });
    expect(sample.from).toBe(200801);
    expect(sample.to).toBe(200901);
    expect(sample.relative).toBeCloseTo(0.5, 10);
    const years = [point(2027), point(2028)];
    const paid = compareSpending({ ...account, capital: 30_000 }, years, fall);
    expect(paid.phase).toBe('ready');
    if (paid.phase !== 'ready') throw new Error();
    expect(paid.baseline.balance).toBe(6_000);
    expect(paid.early.shortfall).toBe(9_000);
    expect(paid.late.shortfall).toBe(3_000);
    const stable = compareSpending(account, years.map(r => ({ ...r, salary: 12_000 })), fall);
    if (stable.phase !== 'ready') throw new Error();
    expect(stable.early.balance).toBe(stable.late.balance);
    expect(stable.early.balance).toBe(6_000);
  });
  it('distinguishes no holding period, future stop, and just one possible stress date', () => {
    expect(compareSpending(account, [], fall).phase).toBe('waiting');
    expect(compareSpending({ ...account, stop: 2028 }, [point(2027)], fall).phase).toBe('before-stop');
    const one = compareSpending(account, [point(2027)], fall);
    if (one.phase !== 'ready') throw new Error();
    expect(one.early).toEqual(one.late);
  });
  it('rejects gaps in calendar years or invalid inputs and reads shareable settings', () => {
    expect(parseSpending('$3,600', '2035')).toEqual({ monthly: 3600, stop: 2035 });
    expect(parseSpending('abc', '2026')).toEqual({ monthly: 3000 });
    expect(parseSpending('0', '2101')).toEqual({ monthly: 3000 });
    expect(() => followSpending(account, [point(2028)])).toThrow(/Missing/);
    expect(() => followSpending(account, [point(2027, { power: 0 })])).toThrow(/Missing/);
    expect(() => followSpending({ ...account, monthly: -1 }, [])).toThrow();
    expect(() => weakYear({ from: 201001, deviations: [0] })).toThrow();
  });
  it('matches the fund balance when earned surplus covers every deposit, including fees exactly once', () => {
    const run = simulate(toyWorld(), makeParams('base', {}, { endYear: 2030 }));
    const series = summarize(run), c = run.inputs[0]!;
    const { account, years } = spendingInputs(c, series, 4, plan);
    const result = followSpending(account, years);
    expect(result.deposits).toBe(4 * plan.schedule.annual);
    expect(result.balance).toBeCloseTo(positions(series, null, plan)[4]!.reinvested, 6);
    const changed = { ...plan, household: { ...plan.household, dividends: false } };
    expect(spendingInputs(c, series, 4, changed)).toEqual({ account, years });
    const cash = spendingCsv(c, series, 4, plan, 'p=base').trim().split('\r\n').map(row => row.split(','));
    expect(cash).toHaveLength(1 + 3 * 48);
    expect(cash.every(r => r.length === cash[0]!.length)).toBe(true);
    expect(Number(cash[48]![cash[0]!.indexOf('closing_usd')])).toBeCloseTo(result.balance, 8);
    expect(cash[49]![2]).toBe('early');
    expect(cash[97]![2]).toBe('late');
  });
});
