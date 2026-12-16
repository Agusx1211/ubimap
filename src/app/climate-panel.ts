import type { CountryYear, WorldYear } from '../model/types';
import { degrees, pct } from './format';
import { facts, fold, note, twh } from './panel-parts';

const watts = (x: number) => (Math.abs(x) < 0.0005 ? '0' : x.toFixed(Math.abs(x) < 1 ? 3 : 1)) + ' W/m²';

export function climatePanel(w: WorldYear, row?: CountryYear, open = false) {
  const local = row?.heat, heat = w.heat;
  const regional = local ? '<h4>Local conditions</h4>' + facts([
    ['Temperature change since 2026', degrees(local.ambient)],
    ['Regional share of global change', degrees(local.ambient - local.local)],
    ['Extra local heating or cooling', degrees(local.local)],
    ['Crop yields', pct(local.cropYield, 1)],
    ['Human productivity', pct(local.humanProductivity, 1)],
    ['Household power demand', pct(local.coolingLoad, 1)],
  ]) + note('The percentages hold everything else fixed. A value of 100% means temperature alone made no difference.') +
    '<h4>Local heat this year</h4>' + facts([
      ['Primary heat from fuel, fusion & wells', twh(local.primaryTwh)],
      [local.netImports < 0 ? 'Net electricity exported' : 'Net electricity imported', twh(Math.abs(local.netImports))],
      ['Change in heat released per m²', watts(local.direct)],
      ['More sunlight absorbed per m²', watts(local.albedo)],
    ]) + note('Electricity moves heat from the generating site to the user. Local exposure depends on the change in heat per unit of land and the wind. This is a rough national average.') : '';
  return fold('climate', 'Temperature & heat', regional +
    '<h4>Global change since 2026</h4>' + facts([
      ['From accumulated CO₂', degrees(heat.carbonWarming)],
      ['From heat & darker ground', degrees(heat.surface)],
      ['Total surface warming', degrees(w.warmingSinceStart)],
    ]) +
    '<h4>What enters the calculation this year</h4>' + facts([
      ['Emitted by the 102 economies', w.emissionsGt.toFixed(1) + ' Gt CO₂'],
      ['Change in thermal energy released', watts(heat.direct)],
      ['Extra sunlight absorbed by solar farms', watts(heat.albedo)],
      ['Returned to space by warming', watts(heat.radiated)],
    ]) +
    note('This year’s energy use affects next year’s temperature. Ground panels change how much sunlight reflects back to space. Heat accumulates in the upper and deep ocean at different rates.') +
    note('Only changes since 2026 are included. Other gases and emissions outside the sample are held fixed. The model omits heat mortality, migration due to climate and extreme weather.') +
    '<button type="button" class="inline-action" data-energy-settings>Change heat assumptions</button>', open);
}
