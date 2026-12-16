import { describe, expect, it } from 'vitest';
import { country } from './fixture';
import { makeParams } from '../src/model/params';
import { powerMarket } from '../src/model/energy';
import { minePower } from '../src/model/mine-power';
import { bidPrice } from '../src/model/bid-price';
import { orePurchases, oreSales } from '../src/model/materials';
import { seasonalSupply } from '../src/model/seasonal';

const p = makeParams();
const base = { ordinary: 50, equipment: 0, bill: 0, credit: 0, scrap: 10, conventional: 40 };
const supply = { primary: 30, expansion: 10, recycling: 10 };
const absent = { twh: 0, revenue: 0 };
const equal = { twh: 10, revenue: 10 };

function grid(clean: number, thermal = 0, panels = 0) {
  const market = powerMarket({
    homes: 10, essentialHomes: 10, essentialIndustry: 10, productionAt: () => 40, industryRevenue: 40,
    outputAt: (_, k) => k / 40, robots: 0, robotBuilding: 4, infrastructure: 6,
    primary: { twh: 30, revenue: 30 }, expansion: equal, recycling: equal, food: absent, compute: absent, lithium: absent,
  });
  return seasonalSupply(market, [country('AAA')], 0, [], panels, clean, 0, thermal, p);
}

describe('metal orders and dispatch', () => {
  it('finds positive prices near flat portions and when the limiting order changes', () => {
    for (const q of [1e-12, 0.4, 1, 16, 1e10]) {
      const match = bidPrice((v) => Math.min(1, Math.log(q / v)), 1, 1);
      expect(match / q).toBeCloseTo(1, 10);
    }
    expect(() => bidPrice(() => 1, 0, 1)).toThrow(/positive/);
  });

  it('holds the initial price for calibration and preserves unconstrained output', () => {
    const full = minePower([grid(110)], [0], [supply], base, 1, 2, p);
    expect(full.price).toBeCloseTo(1, 9);
    expect(full.energyUse[0]!.powered.primary).toBe(1);
    const opening = minePower([grid(70)], [0], [supply], base, 1, 4, p, true);
    expect(opening.price).toBe(1);
    expect(opening.energyUse[0]!.powered.primary).toBeCloseTo(0.5);
  });

  it('satisfies both demand curves and pays for extra mine hours with other output', () => {
    const region = grid(70);
    const previous = region.dispatch(0);
    const result = minePower([region], [0], [supply], base, 1, 1, p);
    const actual = result.energyUse[0]!;
    expect(result.price).toBeGreaterThan(1);
    expect(actual.demand.mining).toBeGreaterThan(previous.demand.mining);
    expect(actual.demand.mining).toBeCloseTo(orePurchases(base, result.price, p.demandElasticity.mineral), 8);
    expect(actual.demand.mining - previous.demand.mining).toBeCloseTo(previous.demand.production - actual.demand.production, 8);
    expect(actual.demand.homes).toBe(10);
    expect(actual.total).toBeCloseTo(70, 8);
    expect(actual.demand.infrastructure).toBe(6);
  });

  it('uses the same fuel allocation through repeated day and night bids and values old stock', () => {
    const regions = [grid(15, 50, 25), grid(90)];
    const buyers = { ...base, ordinary: 100, inventory: { stock: 50, price: 1 } };
    const x = minePower(regions, [30, 0], [supply, supply], buyers, 1, 1, p);
    const y = minePower(regions, [30, 0], [supply, supply], { ...base, ordinary: 100 }, 1, 1, p);
    expect(x.price).toBeLessThan(y.price);
    const output = x.energyUse.reduce((s, u) => s + u.demand.mining, 0);
    expect(oreSales(buyers, output, x.price, p.metalStockDays)).toBeCloseTo(
      orePurchases(buyers, x.price, p.demandElasticity.mineral), 8);
    const first = x.energyUse[0]!;
    expect(first.total).toBeCloseTo(15 + first.season.direct + 30, 8);
    expect(first.season.night).toBeLessThan(first.season.monthly[0]!);
    expect(first.total).toBeCloseTo(y.energyUse[0]!.total, 8);
  });
});
