import { describe, expect, it } from 'vitest';
import { country, robotConnection, sumOf } from './fixture';
import { makeParams } from '../src/model/params';
import { capability } from '../src/model/technology';
import { Projects, commitProjects, emptyProjects, leadTime, timeFactor, assets } from '../src/model/construction';
import { clearWorkshops, updateQuote } from '../src/model/workshops';
import { leaseConnections, supportedShare } from '../src/model/plant-load';
import { allocateProjects, type Equipment } from '../src/model/portfolio';
import { transmission, lineOrders, linkEfficiency, Interconnectors } from '../src/model/interconnect';
import { corridor } from '../src/data/corridors';
import { drillingCost, fields, reserveFields } from '../src/model/geothermal';
import { openingBatteries, clearLithium, deliverBatteries, packInputs, recycle } from '../src/model/batteries';
import { InfeasibleTrial, MarketSolver } from '../src/model/equilibrium';
import { householdPrice } from '../src/model/consumption';

const p = makeParams();

describe('frontier, adoption and commissioning', () => {
  it('changes the physical frontier alone and retains local adoption time', () => {
    const fast = makeParams('base', { earlyRobots: true });
    expect(capability('physical', 2026, 1, fast)).toBe(0);
    expect(capability('physical', 2031, 1, fast)).toBe(0.99);
    expect(capability('physical', 2100, 1, fast)).toBe(0.99);
    expect(capability('physical', 2031, 0, fast)).toBeLessThan(0.99);
    expect(capability('physical', 2031, 1, p)).toBeLessThan(0.99);
    for (const year of [2026, 2029, 2031, 2040, 2100]) {
      expect(capability('office', year, 0.7, fast)).toBe(capability('office', year, 0.7, p));
    }
  });

  it('shortens every lead time with productive work and retains the serial portion', () => {
    expect(timeFactor(1, p)).toBe(1);
    expect(timeFactor(10_000, p)).toBeCloseTo(1 - p.construction.laborShare, 3);
    for (const kind of assets) {
      expect(leadTime(kind, timeFactor(20, p), p)).toBeLessThan(leadTime(kind, 1, p));
      expect(leadTime(kind, timeFactor(100_000, p), p)).toBeGreaterThanOrEqual(1);
    }
    expect(() => timeFactor(0, p)).toThrow();
  });

  it('keeps already paid cohorts through a slowdown without losing or duplicating a delivery', () => {
    const queue = new Projects();
    queue.schedule('mines', 1e9, 2.25);
    expect(queue.advance().mines).toBe(0);
    expect(queue.pending.mines).toBe(1e9);
    queue.schedule('mines', 400, 4);
    expect(queue.advance().mines).toBe(750e6);
    expect(queue.advance().mines).toBe(250e6);
    expect(queue.advance().mines).toBe(0);
    expect(queue.advance().mines).toBe(400);
    expect(queue.pending.mines).toBe(0);
    expect(() => queue.schedule('robots', 2, 0.5)).toThrow();
  });

  it('pairs machinery with the power and storage it needs', () => {
    const paid = { ...emptyProjects(), solar: 50, storage: 500, robots: 1e6 };
    const q = new Projects();
    const ledger = commitProjects(q, paid, 1, [], robotConnection(50), 10, p);
    expect(ledger.completed.robots).toBe(0);
    expect(ledger.robotLead).toBe(2);
    expect(q.advance()).toMatchObject({ robots: 1e6, solar: 50, storage: 500 });
    expect(() => commitProjects(new Projects(), { ...paid, storage: 450 }, 1, [], robotConnection(50), 10, p)).toThrow(/Storage/);
  });
});

