import { taskShares, countryRows } from '../model/outcomes';
import type { View } from './panel';
import { facts, fold, note, twh } from './panel-parts';
import { count, escapeHtml, money, pct, times } from './format';
import { gridOutput, type GridConstraint, type MetalConstraint, type RobotConstraint } from '../model/workshops';
import { leadTime } from '../model/construction';
import type { CountryYear, WorldYear } from '../model/types';
import { equipment, rooftopEquipment, sodiumCell } from '../data/equipment';
import { unitCost } from '../model/metal-mix';
import { usdPerTonne } from '../data/metals';

function metalPrices(w: WorldYear, substitution: number) {
  const prices = w.metals.map((q) => q.price);
  const perUnit = ([
    ['robots', 'Robot'], ['compute', 'Compute · kW'], ['storage', 'Lithium · kWh'], ['sodium', 'Sodium · kWh'],
    ['solar', 'Solar farm · kW'], ['rooftop', 'Rooftop · kW'], ['wind', 'Onshore · kW'], ['offshore', 'Offshore · kW'], ['geothermal', 'Geothermal · kW'], ['thermal', 'Gas · kW'], ['coalPlant', 'Coal · kW'],
  ] as const).map(([k, title]) => {
    const { kg, weights, cost } = k === 'sodium' ? sodiumCell : k === 'rooftop' ? rooftopEquipment : equipment[k];
    const factor = unitCost(weights, prices, substitution);
    const mass = (j: number) => (kg[j]! * w.design.intensity * (factor / prices[j]!) ** substitution)
      .toLocaleString('en-US', { maximumFractionDigits: 2 });
    return `<tr><th scope="row">${title}</th><td>${mass(1)}</td><td>${mass(2)}</td><td>${money(cost * factor * w.design.intensity)}</td></tr>`;
  }).join('');
  const values = w.metals.map((sale) => {
    const total = sale.ordinary + sale.equipment;
    const days = total > 0 ? (365 * sale.closingInventory / total).toFixed(1) : '—';
    return `<tr><th scope="row">${escapeHtml(sale.name)}</th><td>${times(sale.price)}</td>
      <td>${count(total)}</td><td>${days}</td><td>${pct(sale.equipment / total)}</td></tr>`;
  }).join('');
  return '<h4>Industrial metals</h4>' +
    '<table class="metal-prices" aria-label="Metal prices, tonnes sold, days of stock and share used in equipment">' +
    '<thead><tr><th>Metal</th><th>vs. 2026</th><th>Tonnes</th><th>Days</th><th>Builds</th></tr></thead>' +
    '<tbody>' + values + '</tbody></table>' +
    note('Tonnes sold include recycled material and releases from storage. Days show how long year-end stocks would last at this year’s sales rate. Builds shows the share of sales used for equipment.') +
    '<h4>Metals per new unit</h4>' +
    '<table class="metal-prices" aria-label="Aluminum, copper and cost of seven industrial metals per unit">' +
    '<thead><tr><th>Equipment</th><th>Al · kg</th><th>Cu · kg</th><th>Bill</th></tr></thead>' +
    '<tbody>' + perUnit + '</tbody></table>' +
    note('The bill covers all seven metals at current scenario prices. Equipment designs use more processing to save metal. The metal mix can also change when one material becomes expensive. The battery figure excludes lithium, which has a separate supply account.');
}

export const constraintLabel: Record<RobotConstraint | GridConstraint | MetalConstraint, string> = {
  capability: 'Capability', unprofitable: 'Return too low', power: 'Power to run equipment',
  finance: 'Funding', workshops: 'Workshop bids', fabrication_power: 'Power to build equipment',
  construction: 'Time to complete', demand: 'Demand met', adequate: 'Demand met',
  land_and_fuel: 'Sites & fuel', conventional: 'Conventional mines', recycling: 'Recovered scrap', ore_grade: 'Ore quality',
};

