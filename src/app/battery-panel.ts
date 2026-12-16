import { lithiumBenchmark } from '../data/lithium';
import type { CountryInput, CountryYear, WorldYear } from '../model/types';
import { stackedBar } from './charts';
import { count, money } from './format';
import { facts, fold, note, twh } from './panel-parts';

const units = (quantity: number) => quantity > 0 && quantity < 0.1 ? '<0.1' :
  (Math.abs(quantity) < 10 && quantity !== 0 ? quantity.toFixed(1) : count(quantity));
const tonnes = (q: number) => units(q) + ' t';
const cells = (q: number) => units(q) + ' GWh';

export function batteryPanel(w: WorldYear, rows: CountryYear[], country?: CountryInput) {
  const b = w.batteries;
  const sum = (get: (r: CountryYear) => number) => rows.reduce((v, r) => v + get(r), 0);
  const local = country && rows[0], deposit = country?.lithium;
  const li = local ? local.lithium : undefined;
  const other = li ? li.other : b.otherTonnes;
  const grid = li ? li.grid : b.gridTonnes;
  const alternate = li ? li.alternativeGwh : b.alternativeGwh;
  const ordered = local ? local.projects.paid.storage : w.storageBuiltGwh;
  const metal = local ? Math.max(0, ordered - alternate) : b.lithiumGwh;
  const saving = b.collectorSaving;
  const difference = Math.abs(b.sodiumPremium) < 0.005 ? 'Same cost' :
    money(Math.abs(b.sodiumPremium)) + (b.sodiumPremium < 0 ? ' less' : ' more');
  const extraction = li ? li.extracted : b.freshTonnes;
  const ore = li ? li.reserves : b.remainingTonnes;
  const materials = li ? li.undeveloped : b.undevelopedTonnes;
  const mix = [
    { label: 'Lithium cells', value: metal, display: cells(metal), color: '#47ac91' },
    { label: 'Sodium cells', value: alternate, display: cells(alternate), color: '#9180dc' },
  ];
  const uses = [
    { label: 'Grid storage', value: grid, display: tonnes(grid), color: '#47ac91' },
    { label: 'Vehicles & other uses', value: other, display: tonnes(other), color: '#78add3' },
  ];
  const audit = local && deposit ? (deposit.production === null ? note('USGS withheld opening mine output. The model uses zero until new projects deliver.') : '') +
    (deposit.allocated ? note('USGS reports reserves for this group of countries together. Its total is split by identified resources.') : '') : '';
  return fold('batteries', 'Storage & lithium',
    '<h4>New grid batteries</h4>' + facts([
      ['Ordered and paid', cells(ordered)], ['Installed and operating', cells(sum((x) => x.energy.storageGwh))],
    ]) + (ordered > 0 ? stackedBar(mix) : note('No new cell orders this year.')) +
    facts([
      ['Sodium vs. lithium per kWh', difference],
      ['Effect of changing metals', Math.abs(saving) < 0.005 ? 'No change' : money(Math.abs(saving)) + (saving < 0 ? ' extra' : ' saved')],
    ]) + note('Sodium cells replace copper foil with aluminium. The second row shows how changing metal prices and designs affect the cost difference since 2026.') +
    '<h4>Who buys the lithium</h4>' + (grid + other > 0 ? stackedBar(uses) : note('No lithium purchases this year.')) +
    facts([
      ['World price per tonne of Li', money(b.pricePerTonne)],
      ['Price where grid buyers switch', b.switchPrice > 0 ? money(b.switchPrice) : 'Sodium wins at $0'],
      ['Equivalent carbonate price / t', money(b.pricePerTonne / lithiumBenchmark.lce)],
    ]) + note('At the switch price, either design costs the same. A cheaper design can serve the entire grid market here. Factory conversion delays could slow a real switch.') +
    '<h4>Supply & mining projects</h4>' + facts([
      ['Extracted this year', tonnes(extraction)], ['Recovered from old cells', tonnes(li ? li.recycled : b.recoveredTonnes)],
      ['Opening inventories', tonnes(li ? li.primaryStock + li.recoveredStock : b.scrapTonnes + b.minedStockTonnes)],
      ['Delivered to battery projects', tonnes(li ? li.delivered : b.deliveredTonnes)],
      ['Mining & refining power', twh(sum((x) => x.lithium.miningTwh))],
      ['Mine capacity per year', tonnes(li ? li.capacity : b.extractionCapacityTonnes)],
      ['New projects at reference cost', money(sum((x) => x.projects.paid.lithium))],
      ['Opening reserves', tonnes(ore)], ['Additional identified resources', tonnes(materials)],
      ['Converted into reserves', tonnes(li ? li.converted : b.convertedTonnes)],
      ...(li ? [['Lithium sales', money(li.sales)], ['Lithium purchases', money(li.purchases)]] as [string, string][] : []),
    ]) +
    note('Reported stocks count each tonne once. Projects need time, power, equipment and funding. Further discoveries are excluded. Recycling starts only after cells enter service.') +
    audit + '<button type="button" class="inline-action" data-energy-settings>Change battery assumptions</button>' +
    '<div class="sources"><a target="_blank" rel="noopener" href="https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-lithium.pdf#page=2">USGS lithium estimates ↗</a></div>');
}
