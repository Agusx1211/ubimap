import type { CountryInput, CountryYear } from '../model/types';
import type { EarningsBands } from '../model/pay-bands';
import { personalRate } from '../model/payroll';
import { earningsSurvey, spreadCoverage, spreadTest } from '../data/dispersion';
import { amount, facts, fold, note } from './panel-parts';
import { escapeHtml, money, times } from './format';

const names = { all: 'All employees', office: 'Office', physical: 'Hands-on' };
type Field = keyof EarningsBands;

function evidence(c?: CountryInput) {
  if (!c) return 'World pay combines the earnings of employees across all 102 economies in 2026 US purchasing power. A high-paying country with few employees has less influence on the median than a large one.';
  const { observed, decile } = earningsSurvey(c.iso3);
  if (observed?.groups) {
    return 'ILOSTAT ' + observed.year + ' · We estimate pay at different levels from earnings and inequality in nine occupations.' +
      (observed.counts !== observed.source ? ' Employee counts come from a different survey in the same year.' : '') +
      (observed.year < 2019 ? ' This distribution is more than seven years old.' : '');
  }
  if (observed) return 'ILOSTAT ' + observed.year + ' · Only a national distribution is available here. The split between fields is estimated from the number of workers and their relative pay.';
  if (decile) return 'OECD ' + decile.year + ' · The spread uses full-time earnings at the 10th, 50th and 90th percentiles. Part-time work can make the actual range wider.';
  return 'No matched local earnings distribution. We use the typical pay spread from ' + spreadCoverage + ' economies with recent occupation surveys.';
}

export function distributionPanel(bands: EarningsBands, field: Field, c?: CountryInput, row?: CountryYear, opened = false) {
  const x = bands[field];
  const order = ['all', 'office', 'physical'] as const;
  const scale = Math.max(...order.map(k => bands[k].p90), 1);
  const position = (v: number) => (v / scale * 100).toFixed(4) + '%';
  const ranges = order.map(k => {
    const b = bands[k];
    const label = names[k] + ' pay from the 10th to 90th percentile, median ' + amount(b.median);
    return '<div class="wage-row" role="img" aria-label="' + escapeHtml(label) + '">' +
      '<div><b>' + names[k] + '</b><span>' + money(b.p10) + ' – ' + money(b.p90) + '</span></div>' +
      '<div class="wage-scale"><i style="left:' + position(b.p10) + ';width:' + position(b.p90 - b.p10) +
      '"></i><b style="left:' + position(b.median) + '"></b></div></div>';
  }).join('');
  const table = '<table class="metal-prices wage-table"><thead><tr><th>Annual pay</th><th>10th</th><th>Median</th><th>90th</th></tr></thead><tbody>' +
    order.map(k => '<tr><th scope="row">' + names[k] + '</th>' + (['p10', 'median', 'p90'] as const).map(f =>
      '<td>' + money(bands[k][f]) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
  let paycheck = '';
  if (c && row) {
    const { taxation } = c.pay;
    const rate = taxation ? personalRate(x.median / row.salary.mean, taxation) : row.ordinaryTax;
    const net = x.median * (1 - rate) / 12;
    paycheck = '<h4>A worker at this median · per month</h4>' + facts([
      ['Before tax', amount(x.median / 12)], ['After deductions', amount(net)],
      ['With one UBI payment', amount(net + row.ubiPerPerson / 12)],
    ]) + note(taxation ? 'Deductions use the single employee rate at this gross pay.' : 'Deductions use a blended estimate that includes indirect taxes.');
  }
  return fold('pay-spread', 'Pay at different levels',
    note('Half of employees earn less than the median. The bar covers the middle 80% of gross annual pay. The dot is the median.') +
    ranges + table + '<h4>' + names[field] + '</h4>' + facts([
      ['Median per year', amount(x.median)], ['90th vs. 10th percentile', x.p10 > 0 ? times(x.p90 / x.p10) : '—'],
      ['Earnings Gini', x.gini.toFixed(3)],
    ]) + note('A Gini of zero means equal earnings. It rises toward one as earnings concentrate. These figures exclude people without a paid job.') +
    paycheck + note(evidence(c)) +
    note('The pay range within each field scales with average pay in that field. As people switch jobs, both the gap between fields and the share in each can change.') +
    '<p class="sources"><a target="_blank" rel="noopener" href="https://ilostat.ilo.org/topics/wages/">ILOSTAT earnings ↗</a> · ' +
    '<a target="_blank" rel="noopener" href="https://data-explorer.oecd.org/s/1v6">OECD deciles ↗</a></p>', opened);
}

export function spreadHistory() {
  const { combined: test, afterFive, unchanged } = spreadTest;
  return fold('pay-spread-check', 'How well does the median hold up?',
    note('We combined reported pay in nine occupations and compared the estimate with national surveys over 2020–25. The gap in median pay as a share of the mean averaged ' +
      test.medianRatio.toFixed(2) + ' percentage points across ' + test.observations + ' surveys.') +
    '<h4>Keeping each field’s pay spread for five years</h4>' +
    facts([
      ['Five-year comparisons', afterFive.observations + ' in ' + spreadTest.countries + ' economies'],
      ['Mean error · median / mean', afterFive.medianRatio.toFixed(2) + ' points'],
      ['Holding the national ratio fixed', unchanged.medianRatio.toFixed(2) + ' points'],
    ]) + note('This uses the actual later job mix and average pay in both fields. The error is the average absolute gap in percentage points. The check cannot tell us how either field’s wages or staffing will change under automation.'));
}

