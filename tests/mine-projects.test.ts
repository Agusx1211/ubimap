import { describe, expect, it } from 'vitest';
import history from '../data/history/deposits.json';
import dataset from '../data/build/dataset.json';
import { depositAudit, type Deposits } from '../src/analysis/deposits';
import { depositProfiles, depositWeight, depositEvidence, checkDeposits, reserveYears } from '../src/data/deposits';
import { metals } from '../src/data/metals';
import { blockGrade, MineBook, mineEndowments, oreContracts, type OreRegion } from '../src/model/mine-projects';
import { kwhByMetal } from '../src/model/extraction';
import { value } from '../src/model/metal-mix';
import { makeParams } from '../src/model/params';
import { country, sumOf } from './fixture';

const p = makeParams();
const vector = (fe = 0, al = 0, cu = 0) => [fe, al, cu, 0, 0, 0, 0];
const reference = metals.map(() => 1);
const field = (changes: Partial<OreRegion> = {}): OreRegion => ({
  country: country('AAA', { mineralPotential: 100 / p.worldMetalSales, expansionMix: vector(0.3, 0.3, 0.4) }),
  position: new MineBook().opening, productivity: 1, power: 1, fill: 1, cash: 1e5,
  plant: 2, gridPerKwh: 0.35, annualPlant: 0.3, tariff: 0, ...changes,
});
function plan(region = field(), prices = reference, demand = 2500) {
  return oreContracts([region], prices, {
    ordinary: demand, equipment: 0, credit: 0, bill: 0, scrap: 10, conventional: 100,
  }, p)[0]!;
}

describe('geography of metal reserves', () => {
  it('reproduces the held-out fit and preserves the named locations and unrepresented reserves', () => {
    checkDeposits();
    const land = Object.fromEntries(Object.entries(dataset.countries).map(([k, c]) => [k, c.land_area_km2]));
    const fit = depositAudit(history as unknown as Deposits, land);
    expect(fit.ores).toEqual(depositProfiles);
    expect(fit.weight).toBe(depositWeight);
    expect(fit.validation).toEqual(depositEvidence);
    expect(fit.validation.observations).toBe(79);
    expect(fit.validation.heldOut).toBeLessThan(fit.validation.production);
    expect(fit.validation.heldOut).toBeLessThan(fit.validation.area);
    expect(depositProfiles[2]!.known.CHL).toBe(180e6);
    expect(reserveYears[2]).toBeCloseTo(980 / 23);
    expect(depositProfiles[1]!.outside).toBe(9.4e9);
    expect(sumOf(Object.values(depositProfiles[1]!.opportunity))).toBeLessThan(0.7);
    expect(depositProfiles.filter(x => x.lower).map(x => x.metal)).toEqual(['Nickel', 'Tin']);
  });
});