describe('industrial orders', () => {
  const spare = { output: 100, availableTwh: 20, unusedTwh: 20, opportunityCost: 0 };

  it('cannot combine an unpowered factory with a different country’s empty grid', () => {
    const sites = [{ ...spare, availableTwh: 0, unusedTwh: 0 }, { ...spare, output: 0 }];
    expect(clearWorkshops(0, 0, sites, 1, 1).auction.constraint).toBe('no_bids');
    const scarce = clearWorkshops(100, 10, sites, 1, 1);
    expect(scarce.auction.constraint).toBe('no_power');
    expect(scarce.auction.volume).toBe(0);
    expect(scarce.shares).toEqual([0, 0]);
  });

  it('does not ration a second time for a premium already in the budget', () => {
    const a = clearWorkshops(10, 2, [spare], 1, 1.5).auction;
    expect(a.multiplier).toBeCloseTo(1 / 0.9);
    expect(a.volume).toBe(1);
    expect(a.constraint).toBe('workshops');
    const high = clearWorkshops(1e5, 1e5, [spare], 1, 1).auction;
    expect(high.constraint).toBe('fabrication_power');
    expect(high.multiplier).toBeGreaterThan(1_000);
    expect(high.volume * high.requestedTwh).toBeCloseTo(20);
    expect(high.multiplier * high.volume).toBeCloseTo(1);
  });

  it('charges for displaced industrial output and clears unused connections by willingness to pay', () => {
    const costly = { ...spare, unusedTwh: 0, opportunityCost: 50 };
    const both = clearWorkshops(80, 80, [spare, costly], 2, 1);
    expect(both.shares[0]!).toBeGreaterThan(both.shares[1]!);
    expect(sumOf(both.shares)).toBeCloseTo(1);
    const x = leaseConnections(12, 1, 0, [
      { kind: 'food', value: 0.9, twh: 12 }, { kind: 'robots', value: 3, twh: 8 }, { kind: 'mines', value: 5, twh: 10 },
    ]);
    expect(x).toEqual({ mines: 10, lithium: 0, compute: 0, food: 0, robots: 2 });
    expect(supportedShare((f) => 4 * f * f, 1)).toBeCloseTo(0.5, 9);
  });

  it('uses past quotes to plan work while allowing any actual clearing price', () => {
    expect(updateQuote(1, 8, 3)).toBeCloseTo(2);
    expect(updateQuote(1, 8, 1)).toBe(8);
    expect(updateQuote(16, 1, 2)).toBe(4);
    const sites = [{ output: 1, availableTwh: 10, unusedTwh: 10, opportunityCost: 0 }];
    const auction = clearWorkshops(100, 1, sites, 1, 2).auction;
    expect(auction.expected).toBe(2);
    expect(auction.multiplier).toBeGreaterThan(100);
    expect(auction.volume * auction.multiplier).toBeCloseTo(auction.expected);
  });

  it('prices a task-limited robot bid at the same shadow return as competing investment', () => {
    const q = { ...emptyProjects(), robots: 90, compute: 90 };
    const technologies = { first: 10, cost: 1, cash: 1, twh: 1 };
    const robot = { ...technologies, quantityAtPremium: (extra: number) => 90 * Math.max(0, 1 - extra / 9) ** 2 };
    const prices = { robots: robot, compute: technologies, food: technologies, mines: technologies,
      lithium: technologies, retrofit: technologies, oil: technologies, gas: technologies, coal: technologies };
    const cash = (x: Equipment) => x.robots + x.compute;
    const awarded = allocateProjects(q, prices, 'cash', 48, cash);
    expect(cash(awarded)).toBeCloseTo(48, 7);
    const robotReturn = 9 * (1 - Math.sqrt(awarded.robots / 90));
    const computeReturn = 1 / (0.1 + (1 - 0.1) * (awarded.compute / 90)) - 1;
    expect(robotReturn).toBeCloseTo(computeReturn, 8);
    const afterCredit = allocateProjects(awarded, prices, 'twh', 20, cash);
    expect(afterCredit.robots).toBeLessThanOrEqual(awarded.robots);
    expect(afterCredit.compute).toBeLessThanOrEqual(awarded.compute);
    expect(cash(afterCredit)).toBeCloseTo(20, 7);
  });

  it('rejects a numerical residue above a tiny budget without losing zero-load projects', () => {
    const q = { ...emptyProjects(), robots: 1e4, retrofit: 4 };
    const project = { first: 10, cost: 1, cash: 1, twh: 1 };
    const robot = { ...project, quantityAtPremium: (p: number) => 1e4 * Math.max(0, 1 - p / 9) + 1e-10 };
    const prices = { robots: robot, compute: project, food: project, mines: project, lithium: project,
      retrofit: { ...project, twh: 0 }, oil: project, gas: project, coal: project };
    const paid = allocateProjects(q, prices, 'twh', 1e-12, (x) => x.robots);
    expect(paid.robots).toBe(0);
    expect(paid.retrofit).toBe(4);
  });

  it('allocates constrained project funding by incremental return and shares tied bids', () => {
    const q = { robots: 50, compute: 50, food: 5, mines: 5, lithium: 0, retrofit: 0, oil: 0, gas: 0, coal: 0 };
    const project = { first: 10, cost: 2, cash: 1, twh: 1 };
    const tie = { ...project, first: 2 };
    const prices = { robots: { ...project, first: 25 }, compute: project, food: tie, mines: tie, lithium: tie, retrofit: tie, oil: tie, gas: tie, coal: tie };
    const total = (a: Equipment) => sumOf(Object.values(a));
    const scarce = allocateProjects(q, prices, 'cash', 10, total);
    expect(scarce.robots).toBeGreaterThan(scarce.compute);
    expect(scarce.mines).toBe(0);
    expect(total(scarce)).toBeCloseTo(10, 7);
    const abundant = allocateProjects(q, prices, 'twh', 104, total);
    expect(abundant.robots).toBe(50);
    expect(abundant.food).toBeCloseTo(2);
    expect(abundant.mines).toBeCloseTo(2);
  });
});

