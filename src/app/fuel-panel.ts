import type { CountryYear, WorldYear } from '../model/types';
import { fuels, type Fuel } from '../data/fuels';
import { count, money, pct } from './format';
import { facts, fold, note, twh } from './panel-parts';

const names = { oil: 'Oil', gas: 'Natural gas', coal: 'Coal' };
const volume = (v: number) => v > 1e-8 && v < 1 ? '&lt;1' : count(v);

/** Quantities and values refer to the same period. Projects and reserves
 * are separate stocks, so neither is counted as a current sale. */
export function fuelPanel(w: WorldYear, rows: CountryYear[], local = false) {
  const x = local ? rows[0]!.fuels : w.fuels;
  const total = (f: (k: Fuel) => number) => fuels.reduce((s, k) => s + f(k), 0);
  const production = total((k) => x[k].extracted);
  const sales = total((k) => x[k].revenue);
  const spending = total((k) => x[k].purchases);
  const delivered = total((k) => x[k].used);
  const grid = rows.reduce((s, row) => s + row.energy.supply.fossil + row.energy.supply.existingClean +
    row.energy.supply.solar + row.energy.supply.remote + row.energy.supply.wind + row.energy.supply.imported + row.energy.supply.fusion + row.energy.supply.geothermal, 0);
  const drilling = (k: Fuel) => rows.reduce((s, r) => s + r.projects.paid[k], 0);
  const flows = fuels.map((k) => {
    const row = x[k], price = w.fuels[k].usdPerMwh;
    return `<tr><th scope="row">${names[k]}</th><td>${volume(row.extracted)}</td><td>${volume(row.used)}</td><td>${price > 0 ? money(price) : '—'}</td></tr>`;
  }).join('');
  const resources = fuels.map((k) => {
    const row = x[k];
    const years = row.extracted > 0 ? row.reserves / row.extracted : 0;
    return `<tr><th scope="row">${names[k]}</th><td>${volume(Math.min(row.capacity, row.reserves))}</td><td>${years > 0 ? count(years) + ' yr' : '—'}</td><td>${money(drilling(k))}</td></tr>`;
  }).join('');
  return fold('fuels', 'Oil, gas & coal', facts([
    ['Fossil energy supplied', twh(delivered)], ['Share of energy used', grid ? pct(delivered / grid, 1) : '—'],
    ['Fuel extracted', twh(production)], ['Fuel sold', money(sales)],
    ...(local ? [['Net fuel exports', money(sales - spending)] as [string, string]] : []),
  ]) + '<h4>Extraction and use · TWh</h4>' +
    '<table class="metal-prices" aria-label="Fossil energy volumes and world fuel prices"><thead><tr><th>Fuel</th><th>Produced</th><th>Used</th><th>$/MWh</th></tr></thead><tbody>' +
    flows + '</tbody></table>' + note('Volumes express the work this fuel could do in electricity equivalents. The price covers fuel alone, before power plant costs.') +
    '<h4>Wells and mines</h4><table class="metal-prices" aria-label="Annual extraction capacity, years of reserves and capital committed"><thead><tr><th>Fuel</th><th>TWh/yr</th><th>Reserves</th><th>Projects</th></tr></thead><tbody>' +
    resources + '</tbody></table>' +
    note('Reserves show years left at this year’s extraction rate. Projects show new equipment at fixed 2026 costs. Completed wells and mines can replenish capacity and develop additional resources. Extraction falls as equipment wears out.') +
    '<p class="sources"><a target="_blank" rel="noopener" href="https://doi.org/10.25928/es-2025-tab">BGR Energiedaten ↗</a> · <a target="_blank" rel="noopener" href="https://www.eia.gov/international/data/">US EIA ↗</a></p>');
}
