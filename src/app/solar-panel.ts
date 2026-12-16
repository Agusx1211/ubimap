import type { CountryInput, CountryYear } from '../model/types';
import { calendarMean } from '../model/solar';
import { count, money, pct } from './format';
import { facts, fold, note, twh } from './panel-parts';

import { seasonChart } from './season-chart';

export function solarPanel(c: CountryInput, row: CountryYear, access: number) {
  const sites = c.solarSites;
  if (!sites) return '';
  const e = row.energy, x = e.season;
  const farm = sites.nearKm2 + sites.remoteKm2;
  const kwh = c.solarCapacityFactor * 24 / calendarMean(sites.seasonal);
  const extra = x.direct + x.remote + x.imported;
  const peak = Math.max(...sites.seasonal);
  const profile = seasonChart('Demand met', 'Sun vs. peak month', (i) => {
    const level = x.monthly[i]!, sun = sites.seasonal[i]!;
    return [level, sun / peak, `${pct(level, 1)} of demand served · ${(sun * kwh).toFixed(2)} kWh per kW per day`];
  });
  return fold('solar', 'Solar sites & seasons',
    `<h4>A typical year in ${row.year}</h4>` + profile +
    facts([
      ['Demand met at night', pct(x.night, 1)],
      ['Supply gap at night', twh(x.nightUnservedTwh)],
      ['Demand met in weakest month', pct(Math.min(...x.monthly), 1)],
      ['Extra daytime electricity used', twh(extra)],
      ['Unused extra solar power', twh(Math.max(0, x.potential - extra))],
      ['Blocked by line capacity', twh(x.congestion)],
      ['Remote solar delivered at home', twh(e.supply.remote)],
    ]) + note('Batteries shift output to the night. Additional sunlight can power daytime shifts or save fuel. These are averages for a typical month, so passing clouds and short outages are missing.') +
    '<h4>Where panels can go</h4>' + facts([
      ['Usable roofs', count(sites.roofsKm2) + ' km²'],
      ['Screened land near settlements', count(sites.nearKm2) + ' km²'],
      ['Screened remote land', count(sites.remoteKm2) + ' km²'],
      ...(sites.remoteKm2 ? [['Remote grid connection', count(sites.lineKm) + ' km'] as [string, string]] : []),
      ['Open to farms in this scenario', count(farm * access) + ' km²'],
      ['Occupied by new farms', count(e.solarLandKm2) + ' km²'],
      ['Sites used', farm * access ? pct(e.solarLandKm2 / (farm * access), 1) : '—'],
    ]) + note('The land survey screens out cropland, dense forest, protected areas, steep terrain, water and dense urban development. The scenario releases ' + pct(access) + ' of the remaining area. Remote sites have to pay for a line.') +
    '<h4>New local solar orders</h4>' + facts([
      ['Rooftops', twh(e.sites.signed.roofs)],
      ['Solar farms', twh(Math.max(0, row.projects.paid.solar - e.sites.signed.roofs))],
      ['Rooftops already in service', twh(e.sites.operating.roofs)],
    ]) + note('These figures show the annual power each order can supply once it opens. Roofs save land rent but cost more to install. Buyers compare those costs with each site’s metal bill and access to land.') +
    '<h4>Who earns the rent</h4>' + facts([
      ['Annual solar & wind rents paid', money(e.sites.paid)],
      ['Paid to hosts abroad', money(e.sites.imported)],
      ['Earned by local site owners', money(e.sites.received)],
      ['Received from abroad', money(e.sites.hosted)],
      ['Local production income used', pct(1 - row.afterLeases, 2)],
    ]) + note('Owners offer more sites as bids rise. Farms have to earn enough to pay for land, equipment and lines. Payments start when a plant opens. They rise and fall with the value of the work its power supports. Roofs do not need a ground lease.') +
    note(sites.localProfile ? 'Seasonality uses three local PVGIS estimates. Average annual yield comes from the Global Solar Atlas.' :
      'Seasonality uses the World Bank and Solargis national monthly profile.') +
    '<div class="source-links"><a href="https://datacatalog.worldbank.org/search/dataset/0038379/global-photovoltaic-power-potential-by-country" target="_blank" rel="noopener">Solar atlas ↗</a> · ' +
    '<a href="https://doi.org/10.5281/zenodo.11085013" target="_blank" rel="noopener">Rooftop survey ↗</a></div>');
}
