import { FOOD_ENERGY } from '../model/food-plants';
import { farmProfile, foodTradeEvidence } from '../data/food-trade';
import { foodEvidence, foodSource } from '../data/food';
import type { CountryInput, CountryYear } from '../model/types';
import { stackedBar } from './charts';
import { money, pct, times } from './format';
import { amount, facts, fold, note, rowOf, twh } from './panel-parts';
import type { View } from './panel';

const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
export const groceryMonth = (r: CountryYear) => r.food.cost === null ? null : r.food.cost * 365.25 / 12;
const explanation = 'The FAO and World Bank basket uses low-cost local foods that meet dietary guidelines for a reference person. It excludes housing, cooking fuel and other living costs.';
const supplyNote = 'Supply measures food available at retail before household waste. The model estimates changes with purchasing power. Actual diets and individual needs differ.';

export function farmFlows(c: CountryInput, r: CountryYear, price: number) {
  const x = r.food, profile = farmProfile(c.iso3);
  const local = x.home * price, exports = (x.production - x.home) * price, imports = (x.quantity - x.home) * price;
  const source = profile?.source === 'accounts'
    ? 'Opening estimates connect OECD farm income in 2020–22 to FAO food trade in 2024.'
    : profile?.source === 'trade'
      ? 'This economy lacks OECD farm income records. The estimate uses its 2024 FAO trade and agricultural value added.'
      : 'The estimate uses the average farm content of cross-border sales in the OECD sample.';
  const proof = foodTradeEvidence;
  return '<h4>Where does the food come from?</h4>' + stackedBar([
    { label: 'Domestic production', value: local, display: money(local), color: 'var(--accent)' },
    { label: 'Imported', value: imports, display: money(imports), color: '#b67d35' },
  ]) + facts([
    ['Production', money(local + exports)], ['Local purchases', money(local + imports)],
    ['Exports', money(exports)], ['Imports', money(imports)], ['Net exports', money(exports - imports)],
  ]) + note('Annual farm income in general goods. A country can export one crop and import another. The value of processing, freight and retailing stays outside this market.') +
  note(source + (profile?.source === 'accounts' ? '' : ' For countries excluded from the fit, 2022 errors totaled ' +
    Math.round(proof.sold.withheld) + '% of exports and ' + Math.round(proof.bought.withheld) + '% of imports.')) +
  '<p class="sources"><a target="_blank" rel="noopener" href="https://www.fao.org/statistics/highlights-archive/highlights-detail/trade-of-agrifood-products---2000-2024/">FAO trade ↗</a> · ' +
  '<a target="_blank" rel="noopener" href="https://data-explorer.oecd.org/vis?df%5Bag%5D=OECD.STI.PIE&amp;df%5Bid%5D=DSD_TIVA_FDVA%40DF_FDVA&amp;df%5Bvs%5D=1.1">OECD value added ↗</a></p>';
}

