import { depositEvidence, depositProfiles } from '../data/deposits';
import { mineResponse } from '../data/mine-capacity';
import { usdPerTonne } from '../data/metals';
import type { CountryInput, CountryYear, WorldYear } from '../model/types';
import { lineTonnes } from '../model/line-metals';
import { metalUses, type MetalUse } from '../model/metal-mix';
import { stackedBar } from './charts';
import { metalId } from './navigation';
import { count, escapeHtml, money, pct, times } from './format';
import { facts, fold, note } from './panel-parts';

const tonnes = (q: number) => q < 0.5 && q > 0 ? '&lt;1' : count(q);

const uses: Record<MetalUse, [string, string]> = {
  solar: ['Local solar farms', '#ddb65f'], rooftop: ['Rooftop solar', '#ab6e17'], remoteSolar: ['Remote solar', '#eb905c'], transmission: ['Power lines & terminals', '#8260ac'],
  wind: ['Wind', '#4196cd'], stations: ['Other power plants', '#77b9d1'],
  storage: ['Batteries', '#47ac91'], robots: ['Robots', '#9884d3'],
  compute: ['Computing', '#db769e'], processing: ['Processing & upgrades', '#8e9ca9'],
};

function worldUse(w: WorldYear, metal: number) {
  const q = w.metals[metal]!;
  const options = w.metals.map(({ name }, j) =>
    '<option value="' + metalId(name) + '"' + (j === metal ? ' selected' : '') + '>' + escapeHtml(name) + '</option>').join('');
  const parts = metalUses.map((key) => {
    const [label, color] = uses[key];
    const value = q.equipmentByUse[key];
    return { label, color, value, display: (value > 0 && value < 0.5 ? '<1' : count(value)) + ' t' };
  }).sort((a, b) => b.value - a.value);
  const title = '<div class="detail-head metal-use"><label for="mine-metal">World equipment use</label>' +
    '<select id="mine-metal">' + options + '</select></div>';
  return title + facts([
    ['New equipment', tonnes(q.equipment) + ' t'], ['Other goods', tonnes(q.ordinary) + ' t'],
  ]) + (q.equipment > 0 ? stackedBar(parts) +
    note('Percentages split the metal used in new equipment worldwide. Remote solar covers panels. The lines include overhead conductors, towers, subsea cables and converter transformers. Processing includes mines, fuel, food and energy upgrades.') : note('No orders for this metal this year.'));
}

