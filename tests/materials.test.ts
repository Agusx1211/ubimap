import { describe, expect, it } from 'vitest';
import { country, sumOf } from './fixture';
import { reserveYears } from '../src/data/deposits';
import { blockGrade, MineBook, oreContracts } from '../src/model/mine-projects';
import { makeParams } from '../src/model/params';
import { assets, emptyProjects } from '../src/model/construction';
import { equipment } from '../src/data/equipment';
import { metalOutput, referenceMix, usdPerTonne } from '../src/data/metals';
import { resourceSaving, normalPrices } from '../src/model/windfall';
import { existingMines, expansionKwh, openingIndustry, openingMetalStock, kwhByMetal } from '../src/model/extraction';
import {
  clearMetal, equipmentDesign, materialBid, oreGrade, productionMetal, settleOrder,
} from '../src/model/materials';
import {
  baskets, byAsset, closeInventory, metalOffers, metalSalesByType, openingInventory, ordinaryRecipe, priceMix, scrapByMetal, value,
} from '../src/model/metal-mix';

const p = makeParams();

describe('metal markets in tonnes', () => {
  it('distinguishes copper, iron and nickel countries at common benchmark prices', () => {
    const congo = metalOutput('COD'), australia = metalOutput('AUS'), indonesia = metalOutput('IDN');
    expect(congo.mix[2]).toBeGreaterThan(0.95);
    expect(australia.mix[0]).toBeGreaterThan(0.8);
    expect(indonesia.mix[3]).toBeGreaterThan(0.6);
    for (const x of [congo, australia, indonesia]) {
      expect(value(Object.values(x.tonnes), usdPerTonne)).toBeCloseTo(x.latest, 3);
      expect(sumOf(x.mix)).toBeCloseTo(1);
    }
    const copperShock = [1, 1, 3, 1, 1, 1, 1];
    expect(value(congo.mix, copperShock)).toBeGreaterThan(2 * value(australia.mix, copperShock));
  });

  it('calibrates the ordinary basket after deducting actual first-year machinery', () => {
    const supply = [200, 150, 100], machine = [0.2, 0.3, 0.5];
    const weights = ordinaryRecipe(supply, [machine], [100]);
    const mix = priceMix(supply, weights, [machine], [100 / 450], 0.6);
    expect(mix.hardware[0]!).toBeCloseTo(1);
    for (const [j, x] of supply.entries()) {
      expect(mix.relative[j]).toBeCloseTo(1);
      expect(350 * mix.ordinary[j]! + 100 * mix.recipes[0]![j]!).toBeCloseTo(x);
    }
    expect(() => ordinaryRecipe(supply, [machine], [300])).toThrow(/Opening equipment/);
  });

  it('clears each metal separately for different goods and equipment intensities', () => {
    const ordinary = [0.5, 0.3, 0.2], equipment = [0.1, 0.3, 0.6];
    for (const sigma of [0.4, 0.6, 1, 1.4]) {
      const offers = [50, 30, 20], x = 0.45;
      const mix = priceMix(offers, ordinary, [equipment], [x], sigma);
      const q = mix.value / (mix.hardware[0]! + (1 - x) / x * mix.hardware[0]! ** sigma);
      const rest = mix.value - q * mix.hardware[0]!;
      expect(mix.weight(rest, [q])[0]).toBeCloseTo(x);
      expect(value(mix.recipes[0]!, mix.relative)).toBeCloseTo(mix.hardware[0]!);
      expect(value(mix.ordinary, mix.relative)).toBeCloseTo(1);
      expect(mix.relative[2]!).toBeGreaterThan(mix.relative[1]!);
      expect(mix.relative[1]!).toBeGreaterThan(mix.relative[0]!);
      expect(mix.hardware[0]!).toBeGreaterThan(1);
      for (const [j, units] of offers.entries()) {
        expect(mix.ordinary[j]! * rest + mix.recipes[0]![j]! * q).toBeCloseTo(units, 8);
      }
    }
  });

  it('prices a data center and a turbine against their different engineering bills', () => {
    for (const [k, item] of Object.entries(equipment)) {
      expect(item.kg.map((kg, j) => kg * usdPerTonne[j]! / 1000).reduce((a, b) => a + b)).toBeCloseTo(item.cost);
      expect(sumOf(item.weights)).toBeCloseTo(1);
      expect(baskets(p)[assets.indexOf(k as typeof assets[number])]).toEqual(item.weights);
    }
    expect(p.solarMetalPerKw).toBeCloseTo(equipment.solar.cost);
    expect(equipment.compute.kg[2]).toBe(35);
    const materials = [equipment.compute.weights, equipment.wind.weights, equipment.storage.weights];
    const shares = [0.1, 0.2, 0.1];
    // Hold nickel and iron deliveries fixed while copper shipments fall.
    const restricted = referenceMix.map((x, j) => j === 2 ? x / 5 : x);
    const mix = priceMix(restricted, referenceMix, materials, shares, 0.6);
    expect(mix.hardware[0]!).toBeGreaterThan(mix.hardware[1]!);
    const fraction = 1 - sumOf(shares);
    const ratio = shares.map((x, i) => x / (fraction * mix.hardware[i]! ** 0.6));
    const goods = mix.value / (1 + value(ratio, mix.hardware));
    const orders = ratio.map((v) => v * goods);
    for (const [i, weight] of mix.weight(goods, orders).entries()) expect(weight).toBeCloseTo(shares[i]!, 9);
    for (const [j, offered] of restricted.entries()) {
      const equipmentUse = orders.reduce((s, x, i) => s + x * mix.recipes[i]![j]!, 0);
      expect(mix.ordinary[j]! * goods + equipmentUse).toBeCloseTo(offered, 9);
    }
  });

  it('preserves the original contents of a machine until delivery and retirement', () => {
    const c = country('AAA', { computeGw: 0 });
    const opening = openingInventory(c, 0, p);
    const ledger = { pending: emptyProjects(), paid: { ...emptyProjects(), robots: 1 }, completed: emptyProjects(),
      robotLead: 2, timeFactor: 1 };
    const equipment = [0, 0, 1, 0, 0, 0, 0], other = [0, 1, 0, 0, 0, 0, 0];
    const withRecipe = (w: number[]) => w.map((fraction) => byAsset(assets.map(() => fraction)));
    const recipe = { ordinary: other, equipment: withRecipe(equipment) };
    const design = equipmentDesign(1, 1, 1, p);
    const pending = closeInventory(opening, scrapByMetal(opening, p), 1, 0, ledger, { ...emptyProjects(), robots: 100 }, design, recipe, p);
    expect(scrapByMetal(pending, p).retired).toBe(0);
    expect(scrapByMetal(pending, p).pending).toBe(100);
    const switched = { ...recipe, equipment: withRecipe(other) };
    const next = { ...ledger, paid: emptyProjects(), pending: ledger.paid, completed: ledger.paid };
    const installed = closeInventory(pending, scrapByMetal(pending, p), 1, 0, next, emptyProjects(), design, switched, p);
    const scrap = scrapByMetal(installed, p);
    expect(scrap.lots[1]!.available).toBe(0);
    expect(scrap.lots[2]!.available).toBeCloseTo(100 * p.depreciation.robots * p.recoveryRate);
    const waiting = closeInventory(installed, scrap, 0.25, 0,
      { ...ledger, paid: emptyProjects() }, emptyProjects(), design, switched, p);
    expect(waiting[2]!.waiting).toBeCloseTo(0.75 * scrap.available);
  });

  it('prices primary ore, new mines and recycled metal without revaluing physical stocks', () => {
    const c = country('AAA', { computeGw: 0, mining: metalOutput('AUS'), expansionMix: metalOutput('COD').mix });
    const stock = openingMetalStock(100, p);
    const scrap = scrapByMetal(openingInventory(c, stock, p), p);
    const offers = metalOffers([c], [100], [10], [scrap], [0.4]);
    const mix = priceMix(offers.available, referenceMix, [p.metalMix.equipment], [0.2], p.metalMix.substitution);
    const sale = (price: number) => metalSalesByType(offers, mix, price, 1, [1]);
    const a = sale(1), b = sale(10);
    expect(value(a.map((x) => x.recycled), usdPerTonne)).toBeCloseTo(scrap.available * 0.4);
    expect(a[2]!.expansion * usdPerTonne[2]!).toBeGreaterThan(9.5);
    expect(a[0]!.primary * usdPerTonne[0]!).toBeGreaterThan(80);
    for (const [j, x] of b.entries()) {
      expect(x.recycled).toBe(a[j]!.recycled);
      expect(x.primary).toBe(a[j]!.primary);
      expect(x.usdPerTonne).toBeCloseTo(a[j]!.usdPerTonne * 10);
    }
  });

  it('matches the fixed-cash root on both sides of financing and bid limits', () => {
    const normal = materialBid(40, 100);
    const m = { ordinary: [normal], fabrication: [100], tonnesAtReferencePrices: [30], buildings: [10],
      bids: [130], elasticity: 0.3, supply: 0, hardware: [1.15] };
    for (const cash of [20, 120, 400]) for (const price of [0.04, 0.8, 2, 70, 50_000]) {
      const contract = settleOrder(100, 30, 10, 130, price * m.hardware[0]!);
      m.supply = productionMetal(normal, price, price ** (1 - m.elasticity)) +
        30 * m.hardware[0]! * contract.fraction * Math.min(1, cash / contract.cost);
      expect(clearMetal(m, [cash], 1) / price).toBeCloseTo(1, 9);
      expect(contract.cost).toBeLessThanOrEqual(140);
    }
  });
});

