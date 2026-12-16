import { wageTests } from '../data/wage-tests';
import type { CountryInput } from '../model/types';
import { facts, fold, note } from './panel-parts';
import { pct } from './format';
import type { Metric } from './scale';

export function payHistory(metric: Metric, country?: CountryInput) {
  const role = metric === 'physical' || metric === 'office' ? metric : 'mean';
  const label = { office: 'Office pay', physical: 'Hands-on pay', mean: 'Average pay' }[role];
  const { early, late, pooled, rows } = wageTests[role];
  const score = pooled.projection;
  const local = rows.filter((x) => x.iso === country?.iso3);
  const localErrors = local.map(({ iso, from, to, projected, actual }) =>
    `<h4>${iso} · ${from}–${to}</h4>` + facts([
      ['Projected change', pct(projected - 1, 1)],
      ['Reported change after inflation', pct(actual - 1, 1)],
      ['Size of the miss', pct(Math.abs(projected / actual - 1), 1)],
    ])).join('') || (country ? note('No comparable survey spans a full test period here.') : '');
  const errors = (r: typeof pooled) => [r.projection, r.flat].map((x) => x.mean.toFixed(2)).join(' / ');
  const verdict = (r: typeof pooled) => r.projection.mean < r.flat.mean ? 'The growth estimate' : 'Flat pay';
  const conclusion = verdict(early) === verdict(late) ? verdict(early) + ' had smaller errors in both periods.' :
    verdict(early) + ' did better in 2015–19. ' + verdict(late) + ' did better in 2020–24.';
  return fold('wage-history', 'How well did pay estimates hold up?',
    note(`${label} · This checks what happens if real pay follows ordinary growth for four years. It cannot test AI displacement, taxes or future UBI.`) +
    localErrors + '<h4>Across comparable surveys</h4>' + facts([
      ['Median error', pct(score.medianGap, 1)],
      ['Within 10% of reported pay', score.withinTen + ' of ' + score.count],
      ['Economies in the two tests', early.projection.count + ' and ' + late.projection.count],
    ]) + '<h4>Forecast error · growth / flat pay</h4>' + facts([
      ['2015–19', errors(early)], ['2020–24', errors(late)], ['Both periods', errors(pooled)],
    ]) + note(conclusion + ' Lower scores mean smaller misses. Each score is the average absolute gap on a log scale, multiplied by 100. Flat pay holds purchasing power constant.') +
    note('The formula was fitted through 2015. We compare earnings from the same survey, adjusted for local inflation. A country can appear in both periods. Changing a scenario leaves this historical check unchanged.') +
    '<p class="sources"><a target="_blank" rel="noopener" href="https://ilostat.ilo.org/data/bulk/">ILOSTAT ↗</a> · <a target="_blank" rel="noopener" href="https://data.worldbank.org/indicator/FP.CPI.TOTL">Consumer prices ↗</a></p>');
}
