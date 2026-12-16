import { describe, expect, it } from 'vitest';
import { equipment, sodiumCell, sodiumMetalRatio } from '../src/data/equipment';
import { usdPerTonne } from '../src/data/metals';
import { clearLithium, packInputs, priceCollectors } from '../src/model/batteries';
import { blendBatteries, cellBaskets, cellQuotes, clearCollectors, splitBatteries } from '../src/model/cell-metals';
import { materialKinds as assets } from '../src/model/line-metals';
import { priceMix, sum, unitCost, value } from '../src/model/metal-mix';
import { makeParams } from '../src/model/params';

const p = makeParams();
const base = packInputs(120, p);
const recipes = cellBaskets(p);
const quotes = (prices: number[]) => cellQuotes(recipes.map((w) => unitCost(w, prices, p.metalMix.substitution)));
const k = assets.indexOf('storage');

describe('collector metals and battery substitution', () => {
  it('clears a steep chemistry switch from either starting design at the same prices', () => {
    const ordinary = [0.2, 0.2, 0.3, 0.1, 0.04, 0.1, 0.06];
    const sigma = 0.6;
    const price = (w: number[]) => priceMix(ordinary, ordinary, recipes, w, sigma);
    const quote = (x: number) => price(recipes.map((_, j) => j === k ? x : j === assets.length ? 0.2 - x : 0));
    const copperBill = (raw: number[]) => raw[k]! - sodiumMetalRatio * raw.at(-1)!;
    const cutoff = copperBill(quote(0.06).hardware);
    const buy = (raw: number[]) => ({ cells: {
      lithiumShare: Math.max(0, Math.min(1, 1000 * (cutoff - copperBill(raw)))),
    } });
    expect(buy(quote(0).hardware).cells.lithiumShare).toBe(1);
    expect(buy(quote(0.2).hardware).cells.lithiumShare).toBe(0);
    for (const index of [k, assets.length]) {
      const weights = recipes.map((_, j) => j === index ? 0.2 : 0);
      const { rawMix, order, fraction, gap } = clearCollectors(weights, sigma, price, buy);
      expect(Math.abs(gap)).toBeLessThan(1e-10);
      expect(fraction).toBeCloseTo(0.3, 2);
      const demands = splitBatteries(assets.map((_, j) => Number(j === k)), order.cells.lithiumShare);
      const next = rawMix.weight(4, demands);
      expect(next[k]! / (next[k]! + next.at(-1)!)).toBeCloseTo(fraction, 9);
      expect(weights[index]).toBe(0.2);
    }
  });

  it('displaces copper foil but retains wiring and purchases both aluminium collectors', () => {
    expect(sodiumCell.kg[2]).toBeCloseTo(0.1002, 6);
    expect(sodiumCell.kg[1]).toBeCloseTo(1.2257, 6);
    expect(sodiumCell.kg[0]).toBeCloseTo(0.76, 2);
    expect(sodiumCell.cost).toBeLessThan(equipment.storage.cost);
    expect(sodiumCell.cost).toBeCloseTo(value(usdPerTonne, sodiumCell.kg) / 1000, 10);
  });

  it('counts the observed crossover once and changes it when copper or aluminium gets scarce', () => {
    const price = (cu: number, al: number) => priceCollectors(base, quotes([1, al, cu, 1, 1, 1, 1]), 1, 1, p);
    const opening = price(1, 1);
    expect(opening.switchPrice).toBeCloseTo(base.switchPrice, 8);
    expect(opening.collectorSaving).toBeCloseTo(0, 10);
    expect(price(1.5, 1).switchPrice).toBeLessThan(opening.switchPrice);
    expect(price(1, 1.5).switchPrice).toBeGreaterThan(opening.switchPrice);
    const lots = { primary: 1e6, recycled: 0, competing: 0 };
    const free = { ...p, metalStockDays: 0 };
    const avoid = clearLithium(lots, 1, price(100, 1), free);
    expect(avoid.price).toBe(0);
    expect(avoid.sodiumPremium).toBeLessThan(0);
    expect(avoid.grid).toBe(0);
    expect(clearLithium(lots, 1, opening, free).lithiumShare).toBe(1);
  });

  it('splits a shared order at equal all-in cost and retains the exact materials of both designs', () => {
    const basis = [0.2, 0.2, 0.3, 0.1, 0.04, 0.1, 0.06];
    const raw = priceMix([20, 19, 28, 12, 4, 10, 7], basis, recipes, recipes.map(() => 0), 0.6);
    const spot = priceCollectors(base, cellQuotes(raw.hardware), 1, 1, p);
    const mixed = clearLithium({ primary: 5000, recycled: 0, competing: 10 }, 100, spot, p);
    const share = mixed.lithiumShare;
    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(1);
    expect(mixed.sodiumPremium).toBeCloseTo(0, 9);
    const settled = blendBatteries(raw, share);
    const volume = assets.map((a) => a === 'storage' ? 100 : 2);
    const parts = splitBatteries(volume, share);
    expect(parts.at(-1)).toBeCloseTo(100 * (1 - share) * sodiumMetalRatio);
    expect(parts[k]).toBeCloseTo(share * 100);
    expect(value(settled.hardware, volume)).toBeCloseTo(value(raw.hardware, parts), 9);
    expect(settled.weight(1000, volume)).toEqual(raw.weight(1000, parts));
    for (let j = 0; j < basis.length; j++) {
      const realized = volume.map((q, i) => q * settled.recipes[i]![j]!);
      const planned = parts.map((q, i) => q * raw.recipes[i]![j]!);
      expect(sum(realized)).toBeCloseTo(sum(planned), 10);
    }
    const lfpInvoice = mixed.price * p.lithium.tonnesPerGwh / 1e6 + raw.hardware[k]! * equipment.storage.cost;
    const invoice = mixed.chemical + settled.hardware[k]! * equipment.storage.cost;
    expect(invoice).toBeCloseTo(lfpInvoice, 10);
  });
});
