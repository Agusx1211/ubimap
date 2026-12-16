import { entryPanel, ruleLabel } from './entry-panel';
import { financialSeries } from './scenario';
import { robotPanel } from './robot-panel';
import { careerPanel } from './career-panel';
import { payChange } from '../model/pay-change';
import type { CountryInput, CountryYear, Salary } from '../model/types';
import { countryRows, perPersonIncome, worldPay, taskShares } from '../model/outcomes';
import { assumptionsFor } from '../model/equities';
import { moneyWeightedReturn, lumpSum } from '../model/investment';
import { positions } from './funds';
import { globalValuation, valuationCount, valuationDate } from '../data/multiples';
import { FIRST_YEAR } from '../model/horizon';
import { equityCoverage, equityDate } from '../data/benchmarks';
import { divergingBars, type Rendered } from './charts';
import { count, escapeHtml as esc, money, pct, times } from './format';
import { section, type Metric } from './scale';
import { defaultReplay } from '../model/swings';
import { swingsPanel } from './swings-panel';
import { marketConditions, marketHistory } from './market-history';
import { distributionPanel, spreadHistory } from './pay-distribution';
import { payHistory } from './pay-history';
import { jobsView } from './employment-panel';
import { foodPanel } from './food-panel';
import { earningsNote, earningsSource, householdView, payrollNote, paySource } from './household-panel';
import { amount, principal, comparison, facts, fold, hero, horizonNote, marker, note, rankingTable, rowOf, tiles } from './panel-parts';
import type { View } from './panel';
import { trend, whatIf } from './trend';

const quote = (x: number) => Math.abs(x) >= 1e6 ? money(x) :
  x.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const signed = (x: number) => x > 0 ? '+' + money(x) : money(x);
const selector = (metric: Metric, choices: [Metric, string][]) =>
  `<div class="measures" role="group" aria-label="Select measure">${choices.map(([key, title]) =>
    `<button data-metric="${key}" aria-pressed="${key === metric}">${title}</button>`).join('')}</div>`;

function compareDates(view: View, id: string, first: number) {
  return `<div class="detail-head"><label for="${id}">Compare ${view.result.years[view.t]} with</label><select id="${id}">` +
    view.result.years.slice(0, view.t).map((y) => `<option value="${y}"${y === first ? ' selected' : ''}>${y}</option>`).join('') + '</select></div>';
}

function changeInSalary(view: View, rows: CountryYear[], group: keyof Salary) {
  const { result, selected, t } = view;
  if (!t) return '';
  const year = result.years[t]!;
  const first = view.from < year ? view.from : FIRST_YEAR;
  const start = countryRows(result, selected, first - FIRST_YEAR);
  const { before, after, change } = payChange(start, rows, group);
  const entries: [string, number][] = [
    ['Output per hour', change.productivity],
    ['Power site rents', change.afterLeases],
    ['Hours per worker', change.schedule],
    ['Demand for each kind of work', change.taskValue],
    ['Tasks done by machines', change.automation],
    ['Competition for work', change.competition],
    ['Cost of living', change.purchasingPower],
  ];
  if (!selected || group === 'mean') entries.push([
    selected ? 'Employee mix' : group === 'mean' ? 'Job & country mix' : 'Country mix', change.mix,
  ]);
  const breakdown = divergingBars(entries.map(([label, value]) => ({ label, value, display: signed(value) })));
  const title = group === 'mean' ? 'Average' : group === 'physical' ? 'Hands-on' : 'Office';
  return fold('pay-change', 'What changed this salary?', compareDates(view, 'pay-from', first) +
    facts([[`${title} pay in ${first}`, amount(before)], [`Change through ${year}`, signed(after - before)],
      [`${title} pay in ${year}`, amount(after)]]) + breakdown +
    note('More output per paid hour can lift pay. As one kind of work becomes abundant, more of the value can go to the scarcer kind. Machines collect part of that value. Fewer people competing for the work can lift pay for those who stay.') +
    note('The bars add up to the change in annual gross pay, apart from rounding. Each reflects the same simulated path. Changing an assumption can move several bars at once.'));
}

