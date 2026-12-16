/** Check the ordinary trend, pay, job choices and equity pricing against historical data.
 * Default mode reports results without modifying the app's input files. */
import { listingAudit } from '../analysis/listings';
import { depositAudit, type Deposits } from '../analysis/deposits';
import { farmTradeAudit, type FoodTradeHistory } from '../analysis/food-trade';
import { foodAudit, type FoodHistory } from '../analysis/food';
import { externalAudit, type ExternalHistory } from '../analysis/external';
import { dispersionAudit, type WageShapes } from '../analysis/dispersion';
import { mineAudit, type OreHistory } from '../analysis/metal-history';
import { footprintAudit, type BuildingHistory, type CapitalHistory } from '../analysis/buildings';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { growthAudit, type History } from '../analysis/growth';
import { creditAudit, marketAudit, type EquityRecord } from '../analysis/market';
import { careerAudit } from '../analysis/careers';
import { wageAudit, type WageHistory } from '../analysis/wages';
import { makeParams } from '../model/params';

const { values } = parseArgs({ options: { save: { type: 'boolean' } } });
const food: FoodHistory = JSON.parse(readFileSync('data/history/food.json', 'utf8'));
const diet = foodAudit(food);
console.log('Food supply · coefficients and development through 2015', diet.fitted);
console.log('2015–24 conditional mean absolute log errors × 100', JSON.stringify(diet.validation));
console.log('Farm share · errors in percentage points', diet.imputation);
if (values.save) writeFileSync('data/benchmarks/food.json', JSON.stringify(diet, null, 1) + '\n');

const dataset = JSON.parse(readFileSync('data/build/dataset.json', 'utf8'));
const land = Object.fromEntries(Object.keys(dataset.countries).map(k => [k, dataset.countries[k].land_area_km2]));
const deposits = depositAudit(JSON.parse(readFileSync('data/history/deposits.json', 'utf8')) as Deposits, land);
console.log('Reserves · percentage of estimated deposits assigned to wrong country', deposits.validation);
if (values.save) writeFileSync('data/benchmarks/deposits.json', JSON.stringify(deposits, null, 1) + '\n');

const flows: FoodTradeHistory = JSON.parse(readFileSync('data/history/food-trade.json', 'utf8'));
const trade = farmTradeAudit(flows, dataset.geo);
console.log('Food trade · 2022 error as a share of observed dollars', trade.validation);
if (values.save) writeFileSync('data/benchmarks/food-trade.json', JSON.stringify(trade, null, 1) + '\n');

const external: ExternalHistory = JSON.parse(readFileSync('data/history/external.json', 'utf8'));
const depth = externalAudit(external);
console.log('External deficits · upper decile, 1996–2015 development', depth.fit, depth.scale, depth.development);
console.log('Held-out 2016–25 · coverage and quantile loss in percentage points of GDP', depth.test);
if (values.save) writeFileSync('data/benchmarks/external.json', JSON.stringify(depth, null, 1) + '\n');

const dispersion: WageShapes = JSON.parse(readFileSync('data/history/dispersion.json', 'utf8'));
const profiles = dispersionAudit(dispersion);
console.log('Employee earnings · absolute errors in median/mean and Gini, percentage points');
for (const x of [profiles.development, profiles.test]) {
  console.log(x.first, x.last, 'survey reconstruction', x.combined, '5y using reported group incomes', x.afterFive,
    'unchanged', x.unchanged, x.countries, 'countries');
}
if (values.save) writeFileSync('data/benchmarks/dispersion.json', JSON.stringify(profiles) + '\n');

const ores: OreHistory = JSON.parse(readFileSync('data/history/metals.json', 'utf8'));
const reserves = mineAudit(ores);
console.log('Annual world metal production · absolute log errors × 100');
for (const x of [...reserves.validation, reserves.test]) {
  console.log(x.end, 'to', x.until, 'span', x.span, x.trained, 'training pairs, test', x.fitted.count,
    'fitted', x.fitted.mean.toFixed(3), 'trend', x.trend.mean.toFixed(3), 'unchanged', x.unchanged.mean.toFixed(3));
}
if (values.save) writeFileSync('data/benchmarks/mine-response.json', JSON.stringify(reserves.model, null, 1) + '\n');

const buildings: BuildingHistory = JSON.parse(readFileSync('data/history/buildings.json', 'utf8'));
const assets: CapitalHistory = JSON.parse(readFileSync('data/history/capital.json', 'utf8'));
const space = footprintAudit(buildings, assets);
console.log('Ground footprint · 2010–2020 conditional on the observed change · absolute log errors × 100');
for (const x of [space.baseline, ...space.alternatives]) {
  console.log(x.variable, x.observations, 'training pairs, test', x.fitted.count,
    'fitted', x.fitted.mean.toFixed(2), 'historical median', x.constant.mean.toFixed(2),
    'one for one', x.proportional.mean.toFixed(2));
}
if (values.save) writeFileSync('data/benchmarks/buildings.json', JSON.stringify(space.model, null, 1) + '\n');

