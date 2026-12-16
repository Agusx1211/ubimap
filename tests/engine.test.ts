import { foodTechnology } from '../src/model/food-plants';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildInputs, makeParams, simulate, type CountryYear, type Pace, type SimulationResult } from '../src/model';
import { extractFuels, openingFuels } from '../src/model/fuel';
import { equipment } from '../src/data/equipment';
import { at, errors, sumOf, toyWorld } from './fixture';

const rowsAt = (r: SimulationResult, t: number): CountryYear[] => r.inputs.map((c) => r.countries[c.iso3]![t]!);
const energyUsed = (row: CountryYear) => sumOf(Object.values(row.energy.demand));

describe('input checks', () => {
  it('refuses a world whose shares do not add up', () => {
    const world = toyWorld();
    world[0]!.aiModelShare = 0.5;
    expect(() => simulate(world, makeParams())).toThrow(/AI model owner shares/);
  });
  it('refuses a world that owes itself money', () => {
    const world = toyWorld();
    world[1]!.netForeignAssets += 5e11;
    expect(() => simulate(world, makeParams())).toThrow(/net foreign assets/);
  });
  it('refuses sectors that do not sum to GDP', () => {
    const world = toyWorld();
    world[2]!.base.food *= 3;
    expect(() => simulate(world, makeParams())).toThrow(/sectors do not sum/);
  });
  it('refuses physically impossible energy and labour figures', () => {
    const clean = toyWorld();
    clean[0]!.cleanEnergyTwh = clean[0]!.energyTwh * 2;
    expect(() => simulate(clean, makeParams())).toThrow(/more clean energy than energy used/);
    const labour = toyWorld();
    labour[3]!.laborForce = labour[3]!.pop * 1.1;
    expect(() => simulate(labour, makeParams())).toThrow(/labour force/);
  });
});