/** Non-overlapping income sources in a common consumption unit. */
export function incomeChanges(view: View) {
  const { result, selected, t } = view;
  const year = result.years[t]!;
  if (t === 0) return fold('gains', 'Who gets the gains?', note('Move forward on the timeline to compare real national income with 2026.'));
  const first = view.from < year ? view.from : FIRST_YEAR;
  const now = perPersonIncome(countryRows(result, selected, t));
  const before = perPersonIncome(countryRows(result, selected, first - FIRST_YEAR));
  const items = [
    ['Labor after tax', now.labor - before.labor],
    ['Business profits', now.owners - before.owners],
    ['Equipment wear', now.wear - before.wear],
    ['Public revenue', now.publicRevenue - before.publicRevenue],
    ['Net private income from abroad', now.foreign - before.foreign],
    ['Other income', now.other - before.other],
  ] as const;
  const selector = compareDates(view, 'from', first);
  return fold('gains', 'Who gets the gains?', selector +
    facts([['Income change per person per year', signed(now.total - before.total)]]) +
    divergingBars(items.map(([label, value]) => ({ label, value, display: signed(value) }))) +
    note('Annual change in purchasing power across the two dates. Profits exclude taxes and worn capital. Private foreign income excludes public funds and tax. Other income includes housing, tourism and resources. Public revenue can pay for services or UBI, so transfers are counted only once.'));
}

function payDetails(view: View, rows: CountryYear[], c?: CountryInput) {
  const total = (f: (row: CountryYear) => number) => rows.reduce((a, r) => a + f(r), 0);
  const people = total((r) => r.pop), workers = total((r) => r.jobs.employed);
  const officePeople = total((r) => r.jobs.employed * r.thinkerShare);
  const current = worldPay(rows);
  const net = worldPay(rows, 'net');
  const group = view.metric === 'physical' || view.metric === 'office' ? view.metric : 'mean';
  const initial = worldPay(countryRows(view.result, view.selected, 0));
  const tasks = taskShares(rows);
  const explanation = tasks.officeDone > tasks.physicalDone + 0.05 && view.result.params.taskSubstitution < 1 ?
    'AI handles a larger fraction of office tasks than robots handle of hands-on work. If the remaining tasks are needed together, scarce hands-on workers can earn more while office pay falls.' :
    'Machines compete with workers doing similar tasks. They can also make the remaining tasks more productive. Pay depends on which effect dominates and how many people move between jobs.';
  const source = c ? facts([
    ['Employee head count', c.pay.employmentYear ? 'ILOSTAT ' + c.pay.employmentYear : 'Median employee share'],
    ['Average employee pay', earningsSource(c)],
    ['Relative pay by job', c.pay.splitYear ? (c.pay.splitAgency ?? 'ILOSTAT') + ' ' + c.pay.splitYear : 'Median across reports'],
    ['Workforce mix', c.pay.jobsYear ? 'ILOSTAT ' + c.pay.jobsYear : 'Sector-based estimate'],
    ['Starting office / hands-on pay', times(c.pay.premium)],
  ]) : facts([
    ['Countries with reported pay', String(view.result.inputs.filter((x) => x.pay.meanYear).length) + ' of ' + rows.length],
    ['Countries with pay by occupation', String(view.result.inputs.filter((x) => x.pay.splitYear).length) + ' of ' + rows.length],
  ]);
  const takeHome = fold('take-home', 'Monthly take-home pay', facts([
    ['Gross monthly salary', amount(current[group] / 12)], ['Employee deductions', amount((net[group] - current[group]) / 12)],
    ['After tax', amount(net[group] / 12)], ['Effective rate', current[group] ? pct(1 - net[group] / current[group], 1) : '—'],
    ['Deduction source', paySource(view, c)],
  ]) + note('UBI is separate. Switch to Household to add other earners, dependents and investment income.') + payrollNote(c));
  const bands = c ? rows[0]!.payBands : view.result.world[view.t]!.payBands;
  return takeHome + careerPanel(rows, group === 'mean' ? undefined : group) + distributionPanel(bands, group === 'mean' ? 'all' : group, c, c ? rows[0] : undefined) + changeInSalary(view, rows, group) + fold('salary', 'Work, pay & automation', note(explanation) + facts([
    ['Office pay vs. 2026', times(current.office / initial.office)],
    ['Hands-on pay vs. 2026', times(current.physical / initial.physical)],
    ['Office tasks done by AI', pct(tasks.officeDone, 1)], ['Within AI capability', pct(tasks.officeReady, 1)],
    ['Hands-on tasks done by robots', pct(tasks.physicalDone, 1)], ['Within robot capability', pct(tasks.physicalReady, 1)],
    ['People in office roles', count(officePeople) + ' · ' + pct(officePeople / workers)],
    ['People in hands-on roles', count(workers - officePeople) + ' · ' + pct(1 - officePeople / workers)],
    ['Hours vs. 2026 schedule', pct(total((r) => r.hoursShare * r.jobs.employed) / workers)],
    ['Labor share of national income', pct(total((r) => r.income.human) / total((r) => r.gni), 1)],
    ['Mean annual UBI per person', amount(total((r) => r.pop * r.ubiPerPerson) / people)],
  ]) + note('Annual pay includes changes in hours. The mean also moves when workers change jobs. UBI is paid separately.'), true) +
    incomeChanges(view) +
    fold('pay-sources', 'Pay data & assumptions', source + earningsNote(c) +
    note('Gross employee pay, before taxes and UBI. Office groups managers, professionals, technicians and clerical staff. Hands-on includes service, sales, agriculture, trades, operators and elementary jobs. These are broad proxies for task types.') +
    note('Benchmarks are converted to 2026 US purchasing power. They follow projected pay per worker after that. World means use estimated employee counts in each occupation. Salaries cover employed people. Jobs shows how many are seeking work. Earnings vary within each group.') +
    '<p class="sources"><a target="_blank" rel="noopener" href="https://ilostat.ilo.org/data/">ILOSTAT earnings &amp; employment ↗</a></p>');
}