export function worldBuild(view: View) {
  const w = view.result.world[view.t]!;
  const tasks = taskShares(countryRows(view.result, null, view.t));
  const b = w.build, r = b.robots, g = b.grid, m = b.metals;
  return fold('limits', 'What limits production', facts([
    ['Robots', constraintLabel[r.constraint]], ['Extra grid capacity', constraintLabel[g.constraint]], ['Metal supply', constraintLabel[m.constraint]],
  ]) + note('Each label identifies the largest gap between stages this year. Completions include orders from earlier years.') +
    '<h4>New robots</h4>' + facts([
      ['Physical capability at frontier', pct(b.frontier, 1)],
      ['Within local capabilities', pct(tasks.physicalReady, 1)],
      ['Hands-on tasks done by robots', pct(tasks.physicalDone, 1)],
      ['Requested at quoted costs', count(r.desired)], ['Within local budgets', count(r.affordable)],
      ['With power to run', count(r.powered)], ['Bids sent to factories', count(r.bid)],
      ['Offered by factories', count(r.contracted)], ['Orders paid', count(r.ordered)], ['Ready next January', count(r.delivered)],
      ['Build cost at 2026 metal prices', money(w.robotCost)], ['Market price per robot', money(w.robotPrice)],
      ['Budgeted workshop premium', pct(b.auction.expected - 1, 1)],
      ['Workshop premium', pct(b.auction.multiplier - 1, 1)], ['Income from equipment premiums', money(b.rents)],
    ]) +
    '<h4>Extra firm energy per year</h4>' + facts([
      ['Wanted', twh(g.desired)], ['With sites & fuel', twh(g.sited)], ['Affordable bids', twh(g.bid)],
      ['Orders paid', twh(g.ordered)], ['Ready next January', twh(g.delivered)],
      ['Power reserved to build all equipment', twh(b.buildTwh)],
    ]) +
    '<h4>Metal at 2026 prices</h4>' + facts([
      ['Conventional extraction', money(m.primary)], ['Lower-grade ores', money(m.lowGrade)],
      ['Scrap recovered', money(m.recycled)], ['Mine proposals', money(m.desired)],
      ['Within local budgets', money(m.affordable)], ['With power to run', money(m.powered)],
      ['Capacity orders paid', money(m.orders)], ['Capacity ready next January', money(m.commissioned)],
      ['Expected price after expansion', times(m.forwardPrice)],
      ['Ordinary metal inputs vs. 2026', times(w.prices.mineral)],
      ['Equipment metal inputs vs. 2026', times(w.equipmentMetalPrice)],
      ['Metal per unit vs. original design', pct(w.design.intensity)],
      ['Extra processing per $1 of metal saved', w.design.intensity < 1 - 1e-8 ? times(w.design.rework / (1 - w.design.intensity)) : '—'],
    ]) + note('Extra output requires investment, electricity and materials. Higher bids attract existing workshops. Mine developers estimate future supply from past funding rates. The same labor rule shortens construction for mines, robot factories and power plants.') + metalPrices(w, view.result.params.metalMix.substitution));
}

export function countryBuild(view: View, row: CountryYear) {
  const { paid, completed, pending, robotLead, timeFactor } = row.projects;
  const w = view.result.world[view.t]!;
  const m = row.materials;
  const local = w.metals.map((x, j) => {
    const conventional = m.legacyTonnes[j]! * usdPerTonne[j]!;
    const expansion = m.mineLots.produced[j]!;
    const quantity = (conventional + expansion) / usdPerTonne[j]!;
    return { name: x.name, tonnes: quantity, price: x.price, receipts: quantity * x.usdPerTonne };
  }).filter((x) => x.tonnes > 0).sort((a, b) => b.receipts - a.receipts);
  const years = (x: number) => x.toFixed(1) + ' yr';
  return fold('projects', 'What’s being built', facts([
    ['Physical capability at frontier', pct(w.build.frontier, 1)], ['Physical tasks possible here', pct(row.physicalAdoption, 1)],
    ['Hands-on tasks done by robots', pct(row.physicalAutomated, 1)],
    ['Office tasks possible here', pct(row.cognitiveAdoption, 1)], ['Office tasks done by AI', pct(row.officeAutomated, 1)],
    ['All work done by machines', pct(row.displacement, 1)],
    ['Robot delivery time', years(robotLead)], ['New solar project', years(leadTime('solar', timeFactor, view.result.params))],
    ['New mine project', years(leadTime('mines', timeFactor, view.result.params))],
  ]) + '<h4>Robots</h4>' + facts([
    ['Installed today', count(row.robots)], ['Robot hours powered', pct(row.energy.machineUtilisation)],
    ['Earlier orders outstanding', count(pending.robots)],
    ['Requested at quoted costs', count(row.robotOrders.desired)], ['Within the budget', count(row.robotOrders.affordable)],
    ['With power to run', count(row.robotOrders.powered)], ['Bids sent to factories', count(row.robotOrders.bid)],
    ['Offered by factories', count(row.robotOrders.contracted)], ['New orders paid', count(paid.robots)],
    ['Ready next January', count(completed.robots)], ['World price per robot', money(w.robotPrice)],
  ]) + '<h4>Grid & industry</h4>' + facts([
    ['Grid orders', twh(gridOutput(paid))], ['Grid ready next January', twh(gridOutput(completed))],
    ['Deep geothermal ordered', twh(paid.geothermal)],
    ['Storage ready next January', count(completed.storage) + ' GWh'],
    ['Compute ready next January', count(completed.compute) + ' GW'], ['Mine capacity ready next January', money(completed.mines)],
  ]) + '<h4>Industrial metals at 2026 prices</h4>' + facts([
    ['Proposed mine expansion', money(row.materials.mineRequests)], ['Capacity orders paid', money(paid.mines)],
    ['Existing mines', money(row.materials.conventional)], ['New extraction', money(row.materials.secondary)],
    ['Recycled metal', money(row.materials.recovered)], ['Metal used for new projects', money(row.materials.equipmentUse)],
    ['Stored at the start of the year', money(m.warehouseOpen)], ['Stored at year-end', money(m.warehouseClose)],
    ['Power for extraction & recycling', twh(row.energy.demand.mining)],
  ]) + (local.length ? '<h4>Leading metals by output value</h4>' +
    facts(local.slice(0, 3).map((x) => [x.name, count(x.tonnes) + ' t · ' + times(x.price)])) +
    note('Tonnes mined and price relative to 2026. Existing sites respond to each metal’s price and use their own equipment. New mines reflect reserves and exploration potential.') : '') +
    note('Powered work speeds up the labor part of every project. Construction, testing and grid connections take time. New orders cannot earn income before they arrive.'));
}
