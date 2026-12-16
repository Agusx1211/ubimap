import { describe, expect, it } from 'vitest';
import { country } from './fixture';
import { makeParams } from '../src/model/params';
import { emptyProjects } from '../src/model/construction';
import { addRating, emptyRating, lineTonnes, lineWiring, materialKinds, scaledRating } from '../src/model/line-metals';
import { componentMetal, equipmentDesign, metalTotal } from '../src/model/materials';
import { baskets, byAsset, closeInventory, invoice, materialOrders, openingInventory, scrapByMetal } from '../src/model/metal-mix';
import { usdPerTonne } from '../src/data/metals';

const p = makeParams();
const sea = { mw: 2000, overlandMwKm: 0, subseaMwKm: 2000 * 100 };
const land = { mw: 4000, overlandMwKm: 4000 * 1.609344, subseaMwKm: 0 };

describe('material cost of a long-distance connection', () => {
  it('counts both conductors and both converter stations per 2 GW subsea route', () => {
    const w = lineTonnes(sea);
    expect(w.copper).toBeCloseTo(792 + 4404, 8);
    expect(w.steel).toBeCloseTo(1584 + 3976, 8);
    expect(w.lead).toBeCloseTo(2450, 8);
    expect(w.aluminium).toBe(0);
  });

  it('includes lattice towers in the overhead bill and aggregates by sending capacity', () => {
    const w = lineTonnes(land);
    const towerTons = 3.5 * 13.5 + 0.5 * 19.9 + 0.25 * 23 + 0.25 * 29.7;
    expect(w.steel).toBeCloseTo(3168 + (10800 + 2000 * towerTons) * 0.00045359237, 8);
    expect(w.aluminium).toBeCloseTo(55650 * 0.00045359237, 8);
    expect(w.copper).toBeCloseTo(1584);
    expect(w.lead).toBe(0);
    const fleet = emptyRating();
    addRating(fleet, land, 1);
    addRating(fleet, scaledRating(sea, 0.5), 2);
    expect(lineTonnes(fleet).steel).toBeCloseTo(w.steel + lineTonnes(sea).steel, 8);
    expect(lineTonnes(fleet).copper).toBeCloseTo(w.copper + lineTonnes(sea).copper, 8);
  });

  it('charges fixed conductors once even with high metal savings on remote panels', () => {
    const site = country('AAA');
    const q = { ...emptyProjects(), transmitted: 10 };
    const bill = componentMetal(site, p, q, 1, {
      panelsGw: 0.5, sent: 1.1, cableCost: 1, rating: scaledRating(sea, 0.1),
    });
    const wiring = lineWiring(sea);
    expect(bill.lineCopper).toBeCloseTo(wiring.lineCopper, 7);
    const metal = byAsset(materialKinds.map((k) => k === 'lineCopper' ? 3 : 1));
    const prices = materialKinds.map(() => 1);
    const planned = 0.3 * 5e6 * p.solarMetalPerKw + Object.values(wiring).reduce((a, b) => a + b);
    expect(invoice(bill, byAsset(prices), 0.3)).toBeCloseTo(planned, 4);
    expect(metalTotal(bill, 0.3)).toBeCloseTo(planned, 4);
    expect(invoice(bill, metal, 0.3)).toBeCloseTo(planned + 2 * wiring.lineCopper, 4);
    const half = byAsset(materialOrders([bill], [0.5], 1, 0.3));
    expect(half.transmitted).toBeCloseTo(0.15 * bill.transmitted, 4);
    expect(half.lineCopper).toBeCloseTo(0.5 * wiring.lineCopper, 5);
  });

  it('only recovers wires after commissioning, using the original mass of each metal', () => {
    const stock = openingInventory(country('AAA', { computeGw: 0 }), 0, p);
    const ingredients = { ...byAsset([]), ...lineWiring(sea) };
    const recipes = baskets(p);
    const mix = { ordinary: usdPerTonne.map(() => 0), equipment: usdPerTonne.map((_, j) =>
      byAsset(recipes.map((b) => b[j]!))) };
    const design = { ...equipmentDesign(1, 1, 1, p), intensity: 0.1 };
    const paid = { ...emptyProjects(), transmitted: 10 };
    const start = { paid, pending: emptyProjects(), completed: emptyProjects(), timeFactor: 1, robotLead: 1 };
    const construction = closeInventory(stock, scrapByMetal(stock, p), 1, 0, start, ingredients, design, mix, p);
    const waiting = scrapByMetal(construction, p);
    expect(waiting.retired).toBe(0);
    expect(waiting.pending).toBeCloseTo(metalTotal(ingredients), 4);
    const finish = { ...start, pending: paid, paid: emptyProjects(), completed: paid };
    const live = closeInventory(construction, waiting, 1, 0, finish, emptyProjects(), design, mix, p);
    const scrap = scrapByMetal(live, p);
    const weights = [5560, 0, 5196, 0, 2450, 0, 0];
    for (const [j, amount] of weights.entries()) {
      expect(scrap.lots[j]!.available / usdPerTonne[j]!).toBeCloseTo(amount * p.energyWear * p.recoveryRate, 7);
    }
  });
});
