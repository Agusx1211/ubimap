import { sodiumMetalRatio } from '../data/equipment';
import { lithiumBenchmark as base } from '../data/lithium';
import type { Params } from './params';
import type { CountryInput } from './types';

/** All stocks and physical flows here are contained lithium, in tonnes.
 * Financial values use constant dollars, including the chemical part of
 * a cell pack. The alternate input substitutes at the pack factory. */
export interface LithiumStock {
  reserves: number;
  undeveloped: number;
  capacity: number;
  primaryStock: number;
  recoveredStock: number;
  installed: number;
  otherCells: number;
  inTransit: number;
}

export interface LithiumYear extends LithiumStock {
  extracted: number;
  recycled: number;
  primarySold: number;
  recoveredSold: number;
  other: number;
  grid: number;
  alternativeGwh: number;
  delivered: number;
  added: number;
  converted: number;
  miningTwh: number;
  sales: number;
  purchases: number;
}

export interface BatteryYear {
  remainingTonnes: number;
  undevelopedTonnes: number;
  extractionCapacityTonnes: number;
  installedTonnes: number;
  otherCellTonnes: number;
  inTransitTonnes: number;
  minedStockTonnes: number;
  scrapTonnes: number;
  recoveredTonnes: number;
  freshTonnes: number;
  primarySoldTonnes: number;
  reusedTonnes: number;
  deliveredTonnes: number;
  gridTonnes: number;
  otherTonnes: number;
  convertedTonnes: number;
  alternativeGwh: number;
  lithiumGwh: number;
  pricePerTonne: number;
  collectorSaving: number;
  sodiumPremium: number;
  switchPrice: number;
}

export function openingBatteries(c: CountryInput): LithiumStock {
  const d = c.lithium;
  return { reserves: d?.reserve ?? 0, undeveloped: d ? d.resource - d.reserve : 0,
    capacity: d?.production ?? 0, primaryStock: 0, recoveredStock: 0,
    installed: 0, otherCells: 0, inTransit: 0 };
}

export function baseLithium(inputs: CountryInput[], p: Params) {
  const production = inputs.reduce((s, c) => s + (c.lithium?.production ?? 0), 0);
  const fraction = production / base.worldMine;
  const grid = base.gridGwh * p.lithium.tonnesPerGwh;
  const nonGrid = Math.max(0, base.worldUse - grid);
  const cellShare = nonGrid ? Math.max(0, base.worldUse * base.batteryShare - grid) / nonGrid : 0;
  const market = inputs.reduce((s, c) => s + c.manufacturing, 0);
  const ordinary = inputs.map((c) => market ? nonGrid * fraction * c.manufacturing / market : 0);
  return { ordinary, grid: grid * fraction, cellShare };
}

export const recycle = (stock: LithiumStock, p: Params) => p.recoveryRate *
  (stock.installed * p.storage.wear + stock.otherCells / p.lithium.otherLife);

export function packInputs(costPerKwh: number, p: Params) {
  const rawPerKwh = base.reference * p.lithium.tonnesPerGwh / 1e6;
  const assembly = costPerKwh - rawPerKwh;
  if (!(assembly > 0)) throw new RangeError('Storage quote is smaller than the lithium input');
  const alternate = rawPerKwh + p.lithium.alternativePremium * costPerKwh;
  return { assembly, alternate, collectorSaving: 0, relative: alternate, switchPrice: alternate * 1e6 / p.lithium.tonnesPerGwh };
}

type Pack = ReturnType<typeof packInputs>;

/** The observed alternative premium already includes the difference in
 * collector metals. Preserve that comparison at reference prices. The
 * current switch price then reflects what both sets of metals cost now. */
export function priceCollectors(pack: Pack, quotes: { lfp: number; sodium: number },
  metalUnit: number, intensity: number, p: Params): Pack {
  const metals = p.storage.metalPerKwh * metalUnit;
  const alternate = pack.alternate + (1 - sodiumMetalRatio) * metals;
  const relative = alternate + (quotes.sodium - quotes.lfp) * intensity * metals;
  return { assembly: pack.assembly, alternate, relative, collectorSaving: pack.alternate - relative, switchPrice: Math.max(0, relative) * 1e6 / p.lithium.tonnesPerGwh };
}
export interface LithiumOffer {
  /** Metal available for sale, including inventories. */
  primary: number;
  recycled: number;
  /** Tonnes demanded by other buyers at the reference price. */
  competing: number;
}

export const ordinaryLithium = (wanted: number, price: number, p: Params) =>
  wanted * Math.max(0, 1 + p.lithium.demandElasticity * (1 - price / base.reference));

/** Single auction for vehicles, other uses and funded stationary cells.
 * Other uses have a linear distribution of willingness to pay matching
 * the measured elasticity at the reference price. Grid cells may switch
 * to a different chemistry at a known replacement cost. Producers keep
 * title to unsold metal, using the same stock cover as other minerals. */
