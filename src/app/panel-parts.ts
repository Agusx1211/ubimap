import { FIRST_YEAR, LAST_YEAR } from '../model/horizon';
import { lumpSum, type Investment } from '../model/investment';
import type { CountryInput } from '../model/types';
import { count, degrees, escapeHtml as esc, money } from './format';
import type { View } from './panel';
import { colorFor, isUbi, METRICS, metricValue } from './scale';

export const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
export const facts = (pairs: [string, string][]) =>
  `<dl class="facts">${pairs.map(([label, value]) => `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`).join('')}</dl>`;
export const fold = (id: string, title: string, body: string, opened = false) =>
  `<details data-section="${id}"${opened ? ' open' : ''}><summary>${esc(title)}</summary><div class="detail">${body}</div></details>`;
export const note = (text: string) => `<p class="note">${esc(text)}</p>`;
export const twh = (v: number) => `${v < 10 ? v.toFixed(1) : count(v)} TWh`;
export const tiles = (pairs: [string, string][]) =>
  `<div class="tiles">${pairs.map(([k, v]) => `<div><strong>${esc(v)}</strong><span>${esc(k)}</span></div>`).join('')}</div>`;
export const amount = (x: number) => Math.abs(x) >= 1e7 ? money(x) : x.toLocaleString('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 0, minimumFractionDigits: 0,
});
export function principal({ investment, schedule = lumpSum }: Investment) {
  const { buy, feeBps, annual } = schedule;
  const years = Array.from({ length: LAST_YEAR - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i);
  const fee = (feeBps / 100).toFixed(2);
  return `<form id="fund-editor">
    <div class="principal">
      <label for="buy-year">Buy in <select id="buy-year" name="buy">${years.map((y) =>
        `<option value="${y}"${y === buy ? ' selected' : ''}>${y}</option>`).join('')}</select></label>
      <div><span>$</span>
      <input id="investment" inputmode="numeric" required maxlength="16" value="${investment.toLocaleString('en-US')}" aria-label="Initial purchase in 2026 US dollars"/>
      <button title="Update investment" aria-label="Update investment">↵</button></div>
    </div>
    <details class="deposits" data-section="deposits"><summary>${annual || feeBps ?
      'Add ' + money(annual) + '/yr · ' + fee + '% fee' : 'Annual deposits & fund fees'}</summary>
      <div class="plan-controls"><label>Added each year ($)
        <input id="yearly-add" inputmode="numeric" required maxlength="16" value="${annual.toLocaleString('en-US')}"/></label>
        <label>Annual fee (%)
        <input id="annual-fee" type="number" inputmode="decimal" min="0" max="99.99" step="0.01" required value="${fee}"/></label>
      </div>
      <div class="plan-actions"><button type="button" id="clear-deposits">Reset plan</button>
        <button type="submit">Update plan</button></div>
      ${note('Deposits use 2026 US dollars. Annual deposits arrive at the end of each later year, after that year’s distribution. The fee applies to the opening balance.')}
    </details></form>`;
}
export const marker = (year: number) => `<span class="year-badge">${year}</span>`;
export function horizonNote(view: View) {
  const w = view.result.world[view.t]!;
  const local = view.selected ? rowOf(view, view.selected).heat.ambient : 0;
  // This communication threshold does not enter the numerical model.
  if (Math.max(local, w.warmingSinceStart) >= 4) {
    const place = w.warmingSinceStart >= 4 ? 'globally' : 'here';
    const value = w.warmingSinceStart >= 4 ? w.warmingSinceStart : local;
    return `<p class="long-run"><strong>Extreme heat scenario</strong> · ${degrees(value)} warmer ${place} than in 2026. Population, health and economic estimates are especially uncertain.</p>`;
  }
  return w.year > 2050 ? '<p class="long-run">Long-range scenario · highly sensitive to assumptions</p>' : '';
}
export const rowOf = (view: View, iso: string) => view.result.countries[iso]![view.t]!;
export const hero = (label: string, value: string, unit: string, sub: string) =>
  `<div class="hero"><p>${label}</p><div><strong>${value}</strong> <span>${unit}</span></div><small>${sub}</small></div>`;

export function comparison(view: View, c: CountryInput) {
  const { result } = view;
  return `<label class="compare">Compare with<select id="compare"><option value="">Select a country</option>${result.inputs.filter((x) => x.iso3 !== c.iso3)
    .sort((a, b) => a.name.localeCompare(b.name)).map((x) =>
      `<option value="${x.iso3}" ${view.compare === x.iso3 ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`;
}

export function rankingTable(view: View) {
  const { result, metric } = view;
  const ranked = result.inputs.map((c) => ({ c, value: metricValue(metric, rowOf(view, c.iso3), c, view, result, view.summaries[view.pace]) }))
    .sort((a, b) => (metric === 'jobs' ? a.value - b.value : b.value - a.value) || a.c.name.localeCompare(b.c.name));
  const ranking = ranked.map(({ c, value }, i) => {
    const color = isUbi(metric) && !value ? 'var(--hatch-base)' : colorFor(metric, value, view.ticks);
    return `<button class="rank-row" data-iso3="${c.iso3}"><span>${i + 1}</span><i style="background:${color}"></i><span>${esc(c.name)}</span><b>${METRICS[metric].format(value)}</b></button>`;
  });
  return `<div class="ranking"><div class="detail-head"><h3>${esc(METRICS[metric].label)} by country</h3><span>${ranked.length} economies</span></div>` +
    ranking.slice(0, 5).join('') +
    `<details class="all-ranks" data-section="ranks"><summary>All ${ranked.length} economies</summary>${ranking.slice(5).join('')}</details></div>`;
}
