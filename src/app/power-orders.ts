import type { CountryYear } from '../model/types';
import { loads, type Booking } from '../model/power-dates';
import { gridOutput } from '../model/workshops';
import { facts, fold, note, twh } from './panel-parts';
import { pct } from './format';

const labels = {
  compute: 'Data centers', robots: 'Robots', food: 'Synthetic food', mines: 'Metal mines', lithium: 'Lithium',
};
const sources = [
  ['spare', 'Spare connections', 'var(--line)'],
  ['leased', 'Outbid other factories', 'var(--s-automation)'],
  ['earlier', 'Plants already under construction', 'var(--reference)'],
  ['ordered', 'New power projects', '#b69b4c'],
  ['exposed', 'No supply secured', 'var(--negative)'],
] as const;

const duration = (x: number) => x > 0 && x < 1 / 12 ? '<1 mo' : Math.round(12 * x) + ' mo';

/** Reconcile each project's annual load with its expected source. Wait
 * times weight physical units of the same kind, never dollars or energy. */
export function powerOrders(rows: CountryYear[]) {
  const values = loads.map(k => {
    const total = (f: keyof Booking) => rows.reduce((s, x) => s + x.projects.connections[k][f], 0);
    const units = rows.reduce((s, x) => s + x.projects.paid[k], 0);
    const lead = rows.reduce((s, x) => s + x.projects.paid[k] * x.projects.connections[k].wait, 0);
    return { k, need: total('need'), total, wait: units ? lead / units : 0 };
  });
  const need = values.reduce((s, x) => s + x.need, 0);
  const title = 'Power for new equipment';
  const grid = (key: keyof CountryYear['energy']['gridOrders']) =>
    rows.reduce((s, row) => s + row.energy.gridOrders[key], 0);
  const auction = '<h4>Grid expansion this year</h4>' + facts([
    ['Sites and lines available to order', twh(grid('requested'))],
    ['Affordable at planning prices', twh(grid('creditOnly'))],
    ['Expected after initial bids', twh(grid('expected'))],
    ['Actually ordered', twh(rows.reduce((s, r) => s + gridOutput(r.projects.paid), 0))],
  ]) + note('Each amount is annual output once built. Buyers check workshop space, metal supplies and credit before ordering. Prices and financing can still change at settlement.');
  if (!(need > 0)) return fold('power-orders', title, note('No new equipment orders requiring grid power in this year.') + auction);
  const parts = sources.map(([id, name, color]) => {
    const energy = values.reduce((s, row) => s + row.total(id), 0);
    return { name, color, energy, share: energy / need };
  });
  const bar = '<div class="power-sources" aria-hidden="true">' +
    parts.map(({ color, share }) => '<i style="background:' + color + ';width:' + (100 * share).toFixed(4) + '%"></i>').join('') + '</div>';
  const list = '<dl class="facts power-breakdown">' + parts.map(({ name, color, energy, share }) =>
    '<dt><i style="background:' + color + '"></i>' + name + '</dt><dd>' + twh(energy) + ' · ' + pct(share, 1) + '</dd>').join('') + '</dl>';
  const cells = values.filter(x => x.need > 0).sort((a, b) => b.need - a.need).map(x =>
    '<tr><th scope="row">' + labels[x.k] + '</th><td>' + twh(x.need) + '</td><td>' +
    duration(x.wait).replace('<', '&lt;') + '</td></tr>').join('');
  return fold('power-orders', title,
    facts([['Electricity needed each year', twh(need)]]) + bar + list +
    '<table class="trial-values"><thead><tr><th scope="col">Orders paid</th>' +
    '<th scope="col">Full use</th><th scope="col">Grid wait</th></tr></thead><tbody>' + cells + '</tbody></table>' +
    note('Grid wait is the extra time after the equipment is built, averaged across new orders. Robot demand includes the factories they can run.') +
    note('These are expected connections. A project can lose funding for power when costs rise. Equipment without a promised supply still has to win electricity when it arrives.') + auction);
}
