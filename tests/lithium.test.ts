import { describe, expect, it } from 'vitest';
import { checkLithium, lithiumBenchmark as base, lithiumDeposit, lithiumMwh } from '../src/data/lithium';
import { ISO3_LIST } from '../src/data/countries';
import { checkInvariants, makeParams, simulate } from '../src/model';
import { baseLithium, clearLithium, openingBatteries, ordinaryLithium, packInputs } from '../src/model/batteries';
import { developLithium, lithiumProjects, lithiumWork, type LithiumSite } from '../src/model/lithium';
import { errors, toyWorld, country } from './fixture';
import { scenarioCsv } from '../src/app/export';
import { standard } from '../src/app/scenario';
import { batteryPanel } from '../src/app/battery-panel';

const p = makeParams();
const pack = packInputs(120, p);
const brine = lithiumDeposit('ARG')!, hard = lithiumDeposit('AUS')!;
const c = country('BBB', { lithium: hard });
const stock = openingBatteries(c);

describe('lithium extraction and development', () => {
  it('distinguishes operating output, reserves, disclosed resources and withheld data', () => {
    checkLithium();
    const sites = ISO3_LIST.map(lithiumDeposit);
    expect(sites.filter(Boolean)).toHaveLength(25);
    expect(base.production).toBe(260380);
    expect(lithiumDeposit('USA')!.production).toBeNull();
    expect(lithiumDeposit('BOL')!.reserve).toBe(0);
    expect(lithiumDeposit('BOL')!.resource).toBe(23e6);
    expect(stock.capacity).toBe(92000);
    expect(stock.reserves).toBe(8.4e6);
    expect(stock.undeveloped).toBe(1.6e6);
    expect(sites.reduce((s, d) => s + (d?.reserve ?? 0), 0)).toBeCloseTo(35.97e6, 4);
    expect(sites.reduce((s, d) => s + (d?.resource ?? 0), 0)).toBe(145031000);
    expect(lithiumMwh(hard, p.electricEquivalent)).toBeGreaterThan(lithiumMwh(brine, p.electricEquivalent));
  });

  it('subtracts the opening grid segment from all lithium use and battery recycling', () => {
    const start = baseLithium([c], p);
    const share = stock.capacity / base.worldMine;
    expect(start.ordinary[0]! + start.grid).toBeCloseTo(base.worldUse * share, 8);
    expect(start.ordinary[0]! * start.cellShare + start.grid).toBeCloseTo(base.worldUse * base.batteryShare * share, 8);
  });

  it('pays first for uncommitted reserves, then develops more expensive deposits at delivery', () => {
    const { cost } = hard, wear = p.processing.wear;
    // Already booked reserves cover the remaining life of the active plant.
    const committed = stock.capacity / wear;
    const field = { ...stock, reserves: committed, undeveloped: 1000 };
    const expense = cost * p.upstream.exploration * 10;
    const delivered = developLithium(hard, field, stock.capacity, expense, p);
    expect(delivered.added).toBeCloseTo(10, 7);
    expect(delivered.converted).toBeCloseTo(10 / wear, 7);
    const conventional = developLithium(hard, stock, 0, expense, p);
    expect(conventional.added).toBeCloseTo(30);
    expect(conventional.converted).toBe(0);
    const limit = developLithium(hard, field, stock.capacity, 1e15, p);
    expect(limit.converted).toBeCloseTo(1000);
    expect(limit.added).toBeCloseTo(1000 * wear, 7);
  });

  it('limits extraction to available equipment and ore, and sells existing stocks first', () => {
    const work = (reserves: number, stored: number) => lithiumWork([c], [{ ...stock, reserves, primaryStock: stored }], 1e6, 1e6, p)[0]!;
    expect(work(2e5, 0).quantity).toBe(stock.capacity);
    expect(work(23000, 0).quantity).toBe(23000);
    expect(work(23000, 3e6)).toEqual({ twh: 0, quantity: 0 });
    expect(work(0, 0).quantity).toBe(0);
  });

  it('makes rival sites bid into one shortage, and counts pending facilities in advance', () => {
    const candidate: LithiumSite = { deposit: brine, opening: openingBatteries(country('AAA', { lithium: brine })),
      mined: 23000, pending: 0, price: 1, powerPerKwh: 0.06, hurdle: 0.08 };
    const bid = (x: LithiumSite[]) => lithiumProjects(x, 0, 800, 0, pack, p);
    const one = bid([candidate])[0]!;
    const pair = bid([candidate, candidate]);
    expect(one.order).toBeGreaterThan(0);
    expect(one.twh).toBeGreaterThan(0);
    expect(pair[0]!.order).toBeCloseTo(pair[1]!.order);
    expect(pair[0]!.order + pair[1]!.order).toBeLessThan(one.order);
    const pending = one.order * 1.05;
    const waiting = bid([{ ...candidate, pending }])[0]!;
    expect(waiting.order).toBeCloseTo(0);
    expect(waiting.twh).toBe(0);
    const expansion = developLithium(brine, candidate.opening, candidate.mined, pending, p);
    expect(waiting.pendingTwh).toBeCloseTo(expansion.added * lithiumMwh(brine, p.electricEquivalent) / 1e6, 9);
    expect(waiting.pendingTwh).toBeGreaterThan(0);
    expect(bid([{ ...candidate, powerPerKwh: 100 }])[0]!.order).toBe(0);
    expect(bid([{ ...candidate, price: 100 }])[0]!.order).toBe(0);
  });
});

