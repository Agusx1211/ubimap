import { growthHistory, growthRecord, typicalPath, type GrowthRecord } from '../data/growth';
import type { CountryInput } from '../model/types';
import { facts, fold, note } from './panel-parts';
import { pct } from './format';

type Path = NonNullable<GrowthRecord['decade']>;

/** Index both curves to the same origin. Leave gaps in a series when
 * observations are unavailable instead of connecting across missing years. */
function chart({ projected, observed }: Path) {
  const values = [...projected, ...observed].filter((q) => q !== null);
  const low = Math.floor(Math.min(...values) * 20 - 0.1) / 20;
  const high = Math.ceil(Math.max(...values) * 20 + 0.1) / 20;
  const x = (t: number) => 35 + 26 * t;
  const y = (v: number) => 13 + 80 * (high - v) / (high - low);
  const line = (row: (number | null)[]) => row.map((v, t) =>
    v === null ? '' : (t === 0 || !row[t - 1] ? 'M' : 'L') + x(t) + ' ' + y(v).toFixed(2)).join(' ');
  const level = (v: number) => `<path class="grid-line" d="M35 ${y(v)}H295"/>
    <text x="29" y="${y(v) + 3}" text-anchor="end">${Math.round(100 * v)}</text>`;
  const ticks = [high, ...(y(1) - 13 >= 12 && 93 - y(1) >= 12 ? [1] : []), low];
  const last = observed[10]!;
  return `<svg class="history-plot" viewBox="0 0 310 120" role="img"
    aria-label="2015 equals 100. In 2025 the model projected ${(projected[10]! * 100).toFixed(1)} and the observed index was ${(last * 100).toFixed(1)}.">
    ${ticks.map(level).join('')}
    ${[0, 5, 10].map((t) => `<text x="${x(t)}" y="112" text-anchor="middle">${2015 + t}</text>`).join('')}
    <path d="${line(projected)}" class="estimate"/>
    <path d="${line(observed)}" class="actual"/>
    <circle cx="295" cy="${y(last)}" r="3" fill="var(--accent)"/>
  </svg>
  <div class="history-key"><span>Projection from 2015</span><span>Observed</span></div>`;
}

export function growthPanel(country?: CountryInput) {
  const record = country ? growthRecord(country.iso3) : undefined;
  const path = country ? record?.decade : typicalPath;
  const { early, late, decade } = growthHistory;
  const test = decade.fitted;
  const local = country && country.ordinaryGrowth !== undefined ? facts([
    ['Starting annual growth assumption', pct(Math.expm1(country.ordinaryGrowth), 2)],
  ]) + note(record ? `Based on the five years to ${record.year}. The model estimates how much of that trend is likely to persist.` :
    'Recent working-age output data is missing. This estimate uses GDP growth adjusted for population change.') : '';
  const shown = path ? chart(path) + facts([
    ['Projected change, 2015–25', pct(path.projected[10]! - 1, 1)],
    ['Observed change, 2015–25', pct(path.observed[10]! - 1, 1)],
  ]) : note('A full decade of comparable data is missing for this economy.');
  return fold('growth-history', 'How well did growth estimates hold up?',
    note('This checks the starting assumption for real output per working-age adult. It cannot test future AI, robots, UBI, wages or investment returns.') +
    local + `<h4>${country ? 'Real output per working-age adult' : 'Median across ' + test.count + ' economies'}</h4>` +
    shown + '<h4>Typical forecast error</h4>' + facts([
      ['2015 to 2020', pct(early.fitted.medianGap, 1)], ['2020 to 2025', pct(late.fitted.medianGap, 1)],
      ['2015 to 2025', pct(test.medianGap, 1)], ['Within 10% after ten years', test.withinTen + ' of ' + test.count],
    ]) + note('Half of the forecasts missed by less than the percentage shown. Each error compares a projection with the later observation in that economy. The calculation uses revised World Bank data and a formula fitted only through 2015.') +
    '<p class="note"><a href="https://data.worldbank.org/indicator/NY.GDP.MKTP.KD" target="_blank" rel="noopener">Real GDP ↗</a> · <a href="https://data.worldbank.org/indicator/SP.POP.1564.TO" target="_blank" rel="noopener">Population aged 15–64 ↗</a></p>');
}
