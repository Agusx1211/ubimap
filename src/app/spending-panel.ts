import { FIRST_YEAR, LAST_YEAR } from '../model/horizon';
import { lumpSum } from '../model/investment';
import { compareSpending, defaultSpending, followSpending, type SpendingAccount,
  type SpendingResult, type SpendingYear } from '../model/spending';
import type { CountryInput } from '../model/types';
import { amount, facts, fold, note, principal } from './panel-parts';
import { escapeHtml, money, pct } from './format';
import { adverseYear, spendingInputs } from './spending-report';
import type { View } from './panel';
import type { Sample } from './scenario';

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function date(d?: number) {
  return d ? months[d % 100 - 1] + ' ' + Math.floor(d / 100) : 'None';
}

function controls(view: View) {
  const { stop, monthly } = view.spending ?? defaultSpending;
  const years = Array.from({ length: LAST_YEAR - FIRST_YEAR }, (_, i) => FIRST_YEAR + 1 + i);
  const fund = view.household.dividends ?
    note('Uses the all-world fund and purchase settings above. Dividends stay in the fund until needed.') :
    '<h4>All-world ETF</h4>' + principal(view);
  return `<form id="spending-editor">
    <div class="plan-controls">
      <label>Monthly budget ($)<input id="monthly-spend" inputmode="numeric" required maxlength="16" value="${monthly.toLocaleString('en-US')}"></label>
      <label>First year without pay<select id="stop-pay"><option value="">Keep working</option>${years.map(y =>
        '<option value="' + y + '"' + (stop === y ? ' selected' : '') + '>' + y + '</option>').join('')}</select></label>
    </div>
    <div class="plan-actions"><span>Entire household · 2026 prices</span><button type="submit">Update</button></div>
  </form>` + fund;
}

function spendingChart(account: SpendingAccount, years: SpendingYear[]) {
  const bars = years.map(({ year }) => ({ year, income: 0, sales: 0, missing: 0 }));
  const target = account.monthly * 12;
  followSpending(account, years, undefined, row => {
    const bar = bars[Math.floor(row.date / 100) - account.bought - 1]!;
    bar.income += Math.min(account.monthly, row.salary + row.ubi);
    bar.sales += row.sale * row.power;
    bar.missing += row.missing;
  });
  const shares = bars.map(({ year, income, sales, missing }) => {
    const text = year + ' · Income ' + pct(income / target) + ', ETF ' + pct(sales / target) + ', unpaid ' + pct(missing / target);
    return '<span role="img" aria-label="' + text + '" title="' + text + '">' +
      [income, sales, missing].map(x => '<i style="height:' + (100 * x / target).toFixed(4) + '%"></i>').join('') + '</span>';
  });
  return '<h4>How the budget gets paid</h4><div class="spending-chart">' + shares.join('') +
    '</div><div class="spending-years"><span>' + bars[0]!.year + '</span>' +
    (bars.length > 1 ? '<span>' + bars.at(-1)!.year + '</span>' : '') + '</div>' +
    '<div class="spending-key"><span>Pay & UBI</span><span>ETF</span><span>Unpaid</span></div>';
}

