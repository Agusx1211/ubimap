import { describe, expect, it } from 'vitest';
import { bilateralFlows, distanceKm, fitFlows, TRADE_GOODS } from '../src/model/trade';
import { makeParams, simulate } from '../src/model';
import { country } from './fixture';

describe('fitFlows', () => {
  it('matches every seller total and every buyer total', () => {
    const supply = [10, 30, 5];
    const demand = [20, 25];
    const x = fitFlows(supply, demand, (i, j) => 1 / (1 + i + 2 * j));
    supply.forEach((s, i) => expect(x[i]!.reduce((a, v) => a + v, 0)).toBeCloseTo(s, 8));
    demand.forEach((d, j) => expect(x.reduce((a, row) => a + row[j]!, 0)).toBeCloseTo(d, 8));
  });
  it('sends more to the nearer partner', () => {
    const x = fitFlows([10], [5, 5], (_, j) => (j === 0 ? 4 : 1));
    expect(x[0]![0]).toBeCloseTo(5);
    const y = fitFlows([10, 10], [10, 10], (i, j) => (i === j ? 9 : 1));
    expect(y[0]![0]).toBeGreaterThan(y[0]![1]!);
  });
});

describe('distanceKm', () => {
  it('knows roughly how far Buenos Aires is from Madrid', () => {
    expect(distanceKm({ lon: -58.4, lat: -34.6 }, { lon: -3.7, lat: 40.4 })).toBeGreaterThan(9900);
    expect(distanceKm({ lon: -58.4, lat: -34.6 }, { lon: -3.7, lat: 40.4 })).toBeLessThan(10200);
  });
});

describe('bilateralFlows', () => {
  it("reproduces each country's net position in every good", () => {
    const world = [
      country('AAA', { lon: 0, readiness: 0.95, aiModelShare: 0.8, makerShare: 0.5, chipShare: 0.5, mineralPotential: 1 / 3, netForeignAssets: 2e11 }),
      country('BBB', { lon: 40, aiModelShare: 0.1, makerShare: 0.25, chipShare: 0.25, mineralPotential: 0.5, netForeignAssets: -1e11 }),
      country('CCC', { lon: 120, aiModelShare: 0.1, makerShare: 0.25, chipShare: 0.25, mineralPotential: 1 / 6, readiness: 0.3, netForeignAssets: -1e11 }),
    ];
    const result = simulate(world, makeParams('base'));
    const t = result.years.indexOf(2036);
    const flows = bilateralFlows(result, t);
    for (const c of world) {
      const row = result.countries[c.iso3]![t]!;
      for (const good of TRADE_GOODS) {
        const sold = flows.filter((f) => f.good === good && f.from === c.iso3).reduce((s, f) => s + f.value, 0);
        const bought = flows.filter((f) => f.good === good && f.to === c.iso3).reduce((s, f) => s + f.value, 0);
        const net = good === 'capital' ? row.foreignIncome : row.netExports[good];
        expect(Math.abs(sold - bought - net) / row.gni).toBeLessThan(1e-5);
        expect(Math.min(sold, bought)).toBe(0);
      }
    }
  });
});
