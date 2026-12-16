import { describe, expect, it } from 'vitest';
import { productionServed } from '../src/model/plant-load';
import { powerMarket, type PowerOrders } from '../src/model/energy';

const equal = { twh: 10, revenue: 10 };
const basic: PowerOrders = {
  homes: 20, essentialHomes: 10, productionAt: (u) => 20 + 10 * u, industryRevenue: 40,
  outputAt: (u, twh) => twh / (20 + 10 * u),
  robots: 10, essentialIndustry: 10, robotBuilding: 4, infrastructure: 6,
  food: equal, primary: equal, lithium: { twh: 0, revenue: 0 }, expansion: equal, recycling: equal, compute: equal,
};

describe('operating electricity market', () => {
  it('can keep a working factory running when a proposed expansion draws ten times as much power', () => {
    const mix = { inherited: 1, standard: 10, surviving: 1, efficiency: 1 };
    expect(productionServed(mix, 1, 1)).toBe(1);
    expect(productionServed(mix, 1.1, 1) * 1.1).toBeCloseTo(1);
    expect(productionServed(mix, 5, 21) * 5).toBeCloseTo(3);
    const modern = { ...mix, standard: 1, inherited: 10 };
    expect(productionServed(modern, 2, 1) * 2).toBeCloseTo(1);
    expect(productionServed({ ...modern, efficiency: 0.5 }, 2, 5.5)).toBe(1);
    expect(productionServed(modern, 2, 0)).toBe(0);
  });

  it('distinguishes all dispatch regimes and exactly conserves capacity', () => {
    const grid = powerMarket(basic);
    expect(grid.firm).toBe(30);
    expect(grid.wanted).toBe(120);
    expect(grid.dispatch(125).regime).toBe('unconstrained');
    expect(grid.dispatch(75).regime).toBe('machine_curtailment');
    expect(grid.dispatch(42).regime).toBe('industrial_curtailment');
    expect(grid.dispatch(20).regime).toBe('essential_shortfall');
    const emergency = grid.dispatch(20);
    expect(emergency.shortfall).toBe(10);
    expect(emergency.demand).toMatchObject({ homes: 5, production: 5, robots: 0, robotBuilding: 4, infrastructure: 6 });
    expect(() => grid.dispatch(4)).toThrow(/reserved/);
    for (let capacity = 10; capacity <= 130; capacity += 0.53) {
      const row = grid.dispatch(capacity);
      expect(row.total).toBeCloseTo(Math.min(capacity, grid.wanted), 8);
      expect(row.unserved).toBeCloseTo(Math.max(0, grid.wanted - capacity), 8);
    }
  });

  it('leaves equal-valued uses at equal hours, lets scarce commodities bid for power and reuses released power', () => {
    const grid = powerMarket(basic);
    const held = grid.dispatch(75);
    expect(held.utilisation).toBeCloseTo(0.5);
    for (const share of Object.values(held.powered)) expect(share).toBeCloseTo(0.5);
    const changed = powerMarket({ ...basic, primary: { ...equal, revenue: 100 }, recycling: { ...equal, revenue: 200 } });
    const bid = changed.dispatch(75);
    expect(bid.powered.recycling).toBeGreaterThan(bid.powered.primary);
    expect(bid.powered.primary).toBeGreaterThan(bid.powered.compute);
    expect(bid.demand.mining).toBeGreaterThan(held.demand.mining);
    expect(bid.demand.compute).toBeLessThan(held.demand.compute);
    expect(bid.total).toBeCloseTo(75);
    const noCompute = powerMarket({ ...basic, compute: { twh: 0, revenue: 0 } }).dispatch(75);
    expect(noCompute.demand.robots).toBeGreaterThan(held.demand.robots);
  });

  it('respects nonlinear industry and a high-valued compute shift even at sharply different bids', () => {
    const grid = powerMarket({ ...basic, productionAt: (u) => 18 + 200 * u ** 2, compute: { twh: 10, revenue: 1e5 } });
    let last = 0;
    for (const available of [30, 30.001, 31, 40, 45, 50, 80, 120, 200, 300, 400]) {
      const r = grid.dispatch(available);
      expect(r.total).toBeCloseTo(Math.min(available, grid.wanted), 7);
      expect(r.powered.compute).toBeGreaterThanOrEqual(r.utilisation);
      expect(r.demand.production).toBeLessThanOrEqual(18 + 200 * r.utilisation ** 2);
      expect(r.demand.mining).toBeGreaterThanOrEqual(last);
      last = r.demand.mining;
    }
  });
});