describe('engine on a toy world', () => {
  const base = simulate(toyWorld(), makeParams('base'));

  for (const pace of ['slow', 'base', 'fast'] as Pace[]) {
    for (const on of [false, true]) {
      it(`keeps every account and physical limit at ${pace} pace with other technologies ${on ? 'on' : 'off'}`, () => {
        const r = simulate(toyWorld(), makeParams(pace, { fusion: on, energyToCalories: on, lifeExtension: on, blocPooling: on }));
        expect(errors(r).slice(0, 5)).toEqual([]);
      });
    }
  }

  it('settles fuel trade from unrounded individual invoices even when the net flow is tiny', () => {
    const p = makeParams('base', { fusion: true, energyToCalories: true, lifeExtension: true, blocPooling: true }, { metalStockDays: 0 });
    const run = simulate(toyWorld(), p);
    expect(errors(run)).toEqual([]);
    for (const rows of Object.values(run.countries)) for (const row of rows) {
      const fuels = Object.values(row.fuels);
      const receipts = sumOf(fuels.map((f) => f.revenue));
      const purchases = sumOf(fuels.map((f) => f.purchases));
      expect(row.netExports.fuel).toBe(receipts - purchases);
    }
  });

  it('starts from today: prices at 1, no robots, no AI workers, no surplus, no UBI', () => {
    const world0 = base.world[0]!;
    for (const p of Object.values(world0.prices)) expect(Math.abs(p - 1)).toBeLessThan(0.03);
    for (const row of rowsAt(base, 0)) {
      expect(row.robots).toBe(0);
      expect(row.aiWorkers).toBe(0);
      expect(row.displacement).toBe(0);
      expect(row.ubiPool).toBe(0);
      const revenue = sumOf(Object.values(row.revenue));
      expect(Math.abs(revenue - row.publicSpending) / row.gni).toBeLessThan(1e-9);
      expect(row.physicalRegime).toBe('humans_only');
      expect(row.cognitiveRegime).toBe('humans_only');
    }
  });

  it('collects in the first year what each state collects today', () => {
    base.inputs.forEach((c) => {
      const row = base.countries[c.iso3]![0]!;
      expect(sumOf(Object.values(row.revenue)) / row.gdp).toBeGreaterThan(c.revenueShare * 0.9);
      expect(sumOf(Object.values(row.revenue)) / row.gdp).toBeLessThan(c.revenueShare * 1.1);
    });
  });

  it('with no automation nobody gets a UBI and nothing is displaced', () => {
    const r = simulate(toyWorld(), makeParams('base', {}, { cognitiveMidYear: 3000, physicalMidYear: 3000, endYear: 2030 }));
    expect(errors(r)).toEqual([]);
    for (const iso3 of Object.keys(r.countries)) {
      expect(at(r, iso3, 2030).ubiPerPerson).toBe(0);
      expect(at(r, iso3, 2030).displacement).toBeLessThan(1e-12);
      expect(at(r, iso3, 2030).robots).toBeLessThan(1e-6);
    }
  });

  it('pays UBI only out of a budget surplus, and never collects more than is earned', () => {
    const share = base.params.ubiShareOfSurplus;
    for (const iso3 of Object.keys(base.countries)) {
      for (const row of base.countries[iso3]!) {
        const revenue = sumOf(Object.values(row.revenue));
        expect(row.ubiPool).toBeLessThanOrEqual(share * Math.max(0, revenue - row.publicSpending) * (1 + 1e-9) + 1e-3);
        expect(revenue).toBeLessThan(row.gni);
      }
    }
  });

  it('only buys workshop output that can be paid for and powered, at a clearing price', () => {
    for (const [t, w] of base.world.entries()) {
      const { auction, buildTwh, robots, grid } = w.build;
      const rows = rowsAt(base, t);
      expect(robots.ordered).toBeLessThanOrEqual(robots.bid * auction.volume * (1 + 1e-9) + 1e-6);
      expect(grid.ordered).toBeLessThanOrEqual(grid.bid * auction.volume * (1 + 1e-9) + 1e-6);
      expect(w.computeBuiltGw).toBeCloseTo(sumOf(rows.map((r) => r.projects.paid.compute)), 6);
      expect(buildTwh).toBeLessThanOrEqual(auction.availableTwh * (1 + 1e-9));
      const unit = sumOf(base.inputs.map((c) => c.base.mineral)) / base.params.worldMetalSales;
      // Price each motor and frame against its own recipe. The world
      // average also contains power plants, batteries and computers.
      const power = 1 - base.params.metalMix.substitution;
      const motor = sumOf(w.metals.map((q, k) => equipment.robots.weights[k]! * q.price ** power)) ** (1 / power);
      expect(w.robotPrice).toBeCloseTo(w.robotCost * auction.multiplier +
        unit * (motor - 1) * base.params.robotMetal * w.design.intensity, 6);
      expect(auction.bids * auction.volume).toBeLessThanOrEqual(auction.workshops * (1 + 1e-9));
    }
  });

  it('supplies every TWh it uses and keeps solar within the land each country allows', () => {
    base.years.forEach((_, t) => {
      rowsAt(base, t).forEach((row, i) => {
        expect(sumOf(Object.values(row.energy.supply))).toBeCloseTo(energyUsed(row), 6);
        expect(row.energy.capacity.solar + row.energy.hostedTwh).toBeLessThanOrEqual(base.inputs[i]!.solarPotentialTwh * (1 + 1e-9));
      });
      const delivered = sumOf(rowsAt(base, t).map((r) => r.energy.capacity.imported));
      const generated = sumOf(rowsAt(base, t).map((r) => r.energy.hostedTwh));
      const contracts = rowsAt(base, t).flatMap((r) => r.energy.links);
      expect(sumOf(contracts.map((l) => l.sent))).toBeCloseTo(generated, 6);
      expect(sumOf(contracts.map((l) => l.delivered))).toBeCloseTo(delivered, 6);
      // Toy sites coincide, so losses are just the two converters.
      expect(delivered).toBeCloseTo(generated * (1 - base.params.energyImport.lossPerTerminal) ** 2, 6);
    });
  });

  it('a country with no room for solar buys energy from farms abroad, and the host is paid for it', () => {
    const dense = at(base, 'CCC', 2046);
    expect(dense.energy.capacity.imported).toBeGreaterThan(dense.energy.capacity.solar);
    expect(dense.energy.energyRoyalties).toBeLessThan(0);
    const host = at(base, 'BBB', 2046);
    expect(host.energy.hostedTwh).toBeGreaterThan(0);
    expect(host.energy.energyRoyalties).toBeGreaterThan(0);
  });

  it('uses extracted fuel, with a falling share and a price sensitive to equipment demand', () => {
    for (const w of base.world) expect(w.backstopShare.fuel).toBeLessThan(1e-9);
    const fossilShare = (year: number) => {
      const rows = rowsAt(base, base.years.indexOf(year));
      return sumOf(rows.map((r) => r.energy.supply.fossil)) / sumOf(rows.map(energyUsed));
    };
    expect(fossilShare(2044)).toBeLessThan(fossilShare(2026) * 0.5);
    // Hold extraction capacity fixed. A transition that cuts fuel orders
    // releases supply and lowers the clearing price. In a long run, fields
    // can also retire, so the calendar date alone does not set the price.
    const inputs = toyWorld(), supply = openingFuels(inputs), p = makeParams();
    const demand = inputs.map((c) => c.energyTwh - c.cleanEnergyTwh);
    const opening = extractFuels(supply, demand, p);
    const halfway = extractFuels(supply, demand.map((x) => x / 2), p);
    expect(opening.price).toBeCloseTo(1, 10);
    expect(halfway.price).toBeCloseTo(0.5 ** (1 / p.supplyElasticity.fuel), 10);
    expect(halfway.available).toBe(opening.available);
    expect(halfway.price).toBeLessThan(opening.price);
    for (const [t, year] of base.world.entries()) {
      const burned = sumOf(rowsAt(base, t).map((r) => r.energy.supply.fossil));
      expect(burned).toBeLessThanOrEqual(year.extractionLimitTwh * (1 + 1e-9));
      const gas = year.fuels.gas;
      if (gas.available) {
        const load = gas.requested / gas.available;
        expect(gas.price).toBeCloseTo(load > 1 ? load : load ** (1 / p.supplyElasticity.fuel), 8);
      }
      const next = base.world[t + 1];
      if (next) expect(year.remainingFuelTwh - next.remainingFuelTwh).toBeCloseTo(burned, 5);
    }
    for (const [t, year] of base.world.entries()) {
      const capacities = rowsAt(base, t).map((r) => Math.min(r.fuels.gas.reserves, r.fuels.gas.capacity));
      expect(year.extractionLimitTwh).toBeCloseTo(sumOf(capacities), 7);
      expect(year.fuels.gas.extracted).toBeCloseTo(year.fuels.gas.used, 7);
    }
  });

  it('refuses a solar potential that would not fit in the country', () => {
    const world = toyWorld();
    world[2]!.solarPotentialTwh = 5_000;
    expect(() => simulate(world, makeParams())).toThrow(/solar potential would cover/);
  });

  it('uses less energy per dollar as methods improve, but more energy in total as output grows', () => {
    expect(base.world.at(-1)!.energyPerDollar).toBeLessThan(base.world[0]!.energyPerDollar * 0.6);
    const total = (t: number) => sumOf(rowsAt(base, t).map(energyUsed));
    expect(total(base.years.length - 1)).toBeGreaterThan(total(0) * 1.5);
  });

  it('automation reaches the ready country first and the unready one later', () => {
    const start = (iso3: string) => base.countries[iso3]!.find((x) => x.ubiProgram.state !== 'none')?.year ?? Infinity;
    expect(start('AAA')).toBeLessThan(start('DDD'));
    expect(at(base, 'AAA', 2034).displacement).toBeGreaterThan(at(base, 'DDD', 2034).displacement);
    // A prototype proving viable can prompt simultaneous first orders.
    // Compare the year powered robots actually perform 1% of the work.
    const uptake = (iso3: string) => base.countries[iso3]!.find((x) => x.physicalAutomated >= 0.01)?.year ?? Infinity;
    expect(uptake('AAA')).toBeLessThan(uptake('DDD'));
    expect(Math.max(...base.countries.DDD!.map((x) => x.physicalAutomated))).toBeGreaterThan(0.01);
  });

  it('robots and compute become more efficient while AI rents respond to supply', () => {
    expect(base.world.at(-1)!.robotCost).toBeLessThan(base.world[0]!.robotCost / 3);
    expect(base.world.at(-1)!.computeKwPerWorker).toBeLessThan(base.world[0]!.computeKwPerWorker / 100);
    for (const [t, w] of base.world.entries()) {
      if (w.aiPrice <= 0) continue;
      const rows = rowsAt(base, t);
      const active = sumOf(rows.map((r) => r.energy.demand.compute)) / base.params.computeTwhPerGw;
      const workers = sumOf(rows.map((r) => r.aiWorkers));
      expect(workers * w.computeKwPerWorker / (active * 1e6)).toBeCloseTo(1, 8);
      expect(sumOf(rows.map((r) => r.income.ai)) / (workers * w.aiPrice)).toBeCloseTo(1, 8);
    }
  });

  it('when AI takes office work, people move toward physical work while it pays more', () => {
    const before = at(base, 'AAA', 2026);
    const after = at(base, 'AAA', 2034);
    expect(after.payPhysical).toBeGreaterThan(after.payThinking);
    expect(after.thinkerShare).toBeLessThan(before.thinkerShare);
  });

  it('machines end up with most of the income where they do most of the work', () => {
    const row = at(base, 'AAA', 2050);
    expect(row.displacement).toBeGreaterThan(0.8);
    expect(row.income.human / row.gni).toBeLessThan(0.25);
    expect(row.income.robots / row.gni).toBeGreaterThan(0.2);
  });

  it('can close new cross-border funding without erasing old foreign income', () => {
    const params = makeParams('base', {}, { endYear: 2045, externalScale: 0 });
    const run = simulate(toyWorld(), params);
    expect(errors(run)).toEqual([]);
    const rows = Object.values(run.countries).flat();
    expect(rows.some((r) => r.foreignIncome > 0)).toBe(true);
    expect(rows.every((r) => r.currentAccount === 0 && r.financing.position.phase === 'clear')).toBe(true);
  });

  it('net foreign assets at cost move only by what each country lends or borrows', () => {
    for (const iso3 of Object.keys(base.countries)) {
      const rows = base.countries[iso3]!;
      for (let t = 1; t < rows.length; t++) {
        expect(Math.abs(rows[t]!.netForeignAssets - rows[t - 1]!.netForeignAssets - rows[t - 1]!.currentAccount) / rows[t]!.gni).toBeLessThan(1e-9);
      }
    }
  });

  it('everything produced is consumed, invested or sold abroad', () => {
    for (const row of rowsAt(base, base.years.indexOf(2040))) {
      const invested = row.uses.structures + row.uses.robots + row.uses.compute + row.uses.energy + row.uses.processing;
      expect(Math.abs(invested - row.investment) / row.gni).toBeLessThan(1e-9);
      expect(Math.abs(row.gdp - row.uses.consumption - invested - row.uses.netExports) / row.gni).toBeLessThan(1e-6);
    }
  });

  it('fusion provides firm energy on physical sites and avoids a population-based quota', () => {
    const params = makeParams('fast', { fusion: true });
    const r = simulate(toyWorld(), params);
    expect(errors(r)).toEqual([]);
    const last = rowsAt(r, r.years.length - 1);
    const fusion = sumOf(last.map((row) => row.energy.capacity.fusion));
    expect(fusion).toBeGreaterThan(0);
    for (const [i, row] of last.entries()) {
      const expected = row.energy.capacity.fusion * params.fusion.km2PerGw / (8.76 * params.fusion.capacityFactor);
      expect(row.district.fusionKm2).toBeCloseTo(expected, 7);
      expect(row.district.fusionKm2).toBeLessThanOrEqual(r.inputs[i]!.landKm2 * (1 + 1e-10));
    }
    const without = simulate(toyWorld(), makeParams('fast'));
    expect(sumOf(rowsAt(without, without.years.length - 1).map((row) => row.energy.capacity.fusion))).toBe(0);
    expect(r.world.at(-1)!.gdp).toBeGreaterThanOrEqual(without.world.at(-1)!.gdp * 0.999);
  });

  it('synthetic food needs working plants and lowers the clearing price', () => {
    // With slower automation, enough power and workshop capacity
    // are available in this fixture for profitable food orders. Merely
    // making the process possible need not cause a purchase.
    const p = makeParams('slow', { energyToCalories: true });
    const demo = foodTechnology(0.5);
    p.foodKwhPerDollar = demo.kwh;
    p.processing = { ...p.processing, foodCapital: demo.capital };
    const calories = simulate(toyWorld(), p);
    expect(calories.world.some((w) => w.backstopShare.food > 0)).toBe(true);
    expect(calories.world.filter((w) => w.year === calories.params.startYear).every((w) => w.backstopShare.food === 0)).toBe(true);
    // Hold each year's incomes and agricultural supply curve fixed. Over
    // decades a change in energy investment also changes both of these.
    for (const w of calories.world) {
      if (w.backstopShare.food > 1e-8) expect(w.prices.food).toBeLessThan(w.farmOnlyPrice);
      else expect(w.prices.food).toBeCloseTo(w.farmOnlyPrice, 6);
    }
  });

  it('life extension increases the final population', () => {
    const life = simulate(toyWorld(), makeParams('base', { lifeExtension: true }));
    expect(life.world.at(-1)!.pop).toBeGreaterThan(base.world.at(-1)!.pop);
  });

  it('a faster capability path raises early output', () => {
    const fast = simulate(toyWorld(), makeParams('fast'));
    const slow = simulate(toyWorld(), makeParams('slow'));
    const gdp = (r: SimulationResult, year: number) => r.world[r.years.indexOf(year)]!.gdp;
    expect(gdp(fast, 2038)).toBeGreaterThan(gdp(base, 2038));
    expect(gdp(slow, 2038)).toBeLessThan(gdp(base, 2038));
  }, 15_000);

  it('pooling pays every bloc member the same nominal UBI', () => {
    const r = simulate(toyWorld(), makeParams('base', { blocPooling: true }));
    const c = at(r, 'CCC', 2040);
    const d = at(r, 'DDD', 2040);
    expect(c.ubiPool / c.pop).toBeCloseTo(d.ubiPool / d.pop, 6);
    expect(c.transfers + d.transfers).toBeCloseTo(0, 3);
    expect(d.ubiPerPerson).toBeGreaterThan(at(base, 'DDD', 2040).ubiPerPerson);
  });
});