describe('financing and commissioning specific deposits', () => {
  it('only adds capacity with paying customers and directs offers to scarce metals', () => {
    expect(plan(field(), reference, 90).order).toBe(0);
    const ordinary = plan();
    expect(ordinary.buying[2]).toBeCloseTo(0.4);
    const cu = plan(field(), [1, 1, 4, 1, 1, 1, 1]);
    expect(cu.buying[2]).toBeGreaterThan(0.75);
    expect(cu.proposed[0]).toBeLessThan(ordinary.proposed[0]!);
    expect(cu.proposed[3]).toBe(0);
    const expensive = plan(field({ tariff: 0.5 }));
    expect(expensive.buying[1]).toBeLessThan(ordinary.buying[1]!);
    expect(expensive.buying[0]).toBeGreaterThan(ordinary.buying[0]!);
    expect(plan(field({ cash: 0 })).order).toBe(0);
  });

  it('shares one budget including power, giving the first dollars to the most valuable blocks', () => {
    const region = field({ cash: 200 });
    const bid = plan(region);
    expect(bid.order * (bid.grade * region.plant + bid.orderKwh * region.gridPerKwh)).toBeCloseTo(200, 8);
    const rare = plan(region, [1, 1, 4, 1, 1, 1, 1]);
    expect(rare.order * (rare.grade * region.plant + rare.orderKwh * region.gridPerKwh)).toBeCloseTo(200, 8);
    expect(rare.buying[2]).toBeCloseTo(1);
    expect(rare.buying[0]).toBe(0);
  });

  it('charges only for grades reached and matches marginal bids to physical output', () => {
    const region = field({ tariff: 0.18 });
    const prices = [1, 1, 1.4, 1, 1, 1, 1];
    const bid = plan(region, prices);
    const paid = bid.order * 0.23;
    const project = bid.settle(paid);
    expect(project.capacity).toBeGreaterThan(paid);
    expect(project.capacity).toBeLessThan(bid.order);
    expect(project.capacity).toBeCloseTo(bid.capacity(paid));
    expect(project.grade).toBeLessThan(bid.grade);
    const deposits = mineEndowments(region.country, p);
    const loads = project.mix.map((w, j) => {
      const q = project.capacity * w;
      return q * blockGrade(0, q, deposits[j]!, p.processing.oreElasticity);
    });
    expect(sumOf(loads)).toBeCloseTo(paid * bid.grade, 8);
    expect(value(loads, kwhByMetal(p.metalMwhPerTonne))).toBeCloseTo(paid * bid.orderKwh, 8);
    const receipts = (q: number) => {
      const lot = bid.settle(q);
      return lot.capacity * value(lot.mix, prices) * bid.clearing;
    };
    const h = bid.order * 1e-5;
    const incremental = (receipts(paid + h) - receipts(paid - h)) / (2 * h);
    expect(bid.quantityAtPremium(incremental - bid.marginalCost) / bid.order).toBeCloseTo(0.23, 7);
    expect(bid.quantityAtPremium(bid.forward)).toBe(0);
    expect(bid.quantityAtPremium(0)).toBeCloseTo(bid.order, 6);
  });

  it('keeps waiting, completed, active and extracted metal separate after a price reversal', () => {
    const book = new MineBook(), zero = vector();
    book.schedule(100, 2.5, vector(0, 0, 1));
    const a = book.close(vector(0, 0, 110), zero, 0.1);
    expect(a.paid).toEqual(vector(0, 0, 100));
    expect(a.completed).toEqual(zero);
    book.schedule(20, 1, vector(1));
    const b = book.close(vector(20), zero, 0.1);
    expect(b.pending).toEqual(a.paid);
    expect(b.completed).toEqual(vector(20, 0, 50));
    expect(b.active).toEqual(zero);
    const c = book.close(zero, vector(15, 0, 30), 0.1);
    expect(c.pending).toEqual(vector(0, 0, 50));
    expect(c.active).toEqual(b.completed);
    expect(c.extracted).toEqual(zero);
    expect(book.opening.active).toEqual(vector(18, 0, 95));
    expect(book.opening.extracted).toEqual(vector(15, 0, 30));
    const after = plan(field({ position: book.opening }), [1, 9, 1, 1, 1, 1, 1]);
    expect(after.buying[1]).toBeGreaterThan(0.7);
    expect(after.running[1]).toBe(0);
    expect(after.running[2]).toBeGreaterThan(0);
    expect(() => book.schedule(10, 1, vector(0.2))).toThrow('Invalid mine project');
  });

  it('requires a new budget for a new deposit and carries unpaid proposals nowhere', () => {
    const initial = plan();
    const funded = plan(field({ position: { active: vector(), extracted: vector(), pending: initial.proposed } }));
    expect(funded.order).toBeLessThan(initial.order * 1e-7);
    expect(funded.run).toBe(0);
    expect(funded.pendingKwh).toBeCloseTo(initial.orderKwh * initial.order, 6);
    expect(new MineBook().close(initial.proposed, vector(), 0.1).paid).toEqual(vector());
  });
});
