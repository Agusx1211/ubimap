import { lumpSum } from '../model/investment';
import { count, escapeHtml as esc, money, pct } from './format';
import { amount, fold, note, twh } from './panel-parts';
import type { View } from './panel';
import { fleetDifference, orderDifference, pairedRuns, robotSeries, type OrderStage, type RobotYear } from './robot-report';
import { constraintLabel } from './build-panel';

const heading = 'What if robots reach 99% by 2031?';
const comparison = (html: string) => fold('robots-2031', heading, html);
const years = (x: number) => x.toFixed(1) + ' yr';
const percent = (x: number) => pct(x, 1);
const signed = (x: number) => Math.abs(x) < 0.5 ? '$0' : (x > 0 ? '+' : '') + amount(x);
const price = (x: number) => x < 1e4 ? '$' + x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : money(x);

const difference = (value: number) => count(Math.abs(value)) + (value > 0 ? ' more' : ' fewer');
const stageNames: Record<OrderStage, string> = {
  robots_requested: 'initial requests', robots_with_finance: 'project financing', robots_with_power: 'power reservations',
  robots_bid: 'the cost of competing projects', robots_offered: 'factory offers', robots_paid: 'final payment at market prices',
};

function newOrders(normal: RobotYear[], fast: RobotYear[], t: number, wear: number, local: boolean) {
  const a = normal[t]!, b = fast[t]!;
  const fleet = fleetDifference(normal, fast, t, wear);
  const changes = [];
  if (Math.abs(fleet.current) >= 1) {
    const abroad = local && Math.abs(fleet.worldwide) >= 1 ? ' and ' + difference(fleet.worldwide) + ' worldwide' : '';
    changes.push('With earlier capability, there are ' + difference(fleet.current) + ' robots installed ' +
      (local ? 'here' : 'worldwide') + abroad + '.');
    if (fleet.main && Math.abs(fleet.main.remaining) >= 1) changes.push('The biggest contribution came from ' + fleet.main.year +
      ' deliveries, with ' + difference(fleet.main.remaining) + ' still installed.');
  }
  const start = Math.min(Math.max(0, t - 5), Math.max(0, normal.length - 11));
  const slice = normal.slice(start, start + 11);
  const high = Math.max(1, ...slice.map((r, i) => Math.max(r.robots_paid, fast[start + i]!.robots_paid)));
  const bar = (v: number) => '<i style="height:' + (100 * v / high).toFixed(2) + '%"></i>';
  const columns = slice.map((r, i) => {
    const other = fast[start + i]!;
    const title = r.year + ' · Usual ' + count(r.robots_paid) + ' · Early ' + count(other.robots_paid);
    return '<button type="button" id="robot-order-' + r.year + '" aria-pressed="' + (r.year === a.year) + '" ' +
      'aria-label="' + title + '" title="' + title + '" data-order-year="' + r.year + '"><span>' +
      bar(r.robots_paid) + bar(other.robots_paid) + '</span>’' + String(r.year).slice(-2) + '</button>';
  }).join('');
  const current = orderDifference(a, b);
  const crossover = current.reversal && Math.abs(current.change) > 0.5 ?
    'The order gap reversed at ' + stageNames[current.reversal] + '. ' : '';
  const countText = 'Buyers paid for ' + count(a.robots_paid) + ' robots on the usual path and ' +
    count(b.robots_paid) + ' on the early path in ' + a.year + '.';
  return (changes.length ? note(changes.join(' ')) : '') + '<div class="order-heading"><strong>Robots ordered</strong>' +
    '<span>Usual</span><span>99% by ’31</span></div><div class="order-years" role="group" aria-label="Select year of robot orders">' +
    columns + '</div>' + note(crossover + countText);
}

function fiscalChange(a: RobotYear, b: RobotYear) {
  if (a.machine_revenue === null || b.machine_revenue === null) return '';
  const row = (title: string, value: number) => '<dt>' + title + '</dt><dd>' + signed(value) + '</dd>';
  return '<h4>Change in the monthly budget</h4>' +
    '<dl class="facts trial-budget">' +
    row('Robot, AI & factory taxes', b.machine_revenue - a.machine_revenue) +
    row('Ordinary & business taxes', b.ordinary_and_business! - a.ordinary_and_business!) +
    row('Rents, funds & foreign taxes', b.rents_and_external! - a.rents_and_external!) +
    row('Savings on services & interest', a.required_spending! - b.required_spending!) +
    row('Balance before borrowing', b.pre_borrowing_balance! - a.pre_borrowing_balance!) + '</dl>' +
    note('Each number is per resident with earlier robots. A negative saving means costs rose. Debt repayment, the payout rule and the start date determine how much of a surplus reaches residents.' +
      (a.eu_transfer || b.eu_transfer ? ' EU pooling also changes the payment by ' + signed(b.eu_transfer! - a.eu_transfer!) + '.' : ''));
}

function headline(a: RobotYear, b: RobotYear) {
  const change = b.tasks_done - a.tasks_done;
  const jobs = Math.abs(change) < 0.0005 ? 'About the same share of physical work is automated' :
    'Robots do ' + (100 * Math.abs(change)).toFixed(1) + ' percentage points ' +
      (change > 0 ? 'more' : 'less') + ' of the physical work';
  const cash = b.ubi_month - a.ubi_month;
  const payout = Math.abs(cash) < 0.5 ? 'Monthly UBI changes by less than $1' :
    'Monthly UBI ' + (cash > 0 ? 'rises' : 'falls') + ' by ' + amount(Math.abs(cash));
  return '<p class="trial-result">' + jobs + ' with the 2031 assumption. ' + payout + '.</p>';
}