describe('generation, interconnection and storage', () => {
  it('uses symmetric routes, submarine distances and the host’s sun', () => {
    expect(corridor('AUS', 'NZL')!.seaKm).toBeGreaterThan(1_000);
    // The cheaper Japan–US route can cross the Bering Strait.
    expect(corridor('JPN', 'USA')!.landKm).toBeGreaterThan(8_000);
    expect(corridor('JPN', 'USA')!.seaKm).toBeGreaterThan(0);
    expect(corridor('JPN', 'USA')).toEqual(corridor('USA', 'JPN'));
    expect(corridor('USA', 'CAN')!.seaKm).toBeLessThan(100);
    const source = country('BBB', { lon: 8, solarCapacityFactor: 0.24 });
    const buyer = country('AAA', { solarCapacityFactor: 0.12 });
    const routes = transmission([buyer, source], p);
    expect(routes[0]).toHaveLength(1);
    const toBuyer = routes[0]![0]!, toSource = routes[1]![0]!;
    expect(toBuyer.host).toBe(1);
    expect(toBuyer.sent * toBuyer.efficiency).toBeCloseTo(1);
    expect(toBuyer.cableCost).toBeGreaterThan(0);
    expect(toSource.panelsGw / toBuyer.panelsGw).toBeCloseTo(2);
    expect(linkEfficiency(1000, p)).toBeLessThan(linkEfficiency(100, p));
    expect(linkEfficiency(0, p)).toBeLessThan(1);
  });

  it('activates both ends at the slower construction date and pays royalties only on dispatch', () => {
    const inputs = [country('AAA'), country('BBB', { lon: 8 })];
    const route = transmission(inputs, p)[0]![0]!;
    const paid = { ...emptyProjects(), transmitted: 4, storage: 4 * route.sent * 10, robots: 60 };
    const bids = [[{ route, delivered: 8 }], []];
    const orders = lineOrders(bids, [paid, emptyProjects()], [0.5, 1], p);
    expect(orders[0]![0]).toMatchObject({ years: 4, delivered: 4 });
    const grid = new Interconnectors(inputs), q = new Projects();
    const plan = commitProjects(q, paid, 0.5, orders[0]!, robotConnection(4), 10, p);
    expect(plan.completed.robots).toBe(0);
    for (let t = 0; t < 3; t++) {
      expect(grid.advance(t ? [[], []] : orders, 0.9).panelsGw).toBe(0);
      expect(grid.opening().plannedExports[1]).toBeCloseTo(4 * route.sent);
      expect(grid.settle([1, 1], p).royalties).toEqual([0, 0]);
    }
    expect(grid.advance([[], []], 0.9).panelsGw).toBeCloseTo(route.panelsGw * 4);
    expect(grid.opening().hosted[1]).toBeCloseTo(4 + grid.opening().loss[0]!);
    expect(grid.opening().imported[0]).toBeCloseTo(4);
    const annual = grid.settle([0.25, 0], p);
    expect(annual.links[0]![0]!.used).toBeCloseTo(1);
    expect(annual.royalties[1]).toBeCloseTo(1e6 * p.energyImport.royaltyPerMwh);
    expect(sumOf(annual.royalties)).toBeCloseTo(0);
    grid.advance([[], []], 0.9);
    expect(grid.opening().imported[0]).toBeCloseTo(3.6);
  });

  it('reserves geothermal heat in proportion to funded orders, respecting engineering potential', () => {
    const source = country('AAA', { geothermal: [{ gw: 1, euroPerKwh: 0.06 }, { gw: 2, euroPerKwh: 0.1 }] });
    const [cheap, deep] = fields(source, p);
    expect(cheap!.remaining).toBeCloseTo(7.884);
    expect(cheap!.floor).toBeLessThan(deep!.floor);
    reserveFields([{ field: cheap!, quantity: 2 }, { field: deep!, quantity: 4 }], 3);
    expect(cheap!.remaining).toBeCloseTo(6.884);
    expect(deep!.remaining).toBeCloseTo(13.768);
    expect(drillingCost(p.geothermal.referenceGw, p) / drillingCost(0, p)).toBeCloseTo(1 - p.geothermal.learningRate);
    expect(() => reserveFields([{ field: cheap!, quantity: 9 }], 9)).toThrow(/reserved/);
    const closed = makeParams();
    closed.geothermal.access = 0;
    expect(fields(source, closed)[0]!.remaining).toBe(0);
  });

  it('uses mined lithium once, retires installed cells only and draws from scrap first', () => {
    const start = openingBatteries(country('AAA'));
    const cost = p.lithium.tonnesPerGwh;
    const buying = deliverBatteries({
      ...start, reserves: 500 * cost, extracted: 80 * cost, recycled: 0, grid: 80 * cost,
      primarySold: 80 * cost, recoveredSold: 0, alternativeGwh: 20, other: 0, delivered: 32 * cost,
      added: 0, converted: 0, miningTwh: 0, sales: 0, purchases: 0,
    }, 0, p);
    expect(buying.reserves).toBeCloseTo(420 * cost);
    expect(buying.installed).toBeCloseTo(32 * cost);
    expect(buying.inTransit).toBeCloseTo(48 * cost);
    expect(recycle(buying, p)).toBeCloseTo(32 * cost * p.storage.wear * p.recoveryRate);
    const available = { primary: cost * 10, recycled: recycle(buying, p), competing: 0 };
    const replacement = clearLithium(available, 1, packInputs(120, p), p);
    expect(replacement.primarySold).toBe(0);
    expect(replacement.recoveredSold).toBeCloseTo(cost);
    const large = clearLithium(available, 1000, packInputs(120, p), p);
    expect(large.grid).toBeLessThanOrEqual(available.primary + available.recycled);
    expect(large.lithiumShare).toBeLessThan(1);
    expect(() => clearLithium(available, -1, packInputs(120, p), p)).toThrow();
  });
});

