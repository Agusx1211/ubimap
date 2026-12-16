import { describe, expect, it } from 'vitest';
import { priceMix, unitCost, value } from '../src/model/metal-mix';
import { clearMetal, materialBid, productionMetal } from '../src/model/materials';
import { released, saleFraction, warehouse, type Lots } from '../src/model/warehouses';
import { makeParams } from '../src/model/params';

describe('inventories of refined metal', () => {
  const extracted: Lots = {
    supply: [[45, 50], [10, 5]], processing: [[25, 30], [10, 0]], available: [55, 55],
  };
  const noProduction: Lots = {
    supply: [[0, 0], [0, 0]], processing: [[0, 0], [0, 0]], available: [0, 0],
  };
  it('starts in balance and preserves sellers and processing shares through a shutdown', () => {
    const first = warehouse(extracted, undefined, [1, 1], 36.5);
    expect(first.opening.available).toEqual([5.5, 5.5]);
    const normal = first.close(first.strike.map((cost) => saleFraction(1, cost)));
    expect(normal.available[0]).toBeCloseTo(5.5, 11);
    const second = warehouse(noProduction, normal, [1, 1], 36.5);
    expect(second.opening).toEqual(normal);
    const sale = second.strike.map((cost, j) => saleFraction(j === 0 ? 2 : 0.1, cost));
    expect(sale[0]).toBeGreaterThan(sale[1]!);
    const left = second.close(sale);
    expect(left.available[1]).toBeCloseTo(2.75, 12);
    expect(left.supply[1]![1]).toBeCloseTo(0.25, 12);
    expect(left.processing[0]![1]).toBeCloseTo(1.5, 12);
    expect(left.processing[1]![1]).toBe(0);
    for (const [j, offered] of second.gross.available.entries()) {
      expect(left.available[j]! + offered * sale[j]!).toBeCloseTo(normal.available[j]!, 12);
    }
  });

  it('can disable storage with no change to contemporaneous production', () => {
    const s = warehouse(extracted, undefined, [1, 1], 0);
    expect(s.gross).toEqual(extracted);
    expect(s.close(s.strike.map((p) => saleFraction(0.01, p)))).toEqual(noProduction);
    for (const days of [-1, NaN, Infinity]) expect(() => makeParams('base', {}, { metalStockDays: days })).toThrow(/inventories/);
  });

  it('clears each physical metal and values only the sales realized at each price', () => {
    const ordinary = [0.5, 0.3, 0.2], equipment = [0.1, 0.3, 0.6];
    for (const sigma of [0.15, 0.6, 1, 1.4]) {
      for (const level of [0.005, 0.8, 24, 450]) {
        const gross = [150, 100, 25], x = 0.45, strike = [0.03, 1, 9];
        const mix = priceMix(gross, ordinary, [equipment], [x], sigma, { level, strike });
        const q = mix.value / (mix.hardware[0]! + (1 - x) / x * mix.hardware[0]! ** sigma);
        const rest = mix.value - q * mix.hardware[0]!;
        expect(mix.weight(rest, [q])[0]).toBeCloseTo(x, 10);
        expect(unitCost(ordinary, mix.relative, sigma)).toBeCloseTo(1, 10);
        expect(value(gross, mix.receipts)).toBeCloseTo(mix.value, 10);
        for (const [j, total] of gross.entries()) {
          const sold = saleFraction(level * mix.relative[j]!, strike[j]!) * total;
          expect(mix.ordinary[j]! * rest + mix.recipes[0]![j]! * q).toBeCloseTo(sold, 8);
        }
      }
    }
  });

  it('matches the derivative to observed stock releases and clears the spot price', () => {
    const warehouses = { gross: [35, 40], strike: [0.35, 4], relative: [1, 0.5] };
    const between = (q: number) => released(warehouses, Math.exp(q)).sales;
    const derivative = (between(1e-5) - between(-1e-5)) / 2e-5;
    expect(derivative).toBeCloseTo(released(warehouses, 1).slope, 8);
    const bid = materialBid(40, 100);
    const price = clearMetal({
      ordinary: [bid], fabrication: [0], tonnesAtReferencePrices: [0], buildings: [0], bids: [0],
      hardware: [1], supply: 55, warehouses, elasticity: 0.3,
    }, [0], 0.1);
    expect(price).toBeGreaterThan(1);
    expect(productionMetal(bid, price, price ** 0.7)).toBeCloseTo(released(warehouses, price).sales, 8);
  });
});
