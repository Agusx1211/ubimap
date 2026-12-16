import { describe, expect, it } from 'vitest';
import dataset from '../data/build/dataset.json';
import records from '../data/history/food-trade.json';
import projection from '../data/benchmarks/food-trade.json';
import type { MapDataset } from '../src/app/data';
import { farmTradeAudit, type FoodTradeHistory } from '../src/analysis/food-trade';
import { checkFarmTrade, farmProfile } from '../src/data/food-trade';
import { foodSource } from '../src/data/food';
import { buildInputs, makeParams, simulate } from '../src/model';
import { localFood } from '../src/model/food-demand';
import { bilateralFlows } from '../src/model/trade';

describe('farm income crossing borders', () => {
  it('reproduces the published profile and checks later observations without using them for training', () => {
    checkFarmTrade();
    const history = records as FoodTradeHistory;
    const analysis = farmTradeAudit(history, dataset.geo);
    expect(analysis).toEqual(projection);
    const v = analysis.validation;
    expect(v.economies).toEqual(64);
    expect(v.routes.withLinks).toBeLessThan(v.routes.distance);
    for (const estimates of [v.sold, v.bought]) {
      expect(estimates.local).toBeLessThan(estimates.last);
      expect(estimates.withheld).toBeLessThan(estimates.pooled);
    }
    const future = structuredClone(history);
    future.country.USA![4]!.imports *= 2;
    const different = farmTradeAudit(future, dataset.geo);
    expect(different.inputs).toEqual(analysis.inputs);
    expect(different.validation).toEqual(analysis.validation);
    expect(different.country.USA!.bought).toBeCloseTo(2 * analysis.country.USA!.bought, -1);
    expect(farmProfile('USA')?.source).toBe('accounts');
    expect(farmProfile('ECU')?.source).toBe('trade');
    expect(farmProfile('SOM')?.source).toBe('pooled');
  });
  it('matches domestic use including all local, balanced, and highly open markets', () => {
    for (const [s, d, h] of [[5, 0, 0], [1, 1, 0.5], [2, 8, 1.6], [3, 10, 3], [12, 12, 0.001], [1e10, 1e6, 8e5]] as const) {
      const odds = h ? (s - h) * (d - h) / (h * h) : 0;
      expect(localFood(s, d, odds)).toBeCloseTo(h, 8);
    }
  });
  it('reconciles domestic use, imports, exports and every bilateral route at the opening', () => {
    const p = makeParams('base');
    p.endYear = p.startYear;
    const d = dataset as unknown as MapDataset;
    const result = simulate(buildInputs(d, d.geo, p), p);
    const flows = bilateralFlows(result, 0).filter(f => f.good === 'food');
    expect(flows.every(f => f.from !== f.to && f.value > 0)).toBe(true);
    const price = result.world[0]!.prices.food;
    expect(price).toBeCloseTo(1, 6);
    for (const c of result.inputs) {
      const r = result.countries[c.iso3]![0]!, f = r.food;
      const sold = flows.reduce((s, f) => s + (f.from === c.iso3 ? f.value : 0), 0);
      const bought = flows.reduce((s, f) => s + (f.to === c.iso3 ? f.value : 0), 0);
      expect(sold / c.farmTrade!.sold).toBeCloseTo(1, 5);
      expect(bought / c.farmTrade!.bought).toBeCloseTo(1, 5);
      expect((sold + f.home * price) / r.income.food).toBeCloseTo(1, 6);
      expect((bought + f.home * price) / (f.quantity * price)).toBeCloseTo(1, 6);
      expect((sold - bought - r.netExports.food) / r.gni).toBeCloseTo(0, 7);
      const supply = foodSource(c.iso3);
      if (supply.calories) expect(f.calories).toBeCloseTo(supply.calories.value, 3);
    }
    expect(result.countries.USA![0]!.netExports.food / 1e9).toBeCloseTo(-29.41, 1);
    expect(result.countries.BRA![0]!.netExports.food).toBeGreaterThan(0);
  });
});