describe('market solving', () => {
  it('backs off a pooled transfer when a collapse in export prices makes even the damped step infeasible', () => {
    const solver = new MarketSolver();
    const phases: string[] = [];
    const origin = Float64Array.of(Math.log(5430), 0, 0);
    const change = Float64Array.of(Math.log(0.159) - origin[0]!, -2, 2);
    const accepted = solver.step(origin, change, 10, (v) => {
      phases.push(solver.phase);
      expect(v[1]! + v[2]!).toBe(0);
      if (0.5 + v[1]! <= 0) throw new InfeasibleTrial('income');
      return v;
    });
    expect(phases).toEqual(['damped', 'backtracking', 'backtracking']);
    expect(accepted[0]).toBeCloseTo(origin[0]! + change[0]! * 0.75 / 4);
    expect(accepted[1]).toBe(-0.375);
    expect(solver.phase).toBe('starting');
    expect(() => solver.step(origin, change, 10, () => { throw new RangeError('unknown'); })).toThrow('unknown');
    expect(() => solver.step(origin, change, 10, () => { throw new InfeasibleTrial('no viable point'); })).toThrow('no viable point');
  });

  it('rolls back acceleration before reducing the damped step', () => {
    const solver = new MarketSolver();
    const v = (n: number) => Float64Array.of(n);
    const first = solver.next(v(0), v(1), 1);
    const trials: number[] = [];
    solver.step(first, v(0.25), 0.25, (value) => {
      trials.push(value[0]!);
      if (value[0]! > 0.9) throw new InfeasibleTrial('infeasible');
    });
    expect(trials).toEqual([1, 0.9375, 0.84375]);
    expect(solver.phase).toBe('starting');
  });
  it('damps first, accelerates and explicitly rolls back a rejected trial', () => {
    const s = new MarketSolver();
    const v = (n: number) => Float64Array.of(n);
    expect(s.phase).toBe('starting');
    expect(s.recover()).toBeUndefined();
    const first = s.next(v(0), v(1), 1);
    expect(s.phase).toBe('damped');
    expect(first[0]).toBeCloseTo(0.75);
    const second = s.next(first, v(0.25), 0.25);
    expect(s.phase).toBe('accelerated');
    expect(second[0]).toBeCloseTo(1);
    expect(s.recover()![0]).toBeCloseTo(0.9375);
    expect(s.phase).toBe('starting');
    s.next(v(0), v(1), 1);
    s.next(first, v(0.25), 0.25);
    expect(s.next(second, v(-1), 1)[0]).toBeCloseTo(0.9375);
    expect(s.phase).toBe('starting');
    expect(() => s.next(first, v(1), Infinity)).toThrow();
  });

  it('recovers the household clearing price with and without a budget limit, and synthetic supply lowers it', () => {
    const price = (budget: number, extra: number) => householdPrice([budget], 0.2, [0.1], [0.15], 1, 0.45, 0.3, 10, extra);
    expect(price(100, 0)).toBeCloseTo(1);
    for (const budget of [100, 1_000, 10_000]) {
      for (const extra of [0, 1, 100]) {
        const q = price(budget, extra);
        const weight = 0.1 * q ** 0.55;
        const demand = budget * weight * Math.min(1, 0.65 / (weight + 0.15)) / q;
        expect(demand).toBeCloseTo(10 * q ** 0.3 + extra);
        expect(price(budget, extra + 1)).toBeLessThan(q);
      }
    }
  });
});
