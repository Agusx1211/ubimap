import { conductors, conductorMix, lineInvoice, materialKinds, scalableKinds, type EquipmentBill, type Ingredients } from './line-metals';
import { saleFraction, warehouseQuotes } from './warehouses';
import { metals, referenceMix, usdPerTonne } from '../data/metals';
import { equipment, rooftopEquipment } from '../data/equipment';
import { assets, emptyProjects, type BuildLedger, type Quantities } from './construction';
import { scrapAccount } from './extraction';
import { initialEquipment, metalTotal, updateEquipment, wornMetal, type Design } from './materials';
import type { Params } from './params';
import type { CountryInput } from './types';

/** Quantities within this module are tonnes times fixed opening USD
 * prices. Thus a tonne held overnight does not change quantity when its
 * price doubles. Selling prices and actual tonnes are reported separately. */
export const metalUses = ['solar', 'rooftop', 'remoteSolar', 'transmission', 'wind', 'stations', 'storage', 'robots', 'compute', 'processing'] as const;
export type MetalUse = typeof metalUses[number];
export interface MetalSale {
  name: string;
  price: number;
  usdPerTonne: number;
  primary: number;
  expansion: number;
  recycled: number;
  openingInventory: number;
  closingInventory: number;
  ordinary: number;
  equipment: number;
  equipmentByUse: Record<MetalUse, number>;
}

export const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
export const value = (xs: number[], prices: number[]) => xs.reduce((s, x, j) => s + x * prices[j]!, 0);
const vector = (mix: number[], amount: number) => mix.map((x) => x * amount);
/** Treat the conductor metals as separate single-input purchases.
 * A CES basket with just one ingredient has zero substitution. */
export function baskets(p: Params) {
  return assets.map((k) => {
    if (k === 'transmitted') return equipment.solar.weights;
    return k in equipment ? equipment[k as keyof typeof equipment].weights : p.metalMix.equipment;
  }).concat([rooftopEquipment.weights], conductorMix);
}
export function byAsset(xs: number[]): EquipmentBill {
  const values = { ...emptyProjects(), rooftop: 0, lineIron: 0, lineAluminium: 0, lineCopper: 0, lineLead: 0 };
  for (let k = 0; k < materialKinds.length; k++) values[materialKinds[k]!] = xs[k] ?? 0;
  return values;
}
export function invoice(units: Ingredients, prices: Ingredients, intensity = 1) {
  let total = (units.rooftop ?? 0) * (prices.rooftop ?? 0);
  for (const k of assets) total += units[k] * prices[k];
  return total * intensity + lineInvoice(units, prices);
}
export function materialOrders(bills: EquipmentBill[], paid: number[], unit: number, intensity: number) {
  const total = byAsset([]);
  for (let i = 0; i < bills.length; i++) {
    const bill = bills[i]!, f = paid[i]! * unit;
    for (const k of scalableKinds) total[k] += bill[k] * f * intensity;
    for (const k of conductors) total[k] += bill[k] * f;
  }
  return materialKinds.map((k) => total[k]);
}
const totalByMetal = (rows: number[][]) => metals.map((_, j) => rows.reduce((s, row) => s + row[j]!, 0));

export function conventionalMix(c: CountryInput) {
  return c.mining?.latest ? c.mining.mix : referenceMix;
}

export function newDeposits(c: CountryInput) {
  return c.expansionMix ?? conventionalMix(c);
}

export function openingInventory(c: CountryInput, inUse: number, p: Params) {
  const computeMix = equipment.compute.weights;
  return referenceMix.map((fraction, j) => {
    const equipment = initialEquipment(c, p);
    equipment.installed.compute *= computeMix[j]!;
    return { inUse: inUse * fraction, waiting: 0, equipment };
  });
}
type Inventory = ReturnType<typeof openingInventory>;

/** Retire each vintage at its purchased composition. A switch to aluminium
 * wiring today cannot turn copper already in the ground into aluminium. */
export function scrapByMetal(stock: Inventory, p: Params) {
  const retired = stock.map((s) => wornMetal(s.equipment, p));
  const lots = stock.map((s, j) => scrapAccount(s.inUse, s.waiting, retired[j]! * p.recoveryRate, p));
  return {
    lots, available: sum(lots.map((x) => x.available)), retired: sum(retired),
    inUse: sum(stock.map((x) => x.inUse)), waiting: sum(stock.map((x) => x.waiting)),
    pending: sum(stock.map((x) => metalTotal(x.equipment.pending))),
    installed: sum(stock.map((x) => metalTotal(x.equipment.installed))),
  };
}

export function closeInventory(
  stock: Inventory, scrap: ReturnType<typeof scrapByMetal>, utilization: number, ordinaryUnits: number,
  projects: BuildLedger, contents: Ingredients, design: Design, mix: InventoryRecipe, p: Params,
): Inventory {
  return stock.map((s, j) => {
    const x = scrap.lots[j]!;
    return {
      inUse: s.inUse - x.retired + ordinaryUnits * mix.ordinary[j]!,
      waiting: x.available * (1 - utilization),
      equipment: updateEquipment(s.equipment, projects, contents, design, p, mix.equipment[j]!),
    };
  });
}