export function robotPanel(view: View) {
  const trial = view.trial;
  if (trial?.phase === 'failed') return comparison(
    note('The comparison failed. ' + trial.message) + '<button id="retry-robots" class="inline-action">Try comparison again</button>');
  const current = view.summaries[view.pace]!;
  if (trial?.phase !== 'ready' || current.level !== 'full') return comparison('<p class="note" role="status">Calculating the same scenario with only the robot setting changed…</p>');
  const { result, selected, t } = view;
  const early = result.params.toggles.earlyRobots;
  const [normal, fast] = pairedRuns(current, trial.summary, early);
  const ordinary = robotSeries(normal, result.inputs, selected, view);
  const accelerated = robotSeries(fast, result.inputs, selected, view);
  const a = ordinary[t]!, b = accelerated[t]!;
  const place = selected ? result.inputs.find(c => c.iso3 === selected)!.name : 'World';
  const { buy, feeBps, annual } = view.schedule ?? lumpSum;
  function line(label: string, k: Exclude<keyof RobotYear, 'world_robot_limit'>, format = money, bar = false) {
    const cell = (value: number | null) => value === null ? '<td>—</td>' :
      '<td title="' + esc(format === money ? amount(value) : format(value)) + '">' + format(value) +
        (bar ? '<i aria-hidden="true"><b style="width:' + Math.min(100, 100 * value).toFixed(2) + '%"></b></i>' : '') + '</td>';
    return '<tr><th scope="row">' + label + '</th>' + cell(a[k]) + cell(b[k]) + '</tr>';
  }
  const label = (name: string) => '<tr class="trial-sub"><th colspan="3" scope="rowgroup">' + name + '</th></tr>';
  const total = a.world_reinvested === null ? 'The first investment is scheduled for ' + buy + '.' :
    'Both funds reinvest dividends. ' + amount(view.investment) + ' in ' + buy +
    (annual ? ' plus ' + amount(annual) + ' a year' : '') + ', with ' + (feeBps / 100).toFixed(2) + '% annual fees.';
  const group = (title: string, body: string) => '<tbody>' + label(title) + body + '</tbody>';
  const table = '<table class="trial-values" data-active="' + (early ? 'early' : 'ordinary') + '">' +
    '<thead><tr><th scope="col">' + a.year + '</th><th scope="col">Usual</th><th scope="col">99% by ’31</th></tr></thead>' +
    group('Physical work', line('Can robots do it?', 'physical_capability', percent, true) +
      line('Ready to deploy', 'tasks_ready', percent, true) + line('Done by robots', 'tasks_done', percent, true) +
      line('Robots installed', 'robots_installed', count) + line('Hours powered', 'robot_hours_powered', percent)) +
    group('Income in 2026 dollars', line(selected ? 'UBI / month' : 'Median UBI / mo', 'ubi_month') +
      line('Median pay / year', 'median_pay_year') + line('Office avg. / year', 'office_pay_year') +
      line('Hands-on avg. / year', 'hands_on_pay_year') + line('Unemployment', 'unemployment_rate', percent)) +
    group('ETF portfolio', line('World share price', 'world_price', price) +
      line('All-world fund', 'world_reinvested') + (selected ? line(esc(selected) + ' fund', 'local_reinvested') : '')) +
    group(selected ? 'Local orders' : 'World orders', line('Requests at quoted cost', 'robots_requested', count) +
      line('Within budgets', 'robots_with_finance', count) + line('With power to run', 'robots_with_power', count) +
      line('Bids to factories', 'robots_bid', count) + line('Factory offers', 'robots_offered', count) +
      line('Orders paid', 'robots_paid', count) + line('Due next January', 'robots_ready', count)) +
    (selected ? group('Local project estimates', line('Investment budget', 'local_capital_budget') +
      line('Quote per robot', 'local_robot_quote') + line('Added power per robot', 'local_power_per_robot') +
      line('Spare power before orders', 'local_spare_before_orders_twh', twh) +
      line('Expected new supply', 'local_expected_grid_twh', twh) +
      line('Robot delivery time', 'local_robot_years', years) + line('Time waiting for power', 'local_grid_wait_years', years) +
      line('Power still needed', 'local_uncovered_robot_power', percent) + line('Grid connection', 'local_power_years', years)) : '') +
    group('Worldwide production', (selected ? line('Robots ordered', 'world_robot_orders', count) +
      line('Due next January', 'world_robots_due', count) : '') +
      '<tr><th scope="row">Largest gap</th><td>' + constraintLabel[a.world_robot_limit] +
      '</td><td>' + constraintLabel[b.world_robot_limit] + '</td></tr>') + '</table>';
  return comparison('<div class="trial-header"><b>' + esc(place) + '</b><span>Map · ' + (early ? '99% by ’31' : 'Usual') + '</span></div>' +
    headline(a, b) + newOrders(ordinary, accelerated, t, normal.robots.wear, !!selected) + table +
    note('Buyers start with what would pay at quoted prices. Other projects compete for the same budget, grid and factories. Prices can change before payment. January deliveries can include older orders.') +
    (selected ? note('The local budget covers all investments. The power estimate per robot includes extra production. Negative spare power means existing uses already need more supply. Project costs use opening output prices.') : '') +
    note('Both runs use the same pace, taxes and other settings. A task may be technically possible before workplaces are ready. Actual work also needs delivered robots and power. The largest gap measures lost robot orders or deliveries this year.') +
    note('Pay is gross annual pay for employees.' + (selected ? '' : ' World UBI is the population-weighted median.') + ' ' + total) +
    fiscalChange(a, b) +
    '<div class="trial-actions"><button class="inline-action" id="switch-robots">Map the ' +
    (early ? 'usual path' : '2031 path') + '</button><button class="inline-action" id="download-robots">Download both runs ↓</button></div>');
}
