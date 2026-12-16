import { describe, expect, it } from 'vitest';
import { country, toyWorld, errors } from './fixture';
import { fuels, fuelBenchmark, fuelSales, fuelTotal, perFuel, checkFuels, type ByFuel } from '../src/data/fuels';
import { allocateFuel, develop, extractFuels, openingFuels, replacementDemand } from '../src/model/fuel';
import { makeParams, simulate, checkInvariants } from '../src/model';
import { allocateProjects } from '../src/model/portfolio';
import { fuelWindfall } from '../src/model/windfall';
import { combineTasks } from '../src/model/tech';
import { inheritedGrid } from '../src/model/inherited';
import { scenarioCsv } from '../src/app/export';
import { standard } from '../src/app/scenario';

const p = makeParams('base', {}, { endYear: 2036 });
const inputs = toyWorld().map((c, i) => {
  const x = fuelBenchmark(['USA', 'CAN', 'NOR', 'JPN'][i]!);
  const production = perFuel((key) => ({ ...x[key] }));
  const factor = c.base.fuel / fuelSales(production);
  for (const k of fuels) for (const item of ['production', 'resources', 'reserves'] as const) {
    production[k][item] *= factor;
  }
  return { ...c, deposits: production };
});

describe('fuel dispatch, exploration and conversion', () => {
  it('uses the domestic production mix and distinct prices to clear the opening world', () => {
    checkFuels();
    const system = openingFuels(inputs);
    const requested = inputs.map((c) => c.energyTwh - c.cleanEnergyTwh);
    const run = extractFuels(system, requested, p);
    for (const k of fuels) {
      expect(run.market[k].price).toBeCloseTo(1, 10);
      expect(run.market[k].extracted).toBeCloseTo(run.market[k].used, 10);
      expect(run.market[k].purchases / run.market[k].revenue).toBeCloseTo(1, 10);
    }
    run.country.forEach((row, i) => {
      expect(run.used[i]).toBeCloseTo(requested[i]!, 9);
      expect(run.receipts[i]! / inputs[i]!.base.fuel).toBeCloseTo(1, 9);
      expect(fuelWindfall(row, perFuel(() => 1), system.prices)).toBeCloseTo(0, 3);
    });
  });
  it('redistributes fuel an idle plant did not need and never burns coal in a gas plant', () => {
    const plants = [{ gas: 10, oil: 0, coal: 0 }, { gas: 10, oil: 5, coal: 0 }];
    const supply = { gas: 10, oil: 5, coal: 100 };
    const served = allocateFuel(plants, [0, 20], supply);
    expect(served).toEqual([{ gas: 0, coal: 0, oil: 0 }, { gas: 10, coal: 0, oil: 5 }]);
    const busy = allocateFuel(plants, [20, 20], supply);
    expect(busy[0]!.gas).toBeCloseTo(5);
    expect(busy[1]!.gas).toBeCloseTo(5);
    expect(busy[1]!.coal).toBe(0);
  });
  it('redirects fuel from optional uses and swaps compatible plants without inventing supply', () => {
    const gas = { gas: 10, oil: 0, coal: 0 }, both = { ...gas, oil: 10 };
    expect(allocateFuel([gas, gas], [10, 10], gas, [2, 8])).toEqual([{ ...gas, gas: 2 }, { ...gas, gas: 8 }]);
    // The first user can take all the oil, freeing all gas for the second.
    const swap = allocateFuel([both, gas], [10, 10], both);
    expect(swap[0]!.oil).toBeCloseTo(10);
    expect(swap[1]!.gas).toBeCloseTo(10);
    // A real shortfall remains when the only compatible supply runs out.
    expect(allocateFuel([gas, gas], [10, 10], both, [10, 10]).map(fuelTotal)).toEqual([5, 5]);
  });
  it('reaches the physical maximum for priority loads and for all customers over varied plant mixes', () => {
    let seed = 576;
    const draw = (n: number) => {
      seed = Math.imul(1664525, seed) + 1013904223 >>> 0;
      return Math.floor((seed / 2 ** 32) * n);
    };
    for (let trial = 0; trial < 400; trial++) {
      const plants = Array.from({ length: 1 + draw(11) }, () => perFuel(() => draw(9)));
      const demand = plants.map(() => draw(22));
      const priority = demand.map((x) => draw(x + 1));
      const supply = perFuel(() => draw(plants.length * 6));
      const got = allocateFuel(plants, demand, supply, priority);
      // A cut either pays for a fuel at its source or all receivers
      // reachable through that fuel. Enumerate all eight source sets.
      const limit = (target: number[]) => Math.min(...Array.from({ length: 8 }, (_, mask) => {
        const part = (x: ByFuel) => fuels.reduce((s, k, i) => s + (mask & 1 << i ? x[k] : 0), 0);
        return fuelTotal(supply) - part(supply) +
          plants.reduce((s, row, i) => s + Math.min(target[i]!, part(row)), 0);
      }));
      for (const target of [demand, priority]) {
        const served = got.reduce((s, row, i) => s + Math.min(fuelTotal(row), target[i]!), 0);
        expect(served).toBeCloseTo(limit(target), 8);
      }
      for (const k of fuels) {
        expect(got.every((row, i) => row[k] >= 0 && row[k] <= plants[i]![k] + 1e-8)).toBe(true);
        expect(got.reduce((s, x) => s + x[k], 0)).toBeLessThanOrEqual(supply[k] + 1e-8);
      }
      expect(got.every((row, i) => fuelTotal(row) <= demand[i]! + 1e-8)).toBe(true);
    }
  });
  it('exhausts a small reserve without conjuring output at higher prices', () => {
    const country0 = country('AAA', { energyTwh: 100, cleanEnergyTwh: 0 });
    const system = openingFuels([country0]);
    system.fields[0]!.gas.reserves = 20;
    const run = extractFuels(system, [100], p);
    expect(run.market.gas.used).toEqual(20);
    expect(run.market.gas.extracted).toBe(20);
    expect(run.market.gas.price).toBeCloseTo(5);
    expect(extractFuels(system, [10], p).market.gas.price).toBeLessThan(1);
    expect(run.market.gas.revenue).toBeCloseTo(country0.base.fuel, 2);
  });
  it('permits a many-fold expansion if a producer funds development and has enough rock', () => {
    const site = { capacity: 10, reserves: 1e5, resources: 0 };
    const amount = 200 * p.upstream.cost.oil;
    const next = develop(site, 'oil', amount, p);
    expect(next.capacity).toBe(210);
    expect(next.reserves).toBe(site.reserves);
    const remote = { capacity: 0, reserves: 0, resources: 10_000 };
    const opened = develop(remote, 'oil', amount, p);
    expect(opened.capacity).toBeCloseTo(200 / p.upstream.exploration, 8);
    expect(opened.resources + opened.reserves).toBeCloseTo(remote.resources, 9);
    expect(opened.reserves).toBeCloseTo(opened.capacity / p.upstream.decline.oil, 8);
    const last = develop({ ...remote, resources: 5 }, 'oil', amount, p);
    expect(last.reserves).toBe(5);
    expect(last.resources).toBe(0);
  });
  it('reserves the cost of equipment even when extraction consumes no external grid power', () => {
    const order = { robots: 1, compute: 0, food: 0, mines: 0, lithium: 0, retrofit: 0, gas: 10, oil: 0, coal: 5 };
    const unit = { first: 3, cost: 1, cash: 1, twh: 1 };
    const values = { robots: unit, compute: unit, food: unit, mines: unit, lithium: unit, retrofit: unit, ...perFuel(() => ({ ...unit, twh: 0 })) };
    const power = allocateProjects(order, values, 'twh', 0, (x) => x.robots);
    expect(power.robots).toBe(0);
    expect(power.gas).toBe(10);
    const limited = allocateProjects(order, values, 'cash', 2, (x) => fuelTotal(x) + x.robots);
    expect(fuelTotal(limited) + limited.robots).toBeCloseTo(2, 8);
  });
  it('only credits immediately avoidable grid fuel when replacing generation', () => {
    const system = openingFuels(inputs);
    const run = extractFuels(system, system.plants.map(fuelTotal), p);
    const swap = replacementDemand(system, run, 0, p);
    const eligible = fuelTotal(system.plants[0]!) - fuelTotal(system.direct[0]!);
    expect(swap(0, 0)).toBeCloseTo(eligible);
    expect(swap(0, 1e6)).toBe(0);
    expect(swap(0, 0.001)).toBeLessThan(eligible);
  });
  it('brings coal and gas projects into service on independent schedules', () => {
    const grid = inheritedGrid(country('AAA', { powerProjects: [
      { source: 'coalPlant', start: 2028, gw: 1 }, { source: 'thermal', start: 2027, gw: 2 },
    ] }), p);
    expect(grid.schedule.get(2028)!.thermal).toBe(0);
    expect(grid.schedule.get(2028)!.coalPlant).toBeCloseTo(8.76 * p.coalPlant.capacityFactor);
    expect(grid.schedule.get(2027)!.thermal).toBeCloseTo(2 * 8.76 * p.thermal.capacityFactor);
    expect(grid.schedule.get(2027)!.coalPlant).toBe(0);
  });
  it('carries all three energy stocks, production invoices, and export volumes through the full engine', () => {
    const r = simulate(inputs, p);
    expect(errors(r)).toEqual([]);
    const [head, row] = scenarioCsv(r, standard('base'), 'AAA').trim().split(/\r?\n/);
    const keys = head!.split(','), values = row!.split(',');
    expect(keys.length).toBe(values.length);
    for (const k of fuels) expect(Number(values[keys.indexOf(k + '_extracted_twh')])).toBeCloseTo(r.countries.AAA![0]!.fuels[k].extracted, 3);
    r.countries.AAA![1]!.fuels.oil.reserves += 1e6;
    expect(checkInvariants(r).some((i) => i.code === 'fuel-stock')).toBe(true);
  });
  it('keeps task income finite even at vanishingly small positive automation shares', () => {
    expect(combineTasks(1e9, 1e7, 1e-310).effective).toBeCloseTo(1e7, 4);
  });
});
