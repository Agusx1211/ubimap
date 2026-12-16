import type { CountryInput, CountryYear } from '../model/types';
import { count, pct } from './format';
import { facts, fold, note, twh } from './panel-parts';
import { seasonChart } from './season-chart';

const rating = (gw: number) => gw > 0 && gw < 1 ? count(gw * 1000) + ' MW' : count(gw) + ' GW';

export function windPanel(c: CountryInput, row: CountryYear, access: number) {
  const sites = c.windSites;
  if (!sites) return '';
  const { gw, capacity } = row.energy.turbines, s = row.energy.season;
  const { pending, paid } = row.projects;
  const operating = capacity.wind + capacity.offshore;
  const reserved = pending.wind + pending.offshore;
  const used = operating + reserved;
  const room = c.windPotentialTwh;
  const extra = s.windDay + s.windNight;
  const day = new Array<number>(12).fill(0), night = new Array<number>(12).fill(0);
  for (const k of ['wind', 'offshore'] as const) {
    const profile = sites.patterns[k];
    if (!profile) continue;
    const weight = operating > 0 ? capacity[k] : sites.sites.reduce((v, site) => v + (site.key === k ? site.room : 0), 0);
    for (let i = 0; i < 12; i++) {
      day[i]! += profile.day[i]! * weight;
      night[i]! += profile.night[i]! * weight;
    }
  }
  const peak = Math.max(...day, ...night);
  const chart = peak > 0 ? '<h4>' + (operating ? 'New turbines' : 'Available sites') + ' · output vs. peak</h4>' +
    seasonChart('Day', 'Night', (i) => {
      const a = day[i]! / peak, b = night[i]! / peak;
      return [a, b, `Day ${pct(a)} · Night ${pct(b)} of peak output`];
    }) : '';
  return fold('wind', 'Wind on land & at sea', chart +
    facts([
      ['Electricity delivered', twh(row.energy.supply.wind)],
      ['Turbines on land', rating(gw.wind)], ['Turbines at sea', rating(gw.offshore)],
      ['Extra daytime power used', twh(s.windDay)], ['Extra night power used', twh(s.windNight)],
      ['Unused extra wind power', twh(Math.max(0, s.windPotential - extra))],
    ]) + note('Counts projects ordered from 2026 onward. The bars show typical power before storage. Batteries shift energy between day and night. Short wind droughts can be worse than the monthly averages shown here.') +
    '<h4>Steady annual supply</h4>' + facts([
      ['Screened sites open to bids', pct(access)],
      ['Capacity on open sites', twh(room)], ['In service', twh(operating)],
      ['Under construction', twh(reserved)], ['Reserved or in use', room ? pct(used / room, 1) : '—'],
      ['New land orders this year', twh(paid.wind)], ['New offshore orders', twh(paid.offshore)],
    ]) + note('The steady amount assumes enough batteries for the weakest month. It includes local cable losses. Builders compare the cost of each site, including distance, water depth and the metal needed for turbines.') +
    '<div class="source-links"><a href="https://data.openei.org/submissions/273" target="_blank" rel="noopener">NREL wind atlas ↗</a> · ' +
    '<a href="https://power.larc.nasa.gov/" target="_blank" rel="noopener">NASA POWER ↗</a></div>');
}
