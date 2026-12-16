import { describe, expect, it } from 'vitest';
import { country } from './fixture';
import { emptyProjects } from '../src/model/construction';
import { exportSites, siteGrid, type GridState, type Source } from '../src/model/grid';

const empty: GridState = {
  solar: 0, wind: 0, thermal: 0, coalPlant: 0, fusion: 0, geothermal: 0, transmitted: 0, hosted: 0, remoteSource: 0, storage: 0,
};

function source(key: Source['key'], left: number, yearly = 1): Source {
  return { key, left, yearly, capital: 1, purchase: 1 };
}

function imports(host: number, sent = 1): Source {
  return { ...source('transmitted', 10), route: {
    host, remote: false, domestic: false, landKm: 500, seaKm: 0, cableCost: 1e6, panelsGw: 0.5, sent, efficiency: 1 / sent,
  } };
}

describe('competing grid orders', () => {
  function clearing(tiny: number, owned: number, sent = 1) {
    const sites = [0, 0, tiny, 10].map((solarPotentialTwh, i) =>
      country('site' + i, { solarPotentialTwh, rooftopSolarTwh: 0 }));
    const orders = sites.map(emptyProjects);
    const market = siteGrid(sites, [[imports(2), imports(3, sent)], [imports(3, sent)], [], [source('solar', 10)]],
      sites.map(() => empty), orders, [10, 10, 0, owned], [0, 0, 0, 0], { gas: 0, coal: 0 }, () => 0);
    return { market, orders };
  }

  it('does not delay a buyer behind a tiny preferred offer', () => {
    for (const residual of [0, Number.EPSILON, 1e-10, 1e-6]) {
      const { orders } = clearing(residual, 0);
      expect(orders[0]!.transmitted).toBeCloseTo(5, 5);
      expect(orders[1]!.transmitted).toBeCloseTo(5, 5);
    }
    const c = country('AAA', { solarPotentialTwh: 5000 });
    expect(exportSites(c, { ...empty, solar: 5000 - 1e-12 })).toBe(0);
    expect(exportSites(c, { ...empty, solar: 4999.999 })).toBeCloseTo(0.001);
  });

  it('honors local priority, shares contested supply and pays for the line losses', () => {
    const { market, orders } = clearing(0, 4, 1.5);
    expect(orders[3]!.solar).toBe(4);
    expect(orders[0]!.transmitted).toBe(2);
    expect(orders[1]!.transmitted).toBe(2);
    expect(market.lines[0]!.sent).toBe(1.5);
    expect(market.links[1]![0]!.delivered).toBe(2);
  });

  it('reoffers rejected bids at the next price without double-counting savings or fuel needs', () => {
    const buyers = [country('AAA'), country('BBB')];
    const menus = buyers.map(() => [source('thermal', Infinity), source('wind', 2, 2), source('solar', 100, 3)]);
    const orders = buyers.map(emptyProjects);
    const deal = siteGrid(buyers, menus, buyers.map(() => empty), orders, [5, 5], [10, 10],
      { gas: 4, coal: 0 }, (_, cost) => 7 - cost);
    expect(deal.fuelRequests.gas).toBe(22);
    expect(deal.forGrowth).toEqual([5, 5]);
    expect(deal.desiredGrid).toEqual([9, 9]);
    for (const row of orders) expect(row).toMatchObject({ thermal: 2, wind: 2, solar: 5 });
  });
});
