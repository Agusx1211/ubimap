import { describe, expect, it } from 'vitest';
import { foodBid, foodQuantity, foodReference } from '../src/model/food-demand';
import { FOOD_ENERGY, clearPlants, foodProjects, foodTechnology, type FoodOutlook } from '../src/model/food-plants';
import { readScenario, scenarioKey, scenarioParams } from '../src/app/scenario';
import { makeParams } from '../src/model';

const income = 2000;
const buyer = foodBid(foodReference('USA', income, 100), 1, income);
const outlook: FoodOutlook = {
  bids: [buyer], travel: [0], income: [income], shelter: 0.15, harvest: 100, elasticity: 0.3,
  prior: 1, committed: 0,
};
const plant = { power: 0.2, equipment: 0.3, affordable: 100 };
describe('electric food supply', () => {
  it('respects the energy balance and exposes the same assumption through scenario links', () => {
    const p = makeParams('base');
    expect(foodTechnology(0.1)).toEqual({ kwh: p.foodKwhPerDollar, capital: p.processing.foodCapital });
    expect(foodTechnology(1).kwh).toBe(FOOD_ENERGY);
    for (const x of [0, NaN, 1.01, Infinity]) expect(() => foodTechnology(x)).toThrow();
    const s = readScenario(new URLSearchParams('p=slow&t=energyToCalories&diet=30'));
    expect(scenarioKey(s)).toEqual('p=slow&t=energyToCalories&diet=30');
    const changed = scenarioParams(s);
    expect(changed.foodKwhPerDollar).toBeCloseTo(p.foodKwhPerDollar / 3);
    expect(changed.processing.foodCapital).toBeCloseTo(p.processing.foodCapital / 3);
  });
  it('charges for both the equipment and the connection before buying anything', () => {
    const sites = [plant, { ...plant, power: 0.75 }, { ...plant, equipment: 0.81 }, { ...plant, affordable: 0 }];
    expect(foodProjects(outlook, sites, false).every(x => x.order === 0)).toBe(true);
    const [working, ...others] = foodProjects(outlook, sites, true);
    expect(working!.first).toBeCloseTo(1);
    expect(working!.order).toBeCloseTo(foodQuantity(buyer, 0.5) - 100 * 0.5 ** 0.3);
    expect(others.every(x => x.order === 0)).toBe(true);
  });
  it('leaves unprofitable plants idle before they can bid for electricity', () => {
    const offers = [{ cost: 1.1, capacity: 100 }, { cost: 0.6, capacity: 100 }, { cost: 0.4, capacity: 5 }];
    const [idle, marginal, cheapest] = clearPlants(outlook, offers);
    expect(idle).toBe(0);
    expect(cheapest).toBe(5);
    expect(marginal).toBeCloseTo(foodQuantity(buyer, 0.6) - 100 * 0.6 ** 0.3 - 5);
    const [surplus] = clearPlants(outlook, [{ cost: 0, capacity: 1e9 }]);
    expect(surplus).toBeCloseTo(foodQuantity(buyer, 0));
    const [quote] = foodProjects({ ...outlook, committed: surplus! * 2 }, [plant], true);
    expect(quote).toMatchObject({ first: 0, order: 0 });
  });
  it('lets cheaper locations and projects already funded meet the same demand only once', () => {
    const extra = { ...plant, equipment: 0.5 };
    const [costly, large, small] = foodProjects(outlook, [extra, plant, { ...plant, affordable: 50 }], true);
    expect(costly!.order).toBe(0);
    expect(large!.order).toBeCloseTo(small!.order * 2);
    const budget = { ...plant, affordable: 1 };
    const [cheap, next] = foodProjects({ ...outlook, committed: 3 }, [budget, extra], true);
    expect(cheap!.order).toBe(1);
    expect(next!.order).toBeGreaterThan(0);
    expect(next!.order + cheap!.order + 3).toBeCloseTo(foodQuantity(buyer, 0.7) - 100 * 0.7 ** 0.3);
    const [covered] = foodProjects({ ...outlook, committed: 35 }, [plant], true);
    expect(covered!.order).toBe(0);
  });
});