function salaryView(view: View, c?: CountryInput) {
  const rows = countryRows(view.result, view.selected, view.t);
  const pay = worldPay(rows);
  const metric = view.metric;
  const tabs = selector(metric, [['pay', 'Average'], ['median', 'Median'], ['office', 'Office'], ['physical', 'Hands-on'], ['jobs', 'Jobs'], ['household', 'Household']]);
  if (metric === 'median') {
    const row = c ? rows[0] : undefined;
    const bands = row?.payBands ?? view.result.world[view.t]!.payBands;
    const display = tabs + hero('Median employee pay before tax', amount(bands.all.median), '/ year',
      '2026 US purchasing power · excludes UBI') +
      tiles([['10th percentile', money(bands.all.p10)], ['Average', money(pay.mean)], ['90th percentile', money(bands.all.p90)]]);
    return { display, details: distributionPanel(bands, 'all', c, row, true) + careerPanel(rows) + spreadHistory() + incomeChanges(view) };
  }
  if (metric === 'jobs' || metric === 'household') {
    const report = metric === 'jobs' ? jobsView(view, rows, c) : householdView(view, c);
    return { display: tabs + report.display, details: report.details + incomeChanges(view) };
  }
  const net = worldPay(rows, 'net');
  const group = metric === 'office' || metric === 'physical' ? metric : 'mean';
  const value = metric === 'office' ? pay.office : metric === 'physical' ? pay.physical : pay.mean;
  const title = metric === 'office' ? 'Office pay' : metric === 'physical' ? 'Hands-on pay' : 'Average employee pay';
  const display = tabs +
    hero(title + ' before tax', amount(value), '/ year', '2026 US purchasing power' + (c ? ' · excludes UBI' : ' · employee weighted')) +
    tiles([['Gross / mo', money(value / 12)], ['Net / mo', money(net[group] / 12)],
      ['UBI / person', money(rows.reduce((s, r) => s + r.ubiPerPerson * r.pop, 0) / rows.reduce((s, r) => s + r.pop, 0) / 12)]]) +
    (c && !c.pay.taxation ? '<p class="tax-caution">Take-home pay uses a blended tax estimate here.</p>' : '');
  return { display, details: payDetails(view, rows, c) };
}