describe('resource income and energy', () => {
  it('charges extraction and recycling power against metal tonnes, irrespective of spot prices', () => {
    const copper = country('AAA', { expansionMix: [0, 0, 1, 0, 0, 0, 0] });
    const aluminium = country('BBB', { expansionMix: [0, 1, 0, 0, 0, 0, 0] });
    expect(expansionKwh(copper, p) * usdPerTonne[2]!).toBeCloseTo(7000);
    expect(expansionKwh(aluminium, p) * usdPerTonne[1]!).toBeCloseTo(14000);
    expect(kwhByMetal(p.recyclingMwhPerTonne)[2]! * usdPerTonne[2]!).toBeCloseTo(1700);
    const input = openingIndustry(copper, 100, 1, 1e10, p);
    const scrap = 1e10 / p.ordinaryMetal.life * p.ordinaryMetal.recoveryAtStart;
    expect(input.productionTwh + input.miningTwh + value(referenceMix, input.recycling) * scrap / 1e9).toBeCloseTo(100, 7);
  });

  it('isolates temporary export price gains and pulls back during a bust', () => {
    expect(normalPrices([], 3).metals).toEqual(usdPerTonne.map(() => 1));
    expect(resourceSaving(60, 30, 20, 100, 0.2, 0.6).rate).toBeCloseTo(0.4);
    expect(resourceSaving(100, 0, 0, 100, 0.2, 0.6).rate).toBeCloseTo(0.6);
    expect(resourceSaving(5, 80, 0, 100, 0.2, 0.6).rate).toBe(0);
    expect(resourceSaving(-20, -40, 0, 100, 0.2, 0.6).rate).toBe(0.2);
    expect(resourceSaving(40, 40, 0, 100, 0.2, 0.6).rate).toBe(0.2);
    expect(resourceSaving(40, 5, 10, 100, 0.2, 0).rate).toBe(0.2);
  });
});