describe.runIf(existsSync('data/build/dataset.json'))('engine on the real dataset', () => {
  const dataset = existsSync('data/build/dataset.json') ? JSON.parse(readFileSync('data/build/dataset.json', 'utf8')) : undefined;
  const cases = (['slow', 'base', 'fast'] as Pace[]).flatMap((pace) =>
    Array.from({ length: 16 }, (_, mask) => ({
      pace, mask, toggles: { fusion: !!(mask & 1), energyToCalories: !!(mask & 2), lifeExtension: !!(mask & 4), blocPooling: !!(mask & 8) },
    })));
  it.each(cases)('balances every account for $pace with toggle combination $mask', ({ pace, toggles }) => {
    const params = makeParams(pace, toggles);
    const r = simulate(buildInputs(dataset, dataset.geo, params), params);
    expect(r.years).toHaveLength(75);
    expect(r.years.at(-1)).toBe(2100);
    expect(errors(r).slice(0, 5), `${pace} ${JSON.stringify(toggles)}`).toEqual([]);
  }, 60_000);

  it('base-year world looks like today', () => {
    const params = makeParams('base');
    const r = simulate(buildInputs(dataset, dataset.geo, params), params);
    for (const p of Object.values(r.world[0]!.prices)) expect(Math.abs(p - 1)).toBeLessThan(0.05);
    for (const share of ['makerShare', 'chipShare', 'aiModelShare', 'mineralPotential'] as const) expect(sumOf(r.inputs.map((c) => c[share]))).toBeCloseTo(1, 9);
    expect(sumOf(r.inputs.map((c) => c.netForeignAssets)) / 1e14).toBeCloseTo(0, 6);
    // today's energy and workforce, within what the sources say
    const energy = sumOf(r.inputs.map((c) => c.energyTwh));
    expect(energy).toBeGreaterThan(50_000);
    expect(energy).toBeLessThan(95_000);
    expect(sumOf(r.inputs.map((c) => c.laborForce))).toBeGreaterThan(2.9e9);
    expect(r.world[0]!.energyPerDollar).toBeGreaterThan(0.15);
    expect(r.world[0]!.energyPerDollar).toBeLessThan(0.6);
    for (const row of r.inputs.map((c) => r.countries[c.iso3]![0]!)) expect(row.ubiPool).toBe(0);
  }, 60_000);

  it('respects a ten percent land release even in the fast case', () => {
    const params = makeParams('fast');
    params.solar.access = 0.1;
    const r = simulate(buildInputs(dataset, dataset.geo, params), params);
    const land = sumOf(r.inputs.map((c) => c.landKm2));
    for (let t = 0; t < r.years.length; t++) expect(sumOf(r.inputs.map((c) => r.countries[c.iso3]![t]!.energy.solarLandKm2)) / land).toBeLessThan(0.1);
  }, 60_000);
});
