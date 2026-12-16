import { describe, expect, it } from 'vitest';
import history from '../data/history/food.json';
import baseline from '../data/benchmarks/food.json';
import { foodAudit, fitFood, type FoodHistory } from '../src/analysis/food';
import { checkFood, foodSource, openingPrice } from '../src/data/food';
import { clearFood, foodAccount, foodBid, foodQuantity, foodReference, retailCost } from '../src/model/food-demand';

describe('food data and estimates', () => {
  it('reproduces the selected parameters without access to the test years', () => {
    const source: FoodHistory = history;
    const verified = foodAudit(source);
    expect(verified).toEqual(baseline);
    const old = structuredClone(source);
    const years = 2015 - old.first + 1;
    old.last = 2015;
    for (const r of Object.values(old.country)) for (const series of Object.values(r)) series.splice(years);
    for (const series of Object.values(old.world)) series.splice(years);
    expect(fitFood(old)).toEqual(verified.fitted);
    for (const window of [verified.validation.full, verified.validation.shorter]) {
      for (const estimate of [window.calories, window.protein]) {
        expect(estimate.error).toBeLessThan(estimate.unchanged);
      }
    }
    expect(verified.validation.fiveYears.observations).toBe(5);
    expect(verified.validation.fiveYears.error).toBeLessThan(verified.validation.fiveYears.prior);
    expect(verified.imputation.error).toBeLessThan(verified.imputation.constant);
  });
  it('distinguishes a reported home purchase from an indirect estimate or a missing series', () => {
    expect(checkFood).not.toThrow();
    expect(foodSource('USA').margin?.source).toBe('home');
    expect(foodSource('USA').margin?.farm).toBeCloseTo(0.17105626);
    expect(foodSource('GBR').margin?.source).toBe('adjusted');
    expect(foodSource('CUB').basket).toBeNull();
    expect(foodSource('SGP').calories).toBeNull();
    expect(openingPrice).toBeCloseTo(1.1959, 4);
  });
});

describe('retail purchasing power and the farm market', () => {
  const ref = foodReference('USA', 50_000, 2000);
  const population = 100;
  const opening = foodBid(ref, population, ref.spending * population);
  const cost = ref.source.basket!.value * openingPrice;
  it('prices a fixed basket with a farm share and a processing and distribution share', () => {
    expect(retailCost(0.25, 2)).toBeCloseTo(1.25);
    expect(retailCost(0.6, 2)).toBeCloseTo(1.6);
    const q = foodQuantity(opening, 1);
    expect(q).toBeCloseTo(200_000);
    const food = foodAccount(ref, opening, 1, 1, q, q);
    expect(food.cost).toBeCloseTo(cost);
    expect(food.calories).toBeCloseTo(ref.source.calories!.value);
    expect(food.protein).toBeCloseTo(ref.source.protein!.value);
    const expensive = foodAccount(ref, opening, 2, 1.1, foodQuantity(opening, 2), q);
    expect(expensive.cost).toBeCloseTo(cost * (1 + ref.farm) / 1.1);
    expect(expensive.calories).toBeLessThan(food.calories!);
  });
  it('distinguishes growth in the resource cost of food from energy availability', () => {
    const richer = foodBid(ref, population, 10 * ref.spending * population);
    const full = foodQuantity(richer, 1);
    const food = foodAccount(ref, richer, 1, 1, full, full);
    expect(food.calories).toBeGreaterThan(ref.source.calories!.value);
    expect(food.calories! / ref.source.calories!.value).toBeLessThan(full / 200_000);
    expect(foodAccount(ref, richer, 1, 1, full / 2, 0).calories).toBeCloseTo(food.calories! / 2);
    const absent = foodReference('XXX', 5000, 1000);
    const bid = foodBid(absent, population, 5000 * population);
    expect(foodAccount(absent, bid, 1, 1, 1e5, 0)).toMatchObject({ calories: null, cost: null, protein: null });
  });
  it('clears at the same price from either direction and lowers prices on actual deliveries', () => {
    const quantity = 200_000;
    const market = (guess: number, addition = 0) =>
      clearFood([opening], [5e6], [0.1], 0.16, quantity, 0.3, addition, guess);
    expect(market(0.001)).toBeCloseTo(1, 9);
    expect(market(5000)).toBeCloseTo(1, 9);
    const price = market(1, quantity * 0.3);
    expect(price).toBeLessThan(1);
    expect(foodQuantity(opening, price) / quantity).toBeCloseTo(price ** 0.3 + 0.3, 10);
  });
  it('respects the shared budget even in a severe crop failure', () => {
    const p = clearFood([opening], [5e6], [0.13], 0.16, 2000, 0.3, 0, 1);
    const share = foodQuantity(opening, p) * p / 5e6;
    expect(share + 0.13).toBeGreaterThan(0.69);
    expect(0.69 * share / (share + 0.13)).toBeCloseTo(2000 * p ** 1.3 / 5e6, 10);
  });
});
