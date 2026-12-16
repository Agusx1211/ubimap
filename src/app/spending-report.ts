import { swings } from '../data/swings';
import { householdPay, members, type Plan } from '../model/household';
import { FIRST_YEAR } from '../model/horizon';
import { lumpSum } from '../model/investment';
import {
  compareSpending, defaultSpending, followSpending, weakYear, type Spending, type SpendingAccount,
  type SpendingYear,
} from '../model/spending';
import type { CountryInput } from '../model/types';
import { financialSeries, type Sample } from './scenario';

export const adverseYear = weakYear(swings);
type Options = Plan & { spending?: Spending };

export function spendingInputs(c: CountryInput, series: Sample, t: number, plan: Options) {
  const { buy, feeBps, annual } = plan.schedule ?? lumpSum;
  const account: SpendingAccount = { ...(plan.spending ?? defaultSpending), bought: buy, capital: plan.investment, annual };
  const { households, markets, indicators } = financialSeries(series);
  const h = plan.household, iso = c.iso3;
  const wages = markets[iso]!, fund = markets.world!;
  const years: SpendingYear[] = [];
  for (let i = buy + 1 - FIRST_YEAR; i <= t; i++) {
    const pay = householdPay(c, { office: wages.office[i]!, physical: wages.physical[i]!, mean: wages.pay[i]! },
      households[iso]![i]!, h.level);
    const realDollar = indicators.USA?.prices[i] ?? 1;
    const power = realDollar / (c.priceLevel * indicators[iso]!.prices[i]!);
    years.push({
      year: FIRST_YEAR + i, salary: pay.office * h.office + pay.physical * h.physical,
      ubi: pay.ubi * members(h), power,
      growth: (fund.etf[i]! + fund.dividend[i]!) / fund.etf[i - 1]! * (1 - feeBps / 10_000),
    });
  }
  return { account, years };
}

/** Keep all cash flows unrounded. Each row can be audited in either
 * fund dollars or local purchasing power using the published conversion. */
export function spendingCsv(c: CountryInput, series: Sample, t: number, plan: Options, scenario: string) {
  const { account, years } = spendingInputs(c, series, t, plan);
  const comparison = compareSpending(account, years, adverseYear);
  const rows = [
    ['scenario', 'iso3', 'path', 'shock_year', 'history_open', 'history_close', 'month', 'coverage', 'office_workers',
      'hands_on_workers', 'other_residents', 'pay_rank', 'first_year_no_pay', 'purchase_year', 'initial_usd', 'deposit_limit_usd',
      'fee_bps', 'budget_ppp', 'salary_net_ppp', 'ubi_ppp', 'ppp_per_usd', 'opening_usd', 'return_net', 'sale_usd',
      'deposit_usd', 'closing_usd', 'unpaid_ppp'].join(','),
  ];
  const h = plan.household;
  const add = (name: string, shock?: number) => {
    followSpending(account, years, shock === undefined ? undefined : { year: shock, episode: adverseYear }, row => {
      rows.push([scenario, c.iso3, name, shock, shock ? adverseYear.from : '', shock ? adverseYear.to : '', row.date,
        row.state.phase === 'covered' ? row.state.source : row.state.phase, h.office, h.physical, h.others, h.level ?? 'average',
        account.stop, account.bought, account.capital, account.annual, plan.schedule?.feeBps ?? 0, account.monthly,
        row.salary, row.ubi, row.power, row.opening, row.growth - 1, row.sale, row.deposit, row.balance, row.missing].join(','));
    });
  };
  add('model');
  if (comparison.phase === 'ready') {
    add('early', comparison.first);
    if (comparison.last !== comparison.first) add('late', comparison.last);
  }
  return rows.join('\r\n') + '\r\n';
}