function development(rows: CountryYear[], j: number, c?: CountryInput, countries?: CountryInput[]) {
  const deposit = depositProfiles[j]!;
  const known = c ? deposit.known[c.iso3] : deposit.world;
  const amount = (x: number) => (x > 0 && x < 0.5 ? '<1' : count(x)) + ' t';
  const unit = usdPerTonne[j]!;
  const mass = (k: keyof CountryYear['materials']['mineLots']) =>
    rows.reduce((s, row) => s + row.materials.mineLots[k][j]!, 0) / unit;
  const paid = mass('paid'), proposed = mass('proposed'), active = mass('active');
  const reserve = known ? amount(known) + (deposit.lower && !c ? '+' : '') : 'Grouped estimate';
  const years = (deposit.lower ? '>' : '') + deposit.years.toFixed(1) + ' yr';
  const site = c ? deposit.opportunity[c.iso3] : undefined;
  const basis = j === 1 ? 'dry bauxite' : j === 0 ? 'iron content' : 'metal content';
  const provenance = c && !known
    ? 'USGS reports other countries together. The model splits that group using recent mine output and land area. The estimate does not confirm a deposit here.'
    : 'USGS reserves reflect what could be mined economically at the time. The ratio uses 2025 world output. Prices, discoveries and costs can all change the available supply.';
  const leaders = countries?.map((country, i) => ({ country, orders: rows[i]!.materials.mineLots.paid[j]! / unit }))
    .filter(x => x.orders > 0).sort((a, b) => b.orders - a.orders).slice(0, 5) ?? [];
  const ranking = leaders.length ? '<h4>Largest orders for new capacity</h4>' + leaders.map(({ country, orders }, i) =>
    '<button type="button" class="rank-row" data-iso3="' + country.iso3 + '" data-open-section="mine-output"><span>' + (i + 1) +
    '</span><i style="background:var(--accent)"></i><span>' + escapeHtml(country.name) + '</span><b>' +
    tonnes(orders) + ' t/yr</b></button>').join('') : '';
  return '<h4>' + escapeHtml(deposit.metal) + ' at new sites</h4>' + facts([
    ['Annual capacity requested', amount(proposed) + '/yr'], ['New orders paid', amount(paid) + '/yr'],
    ['Funded share of requests', proposed > 0 ? pct(paid / proposed, 1) : '—'],
    ['Earlier orders still being built', amount(mass('pending')) + '/yr'],
    ['Ready next January', amount(mass('completed')) + '/yr'],
    ['Installed at start of year', amount(active) + '/yr'], ['Produced this year', amount(mass('produced'))],
  ]) + note('Investors compete for the same funding across metals. Each order needs machinery and a power connection. Once paid for, the project keeps its original metal even if prices change.') +
    ranking + '<h4>Where can it be mined?</h4>' + facts([
      ['2025 reserves · ' + basis, reserve], ['World reserves ÷ output', years],
      ...(site === undefined ? [] : [['Local share of deposits', pct(site, 2)] as [string, string]]),
    ]) + note(provenance + (j === 1 ? ' Reserve figures use bauxite. Annual production above counts refined aluminium.' : '')) +
    (!c ? note('To test locations without separate figures, the model hid one metal at a time across ' +
      depositEvidence.observations + ' reported locations. Matching their known shares would require moving ' +
      depositEvidence.heldOut.toFixed(1) + '% of the estimate on average. Smaller sites may differ more.') : '');
}