function local(view: View, c: CountryInput, h?: { people: number; income: number }) {
  const r = rowOf(view, c.iso3), f = r.food;
  const source = foodSource(c.iso3);
  const perHead = groceryMonth(r), n = h?.people ?? 1;
  const ubi = r.ubiPerPerson / 12 * n, basket = perHead === null ? null : n * perHead;
  const prices = view.result.world[view.t]!.prices;
  const label = source.margin ? (source.margin.source === 'home' ? 'Home purchases' : 'Adjusted estimate') +
    ' · ' + source.margin.year : 'Inferred from spending';
  const base = view.result.countries[c.iso3]![0]!.food;
  const monthly: [string, string][] = [];
  if (basket !== null && perHead !== null) {
    monthly.push(['One person', amount(perHead)]);
    if (h && n > 1) monthly.push([n + ' reference baskets', amount(basket)]);
    monthly.push([n > 1 ? 'Household UBI' : 'Monthly UBI', amount(ubi)]);
    if (h) {
      monthly.push(['Household income', amount(h.income)],
        [h.income >= basket ? 'Left after groceries' : 'Gap after all income', amount(Math.abs(h.income - basket))]);
    } else {
      const wage = r.payroll.net.mean / 12;
      monthly.push(['Mean take-home pay', amount(wage)], ['Share of take-home pay', wage ? pct(perHead / wage, 1) : '—']);
    }
  }
  const cover = basket === null ? note('There is no local basket price in this data release.') :
    '<h4>How much would UBI cover?</h4>' + stackedBar([
      { label: 'Covered by UBI', value: Math.min(ubi, basket), display: amount(Math.min(ubi, basket)), color: 'var(--accent)' },
      { label: 'Needed elsewhere', value: Math.max(0, basket - ubi), display: amount(Math.max(0, basket - ubi)), color: '#b67d35' },
    ]) + '<h4>Monthly budget · 2026 purchasing power</h4>' + facts(monthly) +
      note(explanation + ' Local cost data from ' + source.basket!.year + '.' +
        (n > 1 ? ' This comparison counts one basket per resident regardless of age.' : ''));
  return cover + '<h4>From farm to store</h4>' + facts([
    ['Farm price index', times(prices.food)], ['Farm share at the start', pct(f.farm, 1)],
    ['Source of farm share', label], ['Grocery price index', times(f.retail)],
    ['Overall cost of living', times(r.priceIndex)], ['Grocery cost vs. 2026', times(f.retail / base.retail / r.priceIndex)],
  ]) + note('Each index uses general goods as the unit. Processing, transport and retailing make up the rest of the grocery price. The budget above adjusts for the local cost of living.') +
    '<h4>Food available per person each day</h4>' + facts([
      ['Calories', f.calories !== null ? fmt(f.calories) + ' kcal' : 'No estimate'],
      ['Protein', f.protein !== null ? fmt(f.protein) + ' g' : 'No estimate'],
      ['Recorded supply', source.calories ? fmt(source.calories.value) + ' kcal in ' + source.calories.year : 'Unavailable'],
    ]) + note(supplyNote) + farmFlows(c, r, prices.food);
}

function global(view: View) {
  const rows = view.result.inputs.map((c) => rowOf(view, c.iso3));
  const measured = rows.filter((r) => r.food.cost !== null);
  const farms = rows.reduce((s, r) => s + r.food.quantity, 0);
  const imported = rows.reduce((s, r) => s + (r.food.quantity - r.food.home), 0);
  const covered = measured.filter((r) => r.ubiPerPerson / 12 >= groceryMonth(r)!);
  const people = (xs: CountryYear[]) => xs.reduce((a, r) => a + r.pop, 0);
  const average = (xs: CountryYear[], read: (r: CountryYear) => number) => xs.reduce((a, r) => a + read(r) * r.pop, 0) / people(xs);
  const supply = rows.filter((r) => r.food.calories !== null && r.food.protein !== null);
  return '<h4>One reference grocery basket</h4>' + facts([
    ['Monthly cost per person', measured.length ? amount(average(measured, (r) => groceryMonth(r)!)) : '—'],
    ['UBI covers it in', covered.length + ' of ' + measured.length + ' economies'],
    ['Population covered', measured.length ? pct(people(covered) / people(measured), 1) : '—'],
  ]) + note('Population-weighted, in 2026 purchasing power. Comparisons exclude countries without local basket prices. ' + explanation) +
    '<h4>Daily supply per person</h4>' + facts([
      ['Calories', supply.length ? fmt(average(supply, (r) => r.food.calories!)) + ' kcal' : '—'],
      ['Protein', supply.length ? fmt(average(supply, (r) => r.food.protein!)) + ' g' : '—'],
      ['With available data', supply.length + ' economies'],
      ['Farm value from abroad', farms ? pct(imported / farms, 1) : '—'],
    ]) + note(supplyNote);
}