describe('battery input auction', () => {
  it('reproduces the external price elasticity locally and an observed crossover at opening cost', () => {
    const p0 = base.reference, q0 = 240000;
    const ratio = ordinaryLithium(q0, p0 * 1.01, p) / q0;
    expect((ratio - 1) / 0.01).toBeCloseTo(-0.11, 10);
    expect(pack.switchPrice / base.lce).toBeGreaterThan(20000);
    expect(pack.switchPrice / base.lce).toBeLessThan(23000);
  });

  it('uses the battery threshold only for grid demand and never caps what other consumers can bid', () => {
    const clear = (primary: number, competing: number, gwh: number) => clearLithium({ primary, recycled: 0, competing }, gwh, pack, p);
    const low = clear(1e6, 1e5, 1000);
    expect(low.lithiumShare).toBe(1);
    expect(low.price).toBeLessThan(pack.switchPrice);
    const mixed = clear(130000, 1e5, 1000);
    expect(mixed.lithiumShare).toBeGreaterThan(0);
    expect(mixed.lithiumShare).toBeLessThan(1);
    expect(mixed.price).toBe(pack.switchPrice);
    const costly = clear(60000, 2e5, 1000);
    expect(costly.price).toBeGreaterThan(pack.switchPrice);
    expect(costly.grid).toBe(0);
    expect(costly.chemical).toBeCloseTo(pack.alternate);
    expect(clear(0, 0, 1000).lithiumShare).toBe(0);
    expect(clear(0, 2e5, 1000).other).toBe(0);
    expect(clear(130000, 1e5, 100).lithiumShare).toBe(1);
  });

  it('settles a budget-limited grid order on the steep part of the lithium supply curve', () => {
    const scenario = makeParams();
    scenario.lithium.alternativePremium = 1.5;
    const expensive = packInputs(120, scenario);
    const price = 1_000_000;
    const demand = (chemical: number) => 1000 * 120 / (120 + chemical);
    const tonnes = p.lithium.tonnesPerGwh;
    const target = demand(price * tonnes / 1e6);
    const primary = target * tonnes * (1 + base.reference * p.metalStockDays / 365 / price);
    const offer = { primary, recycled: 0, competing: 300000 };
    const sale = clearLithium(offer, demand, expensive, scenario);
    expect(sale.price).toBeCloseTo(price, 5);
    expect(sale.grid / tonnes).toBeCloseTo(target, 8);
    expect(sale.other).toBe(0);
    expect(sale.lithiumShare).toBe(1);
    expect(clearLithium(offer, target, expensive, scenario).price).toBeCloseTo(price, 4);
  });

  it('balances 480 heterogeneous offers, including empty stocks and zero inventory target', () => {
    for (const days of [0, 26, 90]) for (const stock of [0, 1, 15000, 375000, 1e7]) {
      for (const recovered of [0, 55000]) for (const competing of [0, 10, 250000, 6e6]) {
        for (const gwh of [0, 1, 100, 1e5]) {
          const scenario = { ...p, metalStockDays: days };
          const sale = clearLithium({ primary: stock, recycled: recovered, competing }, gwh, pack, scenario);
          const volume = sale.grid + sale.other;
          expect(volume).toBeCloseTo(sale.primarySold + sale.recoveredSold, 6);
          expect(volume).toBeLessThanOrEqual(stock + recovered + 1e-6);
          expect(sale.grid).toBeLessThanOrEqual(gwh * p.lithium.tonnesPerGwh + 1e-7);
          expect(sale.other).toBeCloseTo(ordinaryLithium(competing, sale.price, p), 5);
          expect(sale.price).toBeGreaterThanOrEqual(0);
          expect(sale.recoveredSold).toBeCloseTo(Math.min(recovered, volume), 6);
          if (sale.price > 0) expect(volume).toBeCloseTo((stock + recovered) * sale.price / (sale.price + base.reference * days / 365), 5);
        }
      }
    }
  });

  it('links output, power, purchases and actual installation dates in a regional economy', () => {
    const inputs = toyWorld();
    inputs[0]!.lithium = brine;
    inputs[1]!.lithium = hard;
    const result = simulate(inputs, makeParams('base', {}, { endYear: 2043 }));
    expect(errors(result)).toEqual([]);
    const stored = result.world.map((w) => w.batteries);
    expect(stored[0]!.installedTonnes).toBe(0);
    expect(stored[0]!.recoveredTonnes).toBe(0);
    expect(stored.some((year) => year.recoveredTonnes > 0)).toBe(true);
    expect(stored.some((year) => year.inTransitTonnes > 0)).toBe(true);
    expect(stored.some((year) => year.otherTonnes > 0)).toBe(true);
    const r = result.countries.BBB![0]!;
    expect(r.lithium.extracted).toBeGreaterThan(0);
    expect(r.lithium.miningTwh).toBeCloseTo(r.lithium.extracted * lithiumMwh(hard, p.electricEquivalent) / 1e6);
    expect(batteryPanel(result.world[0]!, [r], inputs[1])).toContain('Price where grid buyers switch');
    const csv = scenarioCsv(result, standard('base'), 'BBB');
    expect(csv).toContain('lithium_mined_tonnes');
    const altered = structuredClone(result);
    altered.countries.BBB![0]!.lithium.delivered += 10;
    altered.countries.AAA![1]!.lithium.reserves += 10_000;
    const checks = checkInvariants(altered);
    expect(checks.some((x) => x.code === 'battery-metal')).toBe(true);
    expect(checks.some((x) => x.code === 'battery-schedule')).toBe(true);
  });
});