const history: History = JSON.parse(readFileSync('data/history/wdi.json', 'utf8'));
const { candidates, benchmark } = growthAudit(history, makeParams('base').trendHalfLife);
console.log('Real GDP per working-age adult · absolute log errors × 100 · unweighted across economies');
console.log('Fit through 2005, validate on 2005–2010 and 2010–2015');
for (const row of candidates) console.log(row.feature.padEnd(14), row.mean.toFixed(2), 'mean', row.median.toFixed(2), 'median');
console.log('Fixed coefficients through 2015', benchmark.performance.frozen);
console.log('Horizon         N   New mean  Previous   Flat   New median  Signed bias');
for (const [label, result] of [
  ['2015–2020', benchmark.performance.early], ['2020–2025', benchmark.performance.late],
  ['Five years', benchmark.performance.pooled], ['2015–2025', benchmark.performance.decade],
] as const) {
  const { fitted: x, incumbent, flat } = result;
  console.log(label.padEnd(13), String(x.count).padStart(3),
    [x.mean, incumbent.mean, flat.mean, x.median, x.bias].map((v) => v.toFixed(2).padStart(9)).join(' '));
}
console.log('Fit through 2025 for the map', benchmark.estimates, Object.keys(benchmark.country).length, 'economies');
const wages: WageHistory = JSON.parse(readFileSync('data/history/wages.json', 'utf8'));
const pay = wageAudit(history, wages, benchmark.performance.frozen, benchmark.halfLife);
console.log('Real monthly employee earnings · baseline trend, flat pay, realized output per worker (diagnostic)');
for (const [role, report] of Object.entries(pay)) {
  for (const [period, outcome] of [['2015–2019', report.early], ['2020–2024', report.late], ['Pooled', report.pooled]] as const) {
    const { projection, flat, measured } = outcome;
    console.log(role.padEnd(10), period.padEnd(10), String(projection.count).padStart(3),
      [projection, flat, measured].map((x) => x.mean.toFixed(2).padStart(7)).join(' '),
      'median gap', (projection.medianGap * 100).toFixed(2) + '%', 'within 10%', projection.withinTen);
  }
}
console.log('Office share of employment · one-year mean absolute error in percentage points · forecast / unchanged');
for (const { offerYears, early, late, pooled } of careerAudit(wages, makeParams('base'))) {
  const score = (r: typeof pooled) => [r.observations, r.model.toFixed(4), r.unchanged.toFixed(4)].join(' ');
  console.log(offerYears, 'years of offers', score(early), score(late), score(pooled), pooled.economies, 'economies');
}
const equities: { rows: EquityRecord[] } = JSON.parse(readFileSync('data/history/us-equities.json', 'utf8'));
const listings = listingAudit(JSON.parse(readFileSync('data/history/listings.json', 'utf8')).rows, equities.rows);
console.log('New listings · fit through 2004', listings.training, 'tests since 2005', listings.tests, 'refit', listings.full);
if (values.save) writeFileSync('data/benchmarks/listings.json', JSON.stringify(listings, null, 1) + '\n');
const equity = { ...makeParams('base').equity, entrantShare: Math.round(100 * listings.full.investment) / 100 };
const markets = marketAudit(equities.rows, equity);
console.log('Real returns · US nonfinancial sector · conditional on realized business accounts');
console.log('Years   Sample   N   MAE (model / earnings yield / flat)   Bias   Median gap   Falls matched');
for (const { years, early, late, all } of markets) {
  for (const [label, r] of [['to 1985', early], ['post-85', late], ['all', all]] as const) {
    console.log(String(years).padStart(3), label.padStart(10), String(r.projected.count).padStart(3),
      ...[r.projected.mean, r.steady.mean, r.flat.mean, r.projected.bias].map((x) => x.toFixed(2).padStart(8)),
      (100 * r.projected.medianGap).toFixed(2).padStart(10) + '%', r.matchedFalls + ' of ' + r.falling);
  }
}
const { calibration, ...credit } = creditAudit(equities.rows, equity, listings.before2000);
console.log('Frozen bond sensitivities through', credit.end, credit.frozen);
console.log('Conditional repricing · baseline / with contemporaneous Treasury and credit spreads');
for (const { years, neutral, repriced } of credit.tests) {
  console.log(credit.end + years, 'to 2025', years + 'y', neutral.projected.mean.toFixed(2), repriced.projected.mean.toFixed(2),
    'matched', repriced.matchedFalls, 'of', repriced.falling, 'down periods,', repriced.predictedFalls - repriced.matchedFalls, 'false alarms');
}
console.log('Scenario sensitivity through 2025', calibration.fitted, 'persistence', calibration.persistence);
if (values.save) {
  const full = markets.map(({ windows, ...r }) => r);
  const recent = credit.tests.map(({ years, neutral, repriced, windows }) => ({ years, neutral, repriced,
    windows: years === 1 ? windows.map(({ to, projected, observed, withRates }) => ({ to, projected, observed, withRates })) : [] }));
  writeFileSync('data/benchmarks/market-tests.json', JSON.stringify({ full, recent }, null, 1) + '\n');
  writeFileSync('data/benchmarks/credit.json', JSON.stringify(calibration, null, 1) + '\n');
}
if (values.save) writeFileSync('data/benchmarks/wage-tests.json', JSON.stringify(pay, null, 1) + '\n');
if (values.save) writeFileSync('data/benchmarks/growth.json', JSON.stringify(benchmark, null, 1) + '\n');
