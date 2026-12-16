import { foodPanel, groceryMonth } from './food-panel';
import { spendingPanel } from './spending-panel';
import { familyPaths } from './career-panel';
import type { CountryInput } from '../model/types';
import { incomeBasis } from './funds';
import { locationRates, members, monthlyIncome, payLevels, type PayLevel } from '../model/household';
import { payrollYear } from '../data/benchmarks';
import { amount, facts, fold, hero, note, principal, tiles } from './panel-parts';
import { escapeHtml as esc, money, pct } from './format';
import { MAX_GROUP } from './navigation';
import type { View } from './panel';

const levels: Record<PayLevel, string> = { average: 'Average', median: 'Median', p10: '10th percentile', p90: '90th percentile' };

export function earningsSource(c?: CountryInput) {
  if (!c) return 'Surveys & estimates';
  return c.pay.meanYear ? (c.pay.source?.agency ?? 'ILOSTAT') + ' ' + c.pay.meanYear : 'GDP per worker estimate';
}

export function earningsNote(c?: CountryInput) {
  if (!c) return '';
  const src = c.pay.source;
  const source = src ? note(src.scope) + '<p class="sources">' +
    src.links.map((link, i) => `<a target="_blank" rel="noopener" href="${esc(link)}">${esc(src.agency)}${src.links.length > 1 ? ' ' + (i + 1) : ''} ↗</a>`).join(' · ') + '</p>' : '';
  const age = c.pay.meanYear;
  if (!age) return note('No reliable pay level is available. The estimate applies the typical pay-to-output ratio from reporting countries to local output per worker.');
  return source + (age < 2024 ? note(`Pay is based on ${age} earnings, adjusted for US inflation. Local real wage changes since then are missing from the starting estimate.`) : '');
}

export function paySource(view: View, c?: CountryInput) {
  return c ? c.pay.taxation ? 'OECD ' + payrollYear : 'Blended tax estimate' :
    view.result.inputs.filter((x) => x.pay.taxation).length + ' of ' + view.result.inputs.length + ' have OECD data';
}

export function payrollNote(c?: CountryInput) {
  const sources = c && !c.pay.taxation
    ? 'No matching personal tax schedule. Deductions use the model’s residual rate on ordinary income, a rough proxy that includes indirect taxes.'
    : 'OECD rates cover income tax and employee contributions for a single person without children. Deductions are calculated across 100 pay levels in each job group. Thresholds follow average pay. Below half the average, income tax tapers off. Above 2.5 times the average, the last rate holds.' +
      (c ? '' : ' Other countries use a blended ordinary tax estimate.');
  return note(sources) +
    '<p class="sources"><a target="_blank" rel="noopener" href="https://www.oecd.org/en/publications/taxing-wages-2026_3a5169ef-en/full-report/effective-tax-rates-on-labour-income-in-2025_b7bb1854.html">OECD Taxing Wages ↗</a></p>';
}

function composition(view: View) {
  const h = view.household;
  const counts = (key: 'office' | 'physical' | 'others', label: string) => {
    const choices = Array.from({ length: MAX_GROUP + 1 }, (_, i) =>
      `<option value="${i}"${i === h[key] ? ' selected' : ''}${!i && members(h) === h[key] ? ' disabled' : ''}>${i}</option>`).join('');
    return `<label>${label}<select name="${key}" id="people-${key}">${choices}</select></label>`;
  };
  return `<div class="household-control" role="group" aria-label="Household members">
    <div>${counts('office', 'Office')}${counts('physical', 'Hands-on')}${counts('others', 'No salary')}</div>
    <label class="household-rank">Pay in each field<select id="household-level" ${h.office + h.physical ? '' : 'disabled'}>
      ${payLevels.map(x => '<option value="' + x + '"' + ((h.level ?? 'average') === x ? ' selected' : '') + '>' + levels[x] + '</option>').join('')}
    </select></label>
    <label class="cash-switch"><input type="checkbox" id="dividends"${h.dividends ? ' checked' : ''}>Include all-world ETF dividends</label>
    ${h.dividends ? principal(view) : ''}
  </div>`;
}

export function householdView(view: View, c?: CountryInput) {
  const { result, selected, t, household: h } = view;
  const rates = locationRates(result, selected, t, h.level);
  const x = monthlyIncome(rates, view, incomeBasis(view.summaries[view.pace], t, view));
  const gross = (h.office * rates.grossOffice + h.physical * rates.grossPhysical) / 12;
  const baseline = monthlyIncome(locationRates(result, selected, 0, h.level), view);
  const n = members(h);
  const caption = n + (n === 1 ? ' resident' : ' residents') + ' · 2026 US purchasing power';
  const cost = c ? groceryMonth(result.countries[c.iso3]![t]!) : null;
  const display = hero(c ? 'Household income' : 'Mean household income', amount(x.total), '/ month', caption) +
    composition(view) +
    '<button type="button" class="inline-action" id="open-spending">Test a monthly spending plan →</button>' +
    tiles([['Net pay', money(x.pay)], ['UBI', money(x.ubi)], h.dividends ? ['Dividends', money(x.cash)] : ['Per person', money(x.perPerson)]]) +
    (cost === null ? '' : '<button type="button" class="inline-action" id="open-groceries">Monthly groceries for ' +
      n + ' · ' + amount(cost * n) + ' →</button>') +
    (c ? c.pay.taxation ? '' : '<p class="tax-caution">Take-home pay uses a blended tax estimate here.</p>' :
      note('The same household in each country, weighted by population. Choose a country for local amounts.'));
  const parts: [string, string][] = [
    ['Pay in each field', levels[h.level ?? 'average']],
    ['Gross employee pay', amount(gross)], ['Income tax & contributions', amount(x.pay - gross)],
    ['Office take-home', amount(h.office * rates.office / 12)], ['Hands-on take-home', amount(h.physical * rates.physical / 12)],
    ['UBI per resident × ' + n, amount(x.ubi)],
  ];
  if (h.dividends) parts.push(['World fund cash payout', amount(x.cash)]);
  parts.push(['Household total', amount(x.total)], ['Per person', amount(x.perPerson)], ['Same household in 2026', amount(baseline.total)]);
  const details = fold('household', 'Monthly income breakdown', facts(parts) +
    note('Each earner uses the selected pay level in their own field. The same rank in different fields can mean different pay. Everyone receives the country’s UBI, including children. The calculation excludes pensions, other benefits, joint filing, tax credits for dependents and living expenses.') +
    (h.dividends ? note(`The world fund pays cash on units already held after expenses. Payouts can begin the year after purchase in ${view.schedule?.buy ?? 2026}. The model converts them at fixed exchange rates and local prices, before investor taxes. Deposits are savings and do not count as household income.`) : ''), true) +
    foodPanel(view, c, { people: n, income: x.total }) + spendingPanel(view, c) +
    (c ? familyPaths(c, view.result.countries[c.iso3]![t]!, h, rates, x.ubi + x.cash)
      : note('Select a country to follow this household through changes of employment.')) +
    fold('deductions', 'Pay and taxes', facts([
      ['Earnings benchmark', earningsSource(c)],
      ['Employee deductions', paySource(view, c)],
      ['Share of pay deducted', gross ? pct(1 - x.pay / gross, 1) : '—'],
    ]) + earningsNote(c) + note('Each earner holds a job for the year at the projected weekly hours. For a person without earnings, use No salary.') + payrollNote(c));
  return { display, details };
}