describe('mine expansion and design choices', () => {
  it('conserves mining energy in the base year and requires actual extraction for future ore decline', () => {
    const x = openingIndustry(country('AAA'), 100, 1, 0, p);
    const a = existingMines(x, 0, 1, p);
    expect(x.productionTwh + a.twh).toBeCloseTo(100);
    expect(a.production).toBeCloseTo(x.output);
    expect(existingMines(x, x.output * 100, 1e5, p).production).toBeLessThan(x.output);
    const years = reserveYears[2]!;
    const grade = oreGrade(12, 15, 50, p, years);
    expect(blockGrade(12 + 15 / years, 1e-8, 50, p.processing.oreElasticity)).toBeCloseTo(grade, 8);
    expect(oreGrade(12, 30, 50, p, years)).toBeGreaterThan(grade);
  });

  it('rewards productive mine locations and avoids treating unfunded capacity as supply', () => {
    const offer = { country: country('AAA', { mineralPotential: 100 / p.worldMetalSales }), position: new MineBook().opening,
      productivity: 1, power: 1, cash: 100, fill: 1, plant: 1, gridPerKwh: 0, annualPlant: 0.4, tariff: 0 };
    const relative = referenceMix.map(() => 1);
    const needs = { ordinary: 350, equipment: 0, credit: 0, bill: 0, scrap: 10, conventional: 100 };
    const projects = oreContracts([offer, { ...offer, productivity: 2 }], relative, needs, p);
    expect(projects[1]!.order).toBeGreaterThan(projects[0]!.order);
    const without = oreContracts([offer, { ...offer, cash: 0 }], relative, needs, p);
    expect(without[1]!.order).toBe(0);
    expect(without[0]!.clearing).toBeGreaterThan(projects[0]!.clearing);
    expect(without[0]!.operatingPrice).toBeCloseTo(projects[0]!.operatingPrice);
  });

  it('saves metal at an increasing marginal workshop cost', () => {
    const plain = equipmentDesign(1, 1, 2, p);
    expect(plain.intensity).toBe(1);
    expect(plain.rework).toBe(0);
    const effort = (x: number) => equipmentDesign(x, 2, 2, p);
    const h = effort(3), high = effort(100), before = effort(3 - 1e-4), after = effort(3 + 1e-4);
    expect(high.intensity).toBeLessThan(h.intensity);
    expect(high.rework).toBeGreaterThan(h.rework);
    expect((after.rework - before.rework) / (before.intensity - after.intensity)).toBeCloseTo(2, 6);
    expect(equipmentDesign(3, 5, 2, p).intensity).toBeGreaterThan(h.intensity);
  });
});
