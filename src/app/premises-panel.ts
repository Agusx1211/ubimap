import { footprintFit } from '../data/buildings';
import type { CountryInput, CountryYear } from '../model/types';
import { stackedBar } from './charts';
import { count, money, pct, times } from './format';
import { facts, fold, note } from './panel-parts';

const area = (value: number) => value > 0 && value < 0.1 ? '<0.1 km²' :
  (value < 100 ? value.toFixed(1) : count(value)) + ' km²';

export function premisesPanel(c: CountryInput, row: CountryYear) {
  const opening = c.premises, inventory = c.fixedAssets;
  if (!opening || !inventory || !c.solarSites) return '';
  const d = row.district, sites = c.solarSites.nearKm2;
  const occupied = d.extraKm2 + d.terminalsKm2 + d.solarKm2 + d.fusionKm2;
  const land = [
    { label: 'New building sites', value: d.extraKm2, color: '#afa2ec' },
    { label: 'Receiving stations', value: d.terminalsKm2, color: '#78b9de' },
    ...(d.fusionKm2 > 0 ? [{ label: 'Fusion plants', value: d.fusionKm2, color: '#f49080' }] : []),
    { label: 'Solar farms', value: d.solarKm2, color: '#f0be65' },
    { label: 'Other land', value: Math.max(0, sites - occupied), color: '#46776a' },
  ];
  const comparison = footprintFit.test;
  return fold('land', 'Land & buildings',
    '<h4>Land near settlements</h4>' +
    facts([['Screened area', area(sites)], ['Occupied by new projects', pct(occupied / sites, 1)]]) +
    stackedBar(land.map((x) => ({ ...x, display: area(x.value) }))) +
    note('This is the ground shared by new buildings, power plants and the stations that receive power over long lines. The chart shows projects in use. Construction also reserves space.') +
    '<button type="button" class="inline-action" data-energy-settings>Change land assumptions</button>' +
    '<h4>Buildings used for work</h4>' + facts([
      ['Starting footprint', area(opening.areaKm2)], ['Current footprint', area(d.areaKm2)],
      ['Average height', d.height.toFixed(1) + ' m'],
      ['Extra cost of building upward', pct(d.unitCost - 1, 1)],
      ['Productive value after space costs', money(d.productive)],
    ]) +
    note('More investment usually takes more ground. Once the available land runs out, additional floors cost more to build. The model starts with 2020 satellite estimates of nonresidential buildings.') +
    '<h4>Opening capital stock</h4>' + facts([
      ['Assets relative to GDP', times(inventory.stockToGdp)],
      ['Estimated share in use', pct(inventory.active, 1)],
      ['Annual depreciation', pct(inventory.wear, 1)],
      ['Buildings & structures', pct(inventory.structureShare, 1)],
    ]) +
    note(inventory.observed ? 'The Penn World Table reports stock values and depreciation for 2021–23. The active share uses output relative to the country’s earlier peak.' :
      'Local asset data are missing. The model uses medians from economies with reported capital stocks.') +
    '<h4>Check against 2010–2020</h4>' +
    note('Given the actual change in capital, the median footprint error was ' + pct(comparison.median, 1) +
      ' across ' + comparison.count + ' economies. Growth at the scale of advanced automation lies outside that evidence.') +
    '<div class="source-links"><a href="https://doi.org/10.2905/9F06F36F-4B11-47EC-ABB0-4F8B7B1D72EA" target="_blank" rel="noopener">Building survey ↗</a> · ' +
    '<a href="https://www.rug.nl/ggdc/productivity/pwt/?lang=en" target="_blank" rel="noopener">Capital data ↗</a></div>');
}