export function clearLithium(offer: LithiumOffer, gwh: number | ((chemicalPerKwh: number) => number), pack: Pack, p: Params) {
  const { competing, primary, recycled } = offer;
  const pool = primary + recycled;
  const tonnes = p.lithium.tonnesPerGwh;
  // A fixed engineering requirement and a capped purchasing budget have
  // different demand curves. Reprice the latter inside the auction. Near
  // stock exhaustion even a tiny order change can move the spot price a lot.
  const demand = (price: number) => tonnes * (typeof gwh === 'number' ? gwh : gwh(Math.min(pack.relative, price * tonnes / 1e6)));
  const capacityAtSwitch = demand(pack.switchPrice);
  if (!(Math.min(competing, primary, recycled, capacityAtSwitch) >= 0)) throw new RangeError('Negative lithium bid or offer');
  const strike = base.reference * p.metalStockDays / 365;
  const supply = (price: number) => price + strike > 0 ? pool * price / (price + strike) : pool;
  const others = (price: number) => ordinaryLithium(competing, price, p);
  const clearing = (includeGrid: boolean, ceiling: number) => {
    let lo = 0, hi = ceiling;
    if (supply(0) >= others(0) + (includeGrid ? demand(0) : 0)) return 0;
    for (let i = 0; i < 50; i++) {
      const trial = (lo + hi) / 2;
      if (supply(trial) >= others(trial) + (includeGrid ? demand(trial) : 0)) hi = trial;
      else lo = trial;
    }
    return hi;
  };
  const atSwitch = pack.relative < 0 ? 0 : supply(pack.switchPrice) - others(pack.switchPrice);
  let grid: number, price: number, capacity = capacityAtSwitch;
  if (atSwitch >= capacity && capacity > 0) {
    price = clearing(true, pack.switchPrice);
    capacity = demand(price);
    grid = capacity;
  } else if (atSwitch > 0 && capacity > 0) {
    grid = atSwitch;
    price = pack.switchPrice;
  } else {
    grid = 0;
    price = competing ? clearing(false, base.reference * (1 + 1 / p.lithium.demandElasticity)) : capacity ? pack.switchPrice : 0;
  }
  // At an empty mine, the linear demand curve ends at zero. Use physical
  // availability for that endpoint so no country buys a rounding residue.
  const other = Math.min(others(price), Math.max(0, pool - grid));
  const recoveredSold = Math.min(recycled, grid + other);
  const primarySold = Math.min(primary, Math.max(0, grid + other - recoveredSold));
  const lithiumShare = capacity > 0 ? grid / capacity : 0;
  const chemical = lithiumShare * price * tonnes / 1e6 + (1 - lithiumShare) * pack.alternate;
  const sodiumPremium = pack.relative - price * tonnes / 1e6;
  return { price, chemical, grid, other, recoveredSold, primarySold, switchPrice: pack.switchPrice,
    collectorSaving: pack.collectorSaving, sodiumPremium,
    lithiumShare, potentialGwh: Math.max(0, atSwitch) / tonnes };
}

type Market = ReturnType<typeof clearLithium>;
export interface LithiumOrder {
  extracted: number;
  recycled: number;
  primary: number;
  reclaimed: number;
  wanted: number;
  miningTwh: number;
}

export function batteryAvailability(lots: LithiumOrder[]) {
  return lots.reduce((s, x) => {
    s.primary += x.primary;
    s.recycled += x.reclaimed;
    s.competing += x.wanted;
    return s;
  }, { primary: 0, recycled: 0, competing: 0 });
}

export function allocateLithium(order: LithiumOrder, offer: LithiumOffer, sale: Market, paid: number, p: Params) {
  const primarySold = offer.primary ? sale.primarySold * (order.primary / offer.primary) : 0;
  const recoveredSold = offer.recycled ? sale.recoveredSold * (order.reclaimed / offer.recycled) : 0;
  const other = offer.competing ? sale.other * (order.wanted / offer.competing) : 0;
  const grid = paid * sale.lithiumShare * p.lithium.tonnesPerGwh;
  const alternativeGwh = paid * (1 - sale.lithiumShare);
  return { other, grid, alternativeGwh, primarySold, recoveredSold,
    sales: (primarySold + recoveredSold) * sale.price, purchases: (other + grid) * sale.price };
}

export function summarizeBatteries(rows: LithiumYear[], sale: Market, p: Params): BatteryYear {
  const sum = (k: keyof LithiumYear) => rows.reduce((s, r) => s + r[k], 0);
  return {
    remainingTonnes: sum('reserves'), undevelopedTonnes: sum('undeveloped'), extractionCapacityTonnes: sum('capacity'),
    installedTonnes: sum('installed'), otherCellTonnes: sum('otherCells'), inTransitTonnes: sum('inTransit'),
    minedStockTonnes: sum('primaryStock'), scrapTonnes: sum('recoveredStock'),
    freshTonnes: sum('extracted'), recoveredTonnes: sum('recycled'), deliveredTonnes: sum('delivered'),
    primarySoldTonnes: sum('primarySold'), reusedTonnes: sum('recoveredSold'), convertedTonnes: sum('converted'),
    gridTonnes: sum('grid'), otherTonnes: sum('other'), alternativeGwh: sum('alternativeGwh'),
    collectorSaving: sale.collectorSaving, sodiumPremium: sale.sodiumPremium,
    lithiumGwh: sum('grid') / p.lithium.tonnesPerGwh, pricePerTonne: sale.price, switchPrice: sale.switchPrice,
  };
}

export function deliverBatteries(row: LithiumYear, cellShare: number, p: Params): LithiumStock {
  return {
    reserves: Math.max(0, row.reserves - row.extracted + row.converted),
    undeveloped: Math.max(0, row.undeveloped - row.converted),
    capacity: row.capacity * (1 - p.processing.wear) + row.added,
    primaryStock: Math.max(0, row.primaryStock + row.extracted - row.primarySold),
    recoveredStock: Math.max(0, row.recoveredStock + row.recycled - row.recoveredSold),
    installed: row.installed * (1 - p.storage.wear) + row.delivered,
    otherCells: row.otherCells * (1 - 1 / p.lithium.otherLife) + row.other * cellShare,
    inTransit: Math.max(0, row.inTransit + row.grid - row.delivered),
  };
}