export function metalOffers(
  inputs: CountryInput[], conventional: number[], mines: number[], scrap: ReturnType<typeof scrapByMetal>[], utilization: number[],
  operating?: number[][], additional?: number[][],
) {
  const primary = inputs.map((c, i) => vector(operating?.[i] ?? conventionalMix(c), conventional[i]!));
  const expansion = inputs.map((c, i) => vector(additional?.[i] ?? newDeposits(c), mines[i]!));
  const recycled = scrap.map((s, i) => s.lots.map((x) => x.available * utilization[i]!));
  const processing = expansion.map((row, i) => row.map((x, j) => x + recycled[i]![j]!));
  const supply = primary.map((row, i) => row.map((x, j) => x + processing[i]![j]!));
  return {
    supply, processing, available: totalByMetal(supply),
    primary: totalByMetal(primary), expansion: totalByMetal(expansion), recycled: totalByMetal(recycled),
  };
}

export interface InventoryRecipe { ordinary: number[]; equipment: Quantities[] }
export function inventoryRecipe(mix: ReturnType<typeof priceMix>): InventoryRecipe {
  return { ordinary: mix.ordinary, equipment: metals.map((_, j) => byAsset(mix.recipes.map((w) => w[j]!))) };
}

/** Infer ordinary demand once, after deducting each type of equipment
 * actually ordered. Opening prices are exactly one for every material. */
export function ordinaryRecipe(available: number[], recipes: number[][], orders: number[]) {
  const ordinary = [...available];
  for (let k = 0; k < recipes.length; k++) {
    const dose = recipes[k]!, units = orders[k]!;
    for (let j = 0; j < ordinary.length; j++) ordinary[j] = ordinary[j]! - units * dose[j]!;
  }
  if (!ordinary.every((x) => x > 0)) throw new RangeError('Opening equipment requires more metal than is available');
  return vector(ordinary, 1 / sum(ordinary));
}

export function unitCost(weights: number[], prices: number[], sigma: number) {
  const power = 1 - sigma;
  if (Math.abs(power) < 1e-8) return Math.exp(value(weights, prices.map(Math.log)));
  return Math.pow(value(weights, prices.map((price) => price ** power)), 1 / power);
}

/** Several uses, seven markets. For use k the cost-minimizing demand
 * for j is Q_k a_kj (C_k / p_j)^sigma. Divide by the offered supply
 * of j and invert to find the relative prices. Each use's weight in
 * the inverse is proportional to Q_k C_k^sigma. The outer solver also
 * clears the price level, funding of each order and these weights.
 * The cost of the ordinary input bundle is the numeraire here. */
export function priceMix(
  available: number[], ordinary: number[], baskets: number[][], shares: number[], sigma: number,
  stock?: { level: number; strike: number[] },
) {
  const volume = sum(available);
  const desired = vector(ordinary, Math.max(0, 1 - sum(shares)));
  for (let k = 0; k < baskets.length; k++) {
    const w = baskets[k]!, fraction = shares[k]!;
    for (let j = 0; j < w.length; j++) desired[j] = desired[j]! + w[j]! * fraction;
  }
  const inverse = available.map((q, j) => (desired[j]! * volume / q) ** (1 / sigma));
  const initial = vector(inverse, 1 / unitCost(ordinary, inverse, sigma));
  const relative = stock ? warehouseQuotes(inverse, ordinary, sigma, initial, stock.level, stock.strike) : initial;
  const release = stock ? relative.map((z, j) => saleFraction(stock.level * z, stock.strike[j]!)) : relative.map(() => 1);
  const receipts = relative.map((z, j) => z * release[j]!);
  const hardware = baskets.map((a) => unitCost(a, relative, sigma));
  const demand = (a: number[], unit: number) => a.map((w, j) => w * (unit / relative[j]!) ** sigma);
  const goodsRecipe = demand(ordinary, 1);
  const recipes = baskets.map((a, k) => demand(a, hardware[k]!));
  return {
    relative, hardware, ordinary: goodsRecipe, recipes, release, receipts, value: value(available, receipts),
    ordinaryMass: sum(goodsRecipe), equipmentMass: recipes.map(sum),
    weight: (goods: number, orders: number[]) => {
      const pitched = orders.map((x, k) => x * hardware[k]! ** sigma);
      return vector(pitched, 1 / (goods + sum(pitched)));
    },
  };
}

export function metalSalesByType(
  offers: ReturnType<typeof metalOffers>, mix: ReturnType<typeof priceMix>, price: number, goods: number, orders: number[],
  stocks?: { opening: number[]; closing: number[] },
): MetalSale[] {
  return metals.map((name, j) => {
    const base = usdPerTonne[j]!;
    const index = price * mix.relative[j]!;
    const q = byAsset(materialKinds.map((_, k) => orders[k] ? orders[k]! * mix.recipes[k]![j]! / base : 0));
    const equipmentByUse = {
      solar: q.solar, rooftop: q.rooftop, remoteSolar: q.transmitted, transmission: q.lineIron + q.lineAluminium + q.lineCopper + q.lineLead,
      wind: q.wind + q.offshore,
      stations: q.thermal + q.coalPlant + q.fusion + q.geothermal, storage: q.storage,
      robots: q.robots, compute: q.compute,
      processing: q.mines + q.lithium + q.food + q.retrofit + q.oil + q.gas + q.coal,
    };
    const machinery = sum(Object.values(equipmentByUse));
    return {
      name, price: index, usdPerTonne: base * index,
      primary: offers.primary[j]! / base, expansion: offers.expansion[j]! / base, recycled: offers.recycled[j]! / base,
      openingInventory: (stocks?.opening[j] ?? 0) / base, closingInventory: (stocks?.closing[j] ?? 0) / base,
      ordinary: goods * mix.ordinary[j]! / base, equipment: machinery, equipmentByUse,
    };
  });
}