function marketView(view: View, c?: CountryInput) {
  const { result, t, investment, metric } = view;
  const w = result.world[t]!;
  const local = c ? rowOf(view, c.iso3).stock : undefined;
  const q = local ?? w.stock;
  const summary = financialSeries(view.summaries[view.pace]!);
  const ownership = entryPanel(summary, view);
  const track = positions(summary, view.selected, view);
  const value = track[t]!;
  const { buy, annual, feeBps } = view.schedule ?? lumpSum;
  const waiting = value.phase === 'waiting';
  const years = w.year - buy;
  const originalPrice = summary.markets[view.selected ?? 'world']!.etf[buy - FIRST_YEAR];
  const units = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 3 });
  const cumulative = metric === 'return', ending = cumulative ? value.reinvested : value.priceOnly;
  const p = c ? assumptionsFor(c, result.params.equity) : result.params.equity;
  const anchor = c ? result.countries[c.iso3]![0]!.stock : result.world[0]!.stock;
  const rate = (1 + p.pe * p.discountShift) * anchor.earningsPerShare / anchor.price * Math.exp(w.borrowing.valuation);
  const source = c?.valuation ?? globalValuation;
  const provenance = c ? c.valuation ? `The ${esc(c.name)} market uses its own starting earnings and yield.`
    : `No same-date local profile is available for ${esc(c.name)}. Its starting earnings and yield use the all-world benchmark.` :
    `The model uses ${valuationCount} local market profiles. Starting earnings and dividends are summed at the fund’s country weights. The benchmark and the fund use different dates and coverage, so yields can differ slightly.`;
  const yearly = years > 0 ? pct(value.multiple ** (1 / years) - 1, 1) : '—';
  const moneyWeighted = moneyWeightedReturn(value, view);
  const caption = waiting ? `First purchase planned for ${buy}` : `${signed(ending - value.principal)} in real terms since ${buy}` +
    (annual ? ` · ${money(value.principal)} deposited` : '');
  const display = selector(metric, [['etf', 'Share price'], ['return', 'Total return']]) +
    (cumulative ? hero('With dividends reinvested', amount(ending), '', caption) :
      hero('Simulated share price', quote(q.price), '/ share', 'Started at $100 in 2026 · constant US dollars')) +
    principal(view) +
    tiles([['Price only', money(value.priceOnly)], ['Reinvested', money(value.reinvested)], ['Annualized¹', yearly]]) + ownership.prompt;
  const rows = countryRows(result, view.selected, t);
  const gdp = rows.reduce((a, r) => a + r.gdp, 0);
  const total = (f: (r: CountryYear) => number) => rows.reduce((a, r) => a + f(r), 0);
  const basis = local?.basis;
  const options = !t ? '' : '<h4>Replace worn equipment?</h4>' + (basis && basis.method !== 'reference' ? facts([
    ['Keep replacing it', quote(basis.replacement)],
    ['Use existing assets until worn', quote(basis.runoff)],
    ['Higher valuation', basis.method === 'runoff' ? 'Existing assets' : 'Replacement'],
  ]) : facts([
    ['Fund weight favoring existing assets', pct(total((r) => r.stock.basis.method === 'runoff' ? r.stock.weight : 0), 2)],
  ])) + note('Each market uses the higher of two estimates. Replacing equipment can be costly when earnings fall. Alternatively, firms can collect cash as existing equipment wears out. Both estimates include work already paid for and exclude cash already distributed.');
  const businesses = facts([
    ['Gross business income / GDP', pct(total((r) => r.business.gross) / gdp, 1)],
    ['Business & resource taxes / GDP', pct(total((r) => r.business.taxes) / gdp, 1)],
    ['Capital wear / GDP', pct(total((r) => r.business.depreciation) / gdp, 1)],
    ['Net earnings / GDP', pct(total((r) => r.business.earnings) / gdp, 1)],
    ['New investment / GDP', pct(total((r) => r.business.investment) / gdp, 1)],
    ['After investment / GDP', pct(total((r) => r.business.cashFlow) / gdp, 1)],
  ]);
  const issuer = c ? facts([
    ['Earnings of local businesses', money(rows[0]!.business.earnings)],
    ['Earnings by parent location', money(rows[0]!.issuer.earnings)],
    ['Of which net from affiliates', money(rows[0]!.issuer.earnings - rows[0]!.business.earnings)],
  ]) + note('An affiliate can operate in one country while its parent lists in another. The index assigns business accounts to parents using starting direct investment income. Portfolio holdings do not move the listing.') : '';
  const countries = result.inputs.filter((x) => x.equityWeight > 0).length;
  const weights = local && c ?
    facts([['Initial all-world weight', pct(c.equityWeight, 2)], ['Current all-world weight', pct(local.weight, 2)],
      ['All-world price', quote(w.stock.price)], ['All-world reinvested', amount(positions(summary, null, view)[t]!.reinvested)]]) +
    (c.equityWeight ? '' : note('This country starts outside the all-world fund. Its local fund is a hypothetical market.')) :
    `<h4>Largest country weights</h4>` +
    result.inputs.map((x) => ({ c: x, weight: rowOf(view, x.iso3).stock.weight })).sort((a, b) => b.weight - a.weight)
      .slice(0, 8).map(({ c, weight }, i) => `<button class="rank-row" data-iso3="${c.iso3}"><span>${i + 1}</span><i style="background:var(--line)"></i><span>${esc(c.name)}</span><b>${pct(weight, 2)}</b></button>`).join('');
  const components: [string, number][] = [
    ['Share price changes', value.capitalGains], ['Distributions reinvested', value.payouts], ['Fund expenses', -value.fees],
  ];
  const details = note('¹ Annualized return on the initial deposit includes reinvested dividends and the selected fund fee. Amounts are in 2026 US dollars before investor taxes.') +
    (waiting ? note('The holding starts in ' + buy + '. No money has been invested at this date.') :
    fold('portfolio', 'If you take the dividends in cash', facts([
      ['Original shares', units(investment / originalPrice!)], ['Purchase price', quote(originalPrice!)],
      ['Shares held now', units(value.cashUnits)], ['Current share price', quote(q.price)],
      ['Value of shares', amount(value.priceOnly)], ['Dividend per share' + (years === 0 ? ' · reference' : ''), quote(q.dividend)],
      ['Cash income this year', amount(value.annualCash)], ['Cash received since purchase', amount(value.cashPaid)],
      ['Shares plus cash held', amount(value.heldAsCash)], ['With reinvestment instead', amount(value.reinvested)],
    ]) + note('Cash is held at constant purchasing power with no real interest. The first payout comes the year after purchase. Reinvestment buys shares at each year’s closing price.'), true) +
    fold('portfolio-gains', 'Where the investment gains came from', facts([
      ['Total cash deposited', amount(value.principal)],
      ['Net gain with reinvestment', signed(value.reinvested - value.principal)],
      ['Reinvested balance', amount(value.reinvested)], ['Shares after reinvestment', units(value.units)],
      ['Annualized on all deposits', moneyWeighted === undefined ? '—' : pct(moneyWeighted, 1)],
    ]) + divergingBars(components.map(([label, value]) => ({ label, value, display: signed(value) }))) +
    note('Gains exclude deposits. The annualized return on all deposits accounts for when you added each dollar. The total return map shows the growth of one dollar invested at the start, after fees.') +
    (feeBps ? note('The fund deducts the expense from opening units each year. Future payouts and price changes apply to the units that remain.') : ''))) +
    ownership.details + swingsPanel(track, t, view.replay ?? defaultReplay, view.selected, result.params.rates.mode === 'historical') +
    marketConditions(result.params.rates, w.borrowing, result.params.requiredReturn, rate, w.year) +
    fold('valuation', 'Why the share price changes', facts([
      ['Earnings per share', quote(q.earningsPerShare)], ['Price / earnings', q.earningsPerShare > 0 ? times(q.price / q.earningsPerShare) : 'Loss'],
      ['Dividend yield at close', pct(q.dividend / q.price, 2)], ['New shares this year', pct(q.issuance, 2)],
      ['New listings this year', pct(q.listings, 2)], ['Total market value vs. 2026', times(q.capitalization)],
      ['Share price vs. 2026', times(q.price / 100)],
    ]) + note('New investment can require new shares. New firms also join the fund at market value. Both can grow the whole market faster than the value of an existing share.') +
    options + '<h4>Where business income goes</h4>' + businesses + note('Cash after investment equals net earnings plus capital wear less investment. ' +
      (c ? 'This includes local firms outside the fund.' : 'These accounts cover all modeled economies, including countries outside the fund.')) + issuer) +
    marketHistory() + incomeChanges(view) +
    fold('weights', 'All-world fund holdings', weights + note(`Starting weights cover ${countries} economies and ${pct(equityCoverage, 2)} of the equity value in the iShares ACWI portfolio on ${equityDate}. The fund weights each market by its subsequent modeled value.`)) +
    fold('assumptions', 'Pricing assumptions & sources', facts([
      ['Starting price / earnings', (anchor.price / anchor.earningsPerShare).toFixed(2) + '×'], ['Starting dividend yield', pct(anchor.dividend / anchor.price, 2)],
      ['Valuation rate after purchase', pct(rate, 2)], ['Years before profits normalize', String(p.excessYears)],
      ['Private firms joining the fund', ruleLabel(p)],
    ]) + note('After-tax profits reflect wages, resource costs, automation and depreciation. The price discounts current profits and a longer-run return on operating capital. Companies distribute regular dividends and any cash left after investment.') +
    note(provenance + ' The opening earnings yield sets the rate for valuing steady profits. Changing the world rate scales all country rates in proportion.') +
    (c && p.pe * p.yield > 1 ? note('The starting dividend exceeded reported earnings. The projected regular payout uses at most the year’s profit, plus any cash returned from shrinking the business.') : '') +
    note('This is a hypothetical, debt-free portfolio. Exchange rates are fixed. The share price excludes market sentiment and differences between listed and unlisted company profits. The separate historical replay illustrates exposure to sudden losses.') +
    `<p class="sources"><a target="_blank" rel="noopener" href="${esc(source.url)}">MSCI ${c?.valuation ? esc(c.name) : 'ACWI'} · ${valuationDate} ↗</a> · <a target="_blank" rel="noopener" href="https://www.ishares.com/us/products/239600/ishares-msci-acwi-etf">iShares holdings ↗</a></p>`);
  return { display, details };
}

export function financialPanel(view: View, c?: CountryInput): Rendered {
  const fund = section(view.metric) === 'etf';
  const title = fund ? 'All-world ETF' : view.metric === 'household' ? 'World households' : view.metric === 'jobs' ? 'World jobs' : 'World salaries';
  const year = view.result.years[view.t]!;
  const head = c ? `<div class="panel-head"><button class="back-link" data-close>← ${title}</button>${marker(year)}</div>
    <div class="country-title"><h2>${esc(c.name)}${fund ? ' ETF' : ''}</h2><span>${c.iso3}</span></div>` :
    `<div class="panel-head"><h2>${title}</h2>${marker(year)}</div>`;
  const report = fund ? marketView(view, c) : salaryView(view, c);
  const chart = trend(view);
  return { html: head + report.display + horizonNote(view) + chart.html + whatIf(view) +
    (c ? comparison(view, c) : '') + robotPanel(view) + report.details +
    (fund || view.metric === 'household' ? '' : foodPanel(view, c)) + (fund || view.metric === 'median' ? '' : payHistory(view.metric, c)) + (c ? '' : rankingTable(view)), wire: chart.wire };
}