export function minesPanel(w: WorldYear, rows: CountryYear[], c?: CountryInput, metal = 2, countries?: CountryInput[]) {
  const total = (f: (r: CountryYear) => number) => rows.reduce((s, row) => s + f(row), 0);
  const addedCopper = total((r) => r.materials.inherited.copper);
  const addedLithium = total((r) => r.materials.inherited.lithium);
  const completed = total((r) => r.materials.inherited.book);
  const metalRows = w.metals.map((q, j) => {
    const capacity = total((r) => r.materials.capacityTonnes[j]!);
    const primary = total((r) => r.materials.legacyTonnes[j]!);
    const expansion = total(r => r.materials.mineLots.produced[j]!) / usdPerTonne[j]!;
    return '<tr><th scope="row">' + escapeHtml(q.name) + '</th><td>' + tonnes(capacity) +
      '</td><td>' + tonnes(primary) + '</td><td>' + tonnes(expansion) + '</td><td>' + money(q.usdPerTonne) + '</td></tr>';
  }).join('');
  const table = '<table class="metal-prices" aria-label="Existing capacity, existing and new output in tonnes, price per tonne">' +
    '<thead><tr><th>Metal</th><th>Capacity</th><th>Output</th><th>New sites</th><th>$/t</th></tr></thead>' +
    '<tbody>' + metalRows + '</tbody></table>';
  const power = total((r) => r.materials.conventionalTwh);
  const potential = total((r) => r.materials.conventionalCapacity);
  const utilization = potential > 0 ? pct(total((r) => r.materials.conventional) / potential, 1) : '—';
  const full = total((r) => r.materials.capacityTonnes[metal]!);
  const scheduled = total((r) => r.materials.scheduledTonnes[metal]!);
  const produced = total((r) => r.materials.legacyTonnes[metal]!);
  const shortfall = full > 0 ? '<h4>' + escapeHtml(w.metals[metal]!.name) + ' at existing sites</h4>' + facts([
    ['Capacity left unscheduled', tonnes(Math.max(0, full - scheduled)) + ' t'],
    ['Planned output', tonnes(scheduled) + ' t'],
    ['Lost to power shortages', tonnes(Math.max(0, scheduled - produced)) + ' t'],
    ['Produced', tonnes(produced) + ' t'],
  ]) : '';
  const circuits = {
    mw: total(r => r.energy.lineOrders.mw),
    overlandMwKm: total(r => r.energy.lineOrders.overlandMwKm),
    subseaMwKm: total(r => r.energy.lineOrders.subseaMwKm),
  };
  const wire = lineTonnes(circuits);
  const links = circuits.mw > 0 ? '<h4>New long-distance lines ordered</h4>' + facts([
    ['Capacity at the source', count(circuits.mw) + ' MW'],
    ['Mean overhead distance', count(circuits.overlandMwKm / circuits.mw) + ' km'],
    ['Mean undersea distance', count(circuits.subseaMwKm / circuits.mw) + ' km'],
    ['Steel', tonnes(wire.steel) + ' t'], ['Aluminium', tonnes(wire.aluminium) + ' t'],
    ['Copper', tonnes(wire.copper) + ' t'], ['Lead', tonnes(wire.lead) + ' t'],
  ]) + note('Distances are weighted by capacity. Every buyer pays for the line and transformers at both ends. New connections take time before they can carry power.') : '';
  const pipeline = w.year <= 2030 || completed > 0 ? '<h4>Earlier projects due next January</h4>' + facts([
    ['Copper capacity', tonnes(addedCopper) + ' t/yr'], ['Lithium capacity', tonnes(addedLithium) + ' t/yr'],
    ['Previously funded work', money(completed)],
  ]) + note('These are estimates from USGS production capacity outlooks, allocated to existing producers. Actual opening dates and locations may differ.') : '';
  const x = mineResponse.test;
  return fold('mine-output', 'Mines & smelters',
    '<h4>Annual production in tonnes</h4>' + table +
    note('Capacity and output refer to existing operations, including earlier projects. New sites show tonnes from later investment. Prices are world estimates in 2026 dollars.') + facts([
      ['Existing capacity in use', utilization], ['Electricity at existing sites', count(power) + ' TWh'],
    ]) + worldUse(w, metal) + shortfall + development(rows, metal, c, countries) + links +
    '<h4>World metal prices vs. 2026</h4>' + facts([
      ['Before allocating electricity', times(w.build.metals.operatingPrice)],
      ['Price used to bid for power', times(w.build.metals.powerBidPrice)],
      ['Final price of the same basket', times(w.prices.mineral)],
    ]) + note('Mines and recyclers bid for electricity based on available supply and repeat orders. Higher bids can buy hours from other users. New orders and final budgets can still change metal prices.') + pipeline +
    '<h4>How quickly can idle sites restart?</h4>' +
    note('Output responds to each metal’s price. Available equipment, electricity and ore quality limit how much a site can deliver. Other producers need to finance and build new capacity.') +
    note('The price response is uncertain. Across ' + x.fitted.count + ' one-year tests over 2010–24, world production errors averaged ' +
      x.fitted.mean.toFixed(2) + ' log points with prices and ' + x.trend.mean.toFixed(2) + ' with the trend alone. Lower is better.') +
    '<button type="button" class="inline-action" data-build-settings>Change mining assumptions</button>' +
    '<div class="sources"><a target="_blank" rel="noopener" href="https://doi.org/10.5066/P1WKQ63T">USGS reserves ↗</a> · ' +
    '<a target="_blank" rel="noopener" href="https://pubs.usgs.gov/publication/sir20265081">USGS outlook ↗</a> · ' +
    '<a target="_blank" rel="noopener" href="https://www.bgs.ac.uk/mineralsuk/statistics/world-mineral-statistics/world-mineral-statistics-data-download/">BGS history ↗</a></div>');
}