function processing(view: View, c?: CountryInput) {
  const { params, inputs } = view.result;
  const enabled = params.toggles.energyToCalories;
  const efficiency = FOOD_ENERGY / params.foodKwhPerDollar;
  const all = inputs.map(x => rowOf(view, x.iso3));
  const price = (r: CountryYear) => r.foodProject.power + r.foodProject.equipment;
  const best = all.reduce((i, r, j) => price(r) < price(all[i]!) ? j : i, 0);
  const local = c ? rowOf(view, c.iso3) : all[best]!;
  const target = c ? [local] : all;
  const sum = (get: (x: CountryYear) => number) => target.reduce((s, x) => s + get(x), 0);
  const cost = price(local), ask = local.foodProject.first;
  const threshold = efficiency * cost / ask;
  const paid = sum(r => r.projects.paid.food), order = sum(r => r.foodProject.order);
  const working = sum(r => r.materials.syntheticFood);
  const reason = !enabled ? 'The scenario does not allow new plants. The quote shows what one would cost.' :
    cost >= ask ? 'The quoted cost exceeds the projected selling price.' :
    order === 0 ? 'Cheaper sites and previous commitments leave no profitable orders here.' :
    paid === 0 ? 'Proposals did not secure funding, power or equipment.' :
    'Orders compete with other projects for funding, equipment and power. Only completed plants can produce food.';
  return '<h4>Could electricity compete with farms?</h4>' + facts([
    ['New plants allowed', enabled ? 'Yes' : 'No'],
    ['Electricity stored as food energy', pct(efficiency, 0)],
    ['Cheapest quote', inputs[best]!.iso3 + ' · ' + times(price(all[best]!))],
    ['Equipment per unit', times(local.foodProject.equipment)],
    ['Electricity per unit', times(local.foodProject.power)],
    [c ? 'Total cost here' : 'Total at cheapest site', times(cost)],
    ['Expected sale price', times(ask)],
    ['Break-even efficiency', threshold > 1 ? 'Above 100%' : pct(threshold, 1)],
  ]) + note(reason + ' Costs and prices are multiples of the opening farm price. The break-even estimate keeps equipment and electricity prices fixed.') +
  (enabled ? '<h4>' + (c ? 'Local' : 'World') + ' food plants</h4>' + facts([
    ['New proposals', money(order)], ['Paid orders', money(paid)],
    ['Installed capacity', money(sum(r => r.materials.foodCapacity))],
    ['Scheduled before power shortages', money(sum(r => r.materials.foodScheduled))],
    ['Produced this year', money(working)], ['Power used', twh(sum(r => r.energy.demand.syntheticFood))],
  ]) + note('Plant capacity and output use opening farm prices. Plants with the cheapest power schedule first. Those that expect too few buyers stay idle, freeing electricity for other users.') : '') +
  '<button class="inline-action" type="button" data-food-settings>Change food technology →</button>';
}

export function foodPanel(view: View, c?: CountryInput, h?: { people: number; income: number }) {
  const w = view.result.world[view.t]!, test = foodEvidence.full.calories;
  return fold('groceries', 'Grocery costs & food supply', (c ? local(view, c, h) : global(view)) +
    '<h4>World food market</h4>' + facts([
      ['Farm price index', times(w.prices.food)], ['Food made with electricity', pct(w.backstopShare.food, 2)],
      ['Price without those deliveries', times(w.farmOnlyPrice)],
    ]) + note('The comparison holds this year’s spending and farm capacity fixed.') +
    processing(view, c) + '<h4>Does the estimate hold up?</h4>' + note('Using actual spending changes from 2015 to 2024, the model estimated the change in calorie supply across ' +
      test.observations + ' economies with a mean absolute log error of ' + test.error.toFixed(1) + ' points. Assuming unchanged supply gave ' +
      test.unchanged.toFixed(1) + ' points. Future spending and prices are themselves uncertain.') +
    '<p class="sources"><a target="_blank" rel="noopener" href="https://ourworldindata.org/grapher/cost-healthy-diet">Diet costs ↗</a> · ' +
    '<a target="_blank" rel="noopener" href="https://www.fao.org/statistics/highlights-archive/highlights-detail/food-balance-sheets-2010-2024/en">FAO supply ↗</a> · ' +
    '<a target="_blank" rel="noopener" href="https://data.fao.org/catalog/dataset/f5513fec-704e-4d20-adbf-74b44959bc96">Farm shares ↗</a></p>');
}