function local(account: SpendingAccount, years: SpendingYear[], rateStress: boolean) {
  const x = compareSpending(account, years, adverseYear);
  if (x.phase === 'waiting') return note('Choose a year after the fund purchase to see spending.');
  const result = x.baseline;
  const message = result.unpaid ? result.unpaid + ' of ' + result.months + ' months have a shortfall.' :
    'The household covers every month through ' + x.last + '.';
  const details: [string, string][] = [
    ['First withdrawal', date(result.firstSale)], ['First unpaid month', date(result.firstGap)],
  ];
  if (result.unpaid) {
    details.push(['Longest gap', result.longest + (result.longest === 1 ? ' month' : ' months')],
      ['Unpaid across all months', amount(result.shortfall)]);
    if (result.restored) details.push(['First month back on budget', date(result.restored)]);
  }
  details.push(['Deposits after purchase', amount(result.deposits)], ['Taken from fund', amount(result.sales)],
    ['Fund left in ' + x.last, amount(result.balance)]);
  const regular = '<p class="spending-outcome">' + message + '</p>' + spendingChart(account, years) + facts(details);
  const row = (label: string, r: SpendingResult) => '<tr><th scope="row">' + label + '</th><td>' +
    escapeHtml(money(r.balance)) + '</td><td>' + r.unpaid + '</td></tr>';
  const sensitivity = x.phase === 'before-stop' ? note('Move to ' + x.first + ' or later to test a downturn when pay stops.') :
    '<h4>What if stocks fall?</h4><table class="trial-values"><thead><tr><th scope="col">Downturn</th>' +
    '<th scope="col">Fund left</th><th scope="col">Months short</th></tr></thead><tbody>' +
    row('Model only', result) + row('In ' + x.first, x.early) + (x.last !== x.first ? row('In ' + x.last, x.late) : '') +
    '</tbody></table>' + note('We apply the same 12 monthly swings once, from the weakest year in the available ACWI data (' +
      date(adverseYear.from) + ' to ' + date(adverseYear.to) + '). Relative to the fund’s historical trend, that cuts a continuously held share by ' +
      pct(1 - adverseYear.relative, 1) + '. Pay, UBI and prices follow the same scenario.') +
    (rateStress ? note('This is an additional shock. Replayed borrowing costs can reflect the same historical downturn.') : '');
  return regular + sensitivity + '<button type="button" class="inline-action" id="download-spending">Save monthly cash flows ↓</button>';
}

function world(view: View, series: Sample) {
  const records = view.result.inputs.map(c => {
    const { account, years } = spendingInputs(c, series, view.t, view);
    const out = followSpending(account, years);
    return { c, out, pop: series.pop[c.iso3]![view.t]! };
  });
  const covered = records.filter(x => !x.out.unpaid);
  const population = (rows: typeof records) => rows.reduce((s, x) => s + x.pop, 0);
  const list = records.slice().sort((a, b) => a.c.name.localeCompare(b.c.name)).map(({ c, out }) =>
    '<option value="' + c.iso3 + '">' + escapeHtml(c.name) + ' · ' + (out.unpaid ? out.unpaid + ' mo short' : 'Covered') + '</option>');
  return '<p class="spending-outcome">All months covered in ' + covered.length + ' of ' + records.length + ' economies.</p>' +
    note('The same household meets this budget in countries representing ' + pct(population(covered) / population(records), 1) +
      ' of the modeled population. This compares places to live. It does not estimate how many actual households can afford the budget.') +
    '<label class="spending-country">See a country<select id="spending-country"><option value="">Choose a country</option>' +
    list.join('') + '</select></label>';
}

export function spendingPanel(view: View, c?: CountryInput) {
  const series = view.summaries[view.pace];
  if (!series || series.level === 'map') return '';
  const terms = view.schedule ?? lumpSum;
  const end = FIRST_YEAR + view.t;
  let content = controls(view);
  if (terms.buy >= end) {
    content += note(terms.buy === LAST_YEAR ? 'Choose an earlier purchase year to leave time for withdrawals.' :
      'Your first budget month is January ' + (terms.buy + 1) + '. Choose that year or later.');
  } else {
    if (c) {
      const { account, years } = spendingInputs(c, series, view.t, view);
      content += local(account, years, view.result.params.rates.mode === 'historical');
    } else content += world(view, series);
    content += note('The spending test starts in January ' + (terms.buy + 1) +
      '. Monthly take-home pay and UBI cover costs first. All earners keep their selected pay rank until the stop date. The household size stays fixed.') +
      note('All-world dividends are reinvested. Monthly sales cover the gap. Fund balances and sales use real US dollars, while bills use local purchasing power. Fund fees apply. Investment taxes, debt and refunds for missed bills are excluded.') +
      note(terms.annual ? 'At year-end the household invests surplus earnings and UBI up to ' + amount(terms.annual) + '. Remaining surplus is spent elsewhere.' :
        'No further deposits. Increase annual deposits to save part of any surplus.');
  }
  return fold('spending', 'Can savings cover living costs?', content);
}
