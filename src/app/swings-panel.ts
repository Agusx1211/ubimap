import { swings } from '../data/swings';
import { spans, stressPlan, type Replay, type StressPoint } from '../model/swings';
import type { Position } from '../model/investment';
import { money, pct } from './format';
import { amount, facts, fold, note } from './panel-parts';

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function date(d: number) {
  return months[d % 100 - 1] + ' ' + Math.floor(d / 100);
}

function plot(points: StressPoint[], peak: number, trough: number) {
  const values = points.flatMap((p) => [p.reference, p.balance]);
  const top = Math.max(...values);
  const bottom = Math.max(0, Math.min(...values) - top * 0.05);
  const x = (i: number) => +(52 + 251 * i / (points.length - 1)).toFixed(2);
  const y = (v: number) => +(110 - 97 * (v - bottom) / (top - bottom)).toFixed(2);
  const line = (k: 'reference' | 'balance') => points.map((p, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(p[k])).join('');
  const grid = [bottom, (top + bottom) / 2, top].map((v) =>
    '<path class="grid-line" d="M52 ' + y(v) + 'H303"/><text x="46" y="' + (y(v) + 3) + '" text-anchor="end">' +
    money(v) + '</text>').join('');
  const mid = Math.floor(points.length / 2);
  const marks = [0, mid, points.length - 1].map((i, j) =>
    '<text x="' + x(i) + '" y="127" text-anchor="' + ['start', 'middle', 'end'][j] + '">' + date(points[i]!.month) + '</text>').join('');
  const interval = trough === peak ? '' : '<rect x="' + x(peak) + '" y="8" width="' + (x(trough) - x(peak)) +
    '" height="102" fill="var(--negative)" opacity=".14"/>';
  return '<svg class="history-plot" viewBox="0 0 310 136" role="img" aria-label="Monthly balances with and without historical swings. Shading indicates the largest decline per share.">' +
    grid + interval + '<path class="estimate" d="' + line('reference') + '"/><path class="actual" d="' + line('balance') + '"/>' +
    marks + '</svg><div class="history-key"><span>Scenario</span><span>With swings</span></div>';
}

function download(points: StressPoint[], iso: string) {
  const csv = ['model_month,history_month,deposit_at_close,scenario_usd,replay_usd,decline_from_peak_per_unit',
    ...points.map(({ month, history, deposit, reference, balance, drawdown }, i) =>
      [month, history, i === 0 ? 0 : deposit, reference, balance, drawdown].join(','))].join('\r\n');
  return '<a class="inline-action" download="swings-' + iso + '-' + points[0]!.month + '-' + points.at(-1)!.month +
    '.csv" href="data:text/csv;charset=utf-8,' + encodeURIComponent(csv) + '">Save monthly values ↓</a>';
}

export function swingsPanel(positions: Position[], t: number, selection: Replay, iso: string | null, rates: boolean) {
  const wrap = (html: string) => fold('swings', 'How far could this fund fall?', html);
  const r = stressPlan(positions, t, swings, selection);
  if (r.phase === 'unfunded') return wrap(note('Choose a year after the first positive deposit to replay past market swings.'));
  const { opening, close, result, points, count, windows, episode } = r;
  const n = close.year - opening.year;
  const option = (v: string | number, label: string) =>
    '<option value="' + v + '"' + (v === episode ? ' selected' : '') + '>' + label + '</option>';
  const duration = spans.map((s) => '<option value="' + s + '"' + (s === selection.span ? ' selected' : '') +
    '>Last ' + (s === 1 ? 'year' : s + ' years') + '</option>').join('');
  const control = '<div class="swing-controls"><label>Period<select id="swing-span">' + duration +
    '</select></label><label>Replay<select id="swing-episode">' +
    option('drawdown', 'Biggest drop') + option('low', 'Lowest finish') + option('middle', 'Middle finish') +
    option('high', 'Highest finish') + '<optgroup label="Choose a start month">' +
    windows.map((x) => option(x.from, date(x.from))).join('') + '</optgroup></select></label></div>';
  const loss = result.loss > 0;
  const decline = loss ? date(points[result.peak]!.month) + ' – ' + date(points[result.trough]!.month) : 'No decline';
  const dateRange = date(result.from) + ' – ' + date(result.to);
  const actual = swings.worstDrop;
  return wrap(control + (n < selection.span ? note('The first deposit leaves ' + n + (n === 1 ? ' full year' : ' full years') + ' to replay.') : '') +
    '<p class="swing-summary"><strong>' + pct(-result.loss, 1) + '</strong> largest decline per share<br>' + decline + '</p>' +
    note('This example applies ' + dateRange + ' swings from a world stock fund to your reinvested balance.' +
      (iso ? ' It uses global swings as a proxy for this country.' : '')) +
    plot(points, result.peak, result.trough) +
    facts([
      ['Scenario in ' + close.year, amount(close.reinvested)], ['With these swings', amount(result.balance)],
      ['Deposited since purchase', amount(close.principal)],
    ]) +
    download(points, iso ?? 'world') +
    '<h4>Across ' + count + ' historical periods</h4>' + facts([
      ['Lowest closing balance', amount(r.low.balance)], ['Middle example', amount(r.middle.balance)],
      ['Highest closing balance', amount(r.high.balance)], ['Closed below deposits', r.belowDeposits + ' of ' + count],
    ]) +
    note('Periods overlap by all but one month. These examples give no odds or limits for future losses. The largest drop compares month-end values per share so a deposit cannot hide a fall.') +
    note('We remove the average growth of the iShares ACWI fund after inflation, then apply its remaining monthly swings to your scenario. Annual returns after fees are spread over 12 months. New deposits arrive at year-end.') +
    (rates ? note('Your scenario already includes a rate shock. Replaying a market episode on top can count part of the same event twice.') : '') +
    note('The historical fund’s largest real month-end decline was ' + pct(actual.loss, 1) + ' from ' + date(actual.from) + ' to ' + date(actual.to) + '.') +
    '<p class="sources"><a target="_blank" rel="noopener" href="' + swings.url + '">iShares ACWI · Mar 2008 – Dec 2025 ↗</a> · ' +
    '<a target="_blank" rel="noopener" href="https://fred.stlouisfed.org/series/CPIAUCNS">US inflation ↗</a></p>');
}

