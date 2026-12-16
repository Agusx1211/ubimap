import { lineInvoice, lineWiring, scaledRating, type EquipmentBill, type Ingredients } from './line-metals';
import { released, type SaleCurve } from './warehouses';
import { clearingPrice, solarGwPerTwh } from './tech';
import { storageOverbuild } from './energy';
import type { LineBill } from './interconnect';
import type { CountryInput } from './types';
import type { Params } from './params';

import { assets, emptyProjects, type BuildKind, type BuildLedger, type Quantities } from './construction';

export interface Design {
  /** Share of reference metal left in each new order. */
  intensity: number;
  /** Extra workshop inputs per dollar of reference metal content. */
  rework: number;
  /** Change to the quote at a reference metal price of one. */
  adjustment: number;
  /** Power used for alternative materials per dollar of rework. */
  kwh: number;
}

/** A maker can economize on metal with more processing, different
 * materials and more expensive assembly. At intensity m the last unit
 * saved costs m^(-1/elasticity) in workshop output. Equate that marginal
 * cost to the metal price relative to fabrication, then integrate the
 * total retooling bill. Unchanged designs are optimal at ordinary prices.
 * A finite price never makes a metal-free motor. */
export function equipmentDesign(price: number, workshop: number, kwh: number, p: Params): Design {
  const elasticity = p.materialDesign.elasticity;
  const relative = Math.max(1, 1 + (price - 1) / workshop);
  const intensity = relative ** -elasticity;
  const rework = elasticity === 1 ? Math.log(relative) :
    elasticity * Math.expm1((1 - elasticity) * Math.log(relative)) / (1 - elasticity);
  return { intensity, rework, adjustment: Math.max(0, rework + intensity - 1), kwh };
}

export function processingCapital(x: Quantities, grade: number, p: Params) {
  return x.food * p.processing.foodCapital + x.mines * p.processing.mineCapital * grade + x.lithium + x.retrofit + x.oil + x.gas + x.coal;
}

function ratedWind(c: CountryInput, line: LineBill, p: Params) {
  return line.turbines?.size.wind ?? p.wind.overbuild * storageOverbuild(p) / (c.windCapacityFactor * 8.76);
}

/** Reference bill of materials, in fixed dollars of seven metals. Panels
 * constructed abroad belong to the buyer, including at retirement. */
export function componentMetal(c: CountryInput, p: Params, x: Quantities, grade: number, line: LineBill): EquipmentBill {
  const wiring = line.rating && x.transmitted > 0 ? lineWiring(scaledRating(line.rating, x.transmitted)) :
    { lineIron: 0, lineAluminium: 0, lineCopper: 0, lineLead: 0 };
  const roofs = line.roofShare ?? 0;
  const localKw = x.solar * solarGwPerTwh(c.solarCapacityFactor, c.solarOverbuild) * 1e6;
  return {
    ...wiring,
    rooftop: localKw * roofs * p.solar.roofMetalPerKw,
    robots: x.robots * p.robotMetal,
    compute: x.compute * 1e6 * p.computeMetalPerKw,
    solar: localKw * (1 - roofs) * p.solarMetalPerKw,
    transmitted: x.transmitted * line.panelsGw * 1e6 * p.solarMetalPerKw,
    wind: x.wind * (ratedWind(c, line, p) * 1e6 * p.wind.metalPerKw + (line.turbines?.links.wind ?? 0) * p.processPlant.metal),
    offshore: x.offshore * ((line.turbines?.size.offshore ?? 0) * 1e6 * p.wind.offshoreMetalPerKw +
      (line.turbines?.links.offshore ?? 0) * p.processPlant.metal),
    geothermal: x.geothermal * 1e6 * p.geothermal.metalPerKw / (p.geothermal.capacityFactor * 8.76),
    fusion: x.fusion * 1e6 * p.fusion.metalPerKw / (p.fusion.capacityFactor * 8.76),
    coalPlant: x.coalPlant * 1e6 * p.coalPlant.metalPerKw / (p.coalPlant.capacityFactor * 8.76),
    thermal: x.thermal * 1e6 * p.thermalMetalPerKw / (p.thermal.capacityFactor * 8.76),
    storage: x.storage * 1e6 * p.storage.metalPerKwh,
    lithium: x.lithium * p.processPlant.metal,
    mines: x.mines * p.processing.mineCapital * grade * p.processPlant.metal,
    food: x.food * p.processing.foodCapital * p.processPlant.metal,
    retrofit: x.retrofit * p.processPlant.metal,
    oil: x.oil * p.processPlant.metal, gas: x.gas * p.processPlant.metal, coal: x.coal * p.processPlant.metal,
    structures: 0, // accounted for with ordinary products
  };
}

/** Inputs eligible for retooling. Fixed conductor and core masses are separate. */
export function metalContent(c: CountryInput, p: Params, x: Quantities, grade: number, line: LineBill) {
  return scalableMetal(componentMetal(c, p, x, grade, line));
}

export function metalTotal(x: Ingredients, intensity = 1) {
  return scalableMetal(x) * intensity + (x.lineIron ?? 0) + (x.lineAluminium ?? 0) + (x.lineCopper ?? 0) + (x.lineLead ?? 0);
}

function scalableMetal(x: Ingredients) {
  let total = x.rooftop ?? 0;
  for (const k of assets) total += x[k];
  return total;
}

function wear(k: BuildKind, p: Params) {
  switch (k) {
    case 'robots': case 'compute': return p.depreciation[k];
    case 'geothermal': return 1 / p.geothermal.lifetime;
    case 'storage': return p.storage.wear;
    case 'coal': case 'oil': case 'gas': return p.upstream.decline[k];
    case 'mines': case 'lithium': case 'food': case 'retrofit': return p.processing.wear;
    default: return p.energyWear;
  }
}

/** These balances are physical. A new spot price or a more efficient
 * design cannot change the amount of metal in an older machine. */
export function initialEquipment(c: CountryInput, p: Params) {
  const installed = emptyProjects();
  installed.compute = c.computeGw * 1e6 * p.computeMetalPerKw;
  return { installed, pending: emptyProjects() };
}
type MetalLedger = ReturnType<typeof initialEquipment>;

export function wornMetal(x: MetalLedger, p: Params) {
  let retired = 0;
  for (const k of assets) retired += x.installed[k] * wear(k, p);
  return retired;
}

export function updateEquipment(
  opening: MetalLedger, projects: BuildLedger, reference: Ingredients, design: Design, p: Params, component: Ingredients,
): MetalLedger {
  const pending = emptyProjects(), installed = emptyProjects();
  for (const k of assets) {
    const quantity = projects.pending[k] + projects.paid[k];
    const held = opening.pending[k] + reference[k] * design.intensity * component[k] +
      (k === 'transmitted' ? lineInvoice(reference, component) : 0) +
      (k === 'solar' ? (reference.rooftop ?? 0) * design.intensity * (component.rooftop ?? 0) : 0);
    // Pending orders of a single type are fungible. Average their contents,
    // just as for each cohort's capital book, when releasing the equipment.
    const ready = quantity > 0 ? Math.min(1, projects.completed[k] / quantity) : 1;
    pending[k] = held * (1 - ready);
    installed[k] = opening.installed[k] * (1 - wear(k, p)) + held * ready;
  }
  return { installed, pending };
}

/** Extra electricity purchased alongside each order, in TWh. This excludes
 * running the finished assets, charged separately during dispatch. */
export function equipmentEnergy(c: CountryInput, p: Params, x: Quantities, grade: number, design: Design, line: LineBill) {
  const g = p.embodied;
  const solar = x.solar * solarGwPerTwh(c.solarCapacityFactor, c.solarOverbuild)
    + x.transmitted * line.panelsGw;
  const wind = x.wind * ratedWind(c, line, p), offshore = x.offshore * (line.turbines?.size.offshore ?? 0);
  const feeders = line.turbines ? x.wind * line.turbines.links.wind + x.offshore * line.turbines.links.offshore : 0;
  const coalPlant = x.coalPlant / (p.coalPlant.capacityFactor * 8.76);
  const thermal = x.thermal / (p.thermal.capacityFactor * 8.76);
  const geothermal = x.geothermal / (p.geothermal.capacityFactor * 8.76);
  const fusion = x.fusion / (p.fusion.capacityFactor * 8.76);
  const extra = design.rework * design.kwh / 1e9;
  const reference = metalContent(c, p, x, grade, line);
  const robots = x.robots * (p.robotBuildKwh / 1e9 + p.robotMetal * extra);
  const infrastructure = (solar * g.solar + wind * g.wind + offshore * g.offshore + thermal * g.thermal + coalPlant * g.coalPlant + fusion * g.fusion + geothermal * g.geothermal
    + x.compute * g.compute + x.storage * g.storage) / 1000 +
      (processingCapital(x, grade, p) + line.cableCost * x.transmitted + feeders) * p.processPlant.kwh / 1e9 + (reference - x.robots * p.robotMetal) * extra;
  return { robots, infrastructure, total: robots + infrastructure };
}

/** Both depleted ore and high throughput push extraction towards costlier
 * material. The slope is uncertain. There is no fourfold maximum output. */
export function oreGrade(throughput: number, mined: number, endowment: number, p: Params, years: number) {
  if (endowment <= 0) return 1;
  return (1 + (throughput + mined / years) / endowment) ** p.processing.oreElasticity;
}

/** Share of operating surplus at reference prices. A CES substitution
 * between metal and other production inputs prevents a metal importer
 * from committing more to a single input than its total input budget.
 * A site whose power bill consumes that budget has no discretionary bid. */
export function materialBid(normal: number, budget: number) {
  const reference = Math.max(0, Math.min(normal, budget));
  return { reference, share: budget > 0 ? reference / budget : 0 };
}

export function productionMetal(bid: ReturnType<typeof materialBid>, price: number, relativePrice: number) {
  return bid.reference * relativePrice / (price * (1 + bid.share * (relativePrice - 1)));
}

/** Nominal cash includes labor, machines and sites. Only the metal part of
 * the invoice changes when calculating how much could be bought at p. */
export function orderMetal(quantity: number, referenceBill: number, cash: number, price: number) {
  if (quantity <= 0 || cash <= 0) return 0;
  return quantity * Math.min(1, cash / (referenceBill + quantity * (price - 1)));
}

export interface OreDemand {
  ordinary: number;
  equipment: number;
  bill: number;
  credit: number;
  scrap: number;
  conventional: number;
  /** Opening warehouse stock and its normal price, in ordinary baskets. */
  inventory?: { stock: number; price: number };
}

/** Renewal of the observed orders with their original cash budgets.
 * All quantities here are measured in units of the ordinary metal mix. */
export function orePurchases(forecast: OreDemand, price: number, elasticity: number) {
  return forecast.ordinary * price ** -elasticity +
    orderMetal(forecast.equipment, forecast.bill, forecast.credit, price);
}

export function oreSales(forecast: OreDemand, production: number, price: number, stockDays: number) {
  if (!forecast.inventory) return production;
  const { stock, price: normal } = forecast.inventory;
  return (production + stock) * price / (price + stockDays / 365 * normal);
}

/** Bidders name a maximum spend before spot prices clear. An unexpected
 * metal price rise buys fewer machines. It cannot consume the money
 * earmarked for buildings and restoration of existing infrastructure. */
export function settleOrder(fabrication: number, metal: number, buildings: number, bid: number, price: number) {
  const full = fabrication + (price - 1) * metal;
  const spend = Math.min(full, bid);
  const fraction = full > 0 ? spend / full : 1;
  return { cost: buildings + spend, fraction };
}

export interface MetalMarket {
  ordinary: ReturnType<typeof materialBid>[];
  fabrication: number[];
  tonnesAtReferencePrices: number[];
  buildings: number[];
  bids: number[];
  supply: number;
  warehouses?: SaleCurve;
  elasticity: number;
  /** Each buyer's project-weighted input cost relative to ordinary goods. */
  hardware: number[];
}

/** Solve for the spot price with cash held fixed. The derivative includes
 * both changes of regime in equipment purchasing. An order can be limited
 * by its original budget or by final financing. A safeguarded step in log
 * prices is particularly useful near the kink where a bid is fully met. */
export function clearMetal(m: MetalMarket, cash: number[], previous: number) {
  function response(price: number) {
    const power = price ** (1 - m.elasticity);
    let demand = 0, slope = 0;
    for (let i = 0; i < m.ordinary.length; i++) {
      const o = m.ordinary[i]!;
      const general = productionMetal(o, price, power);
      const share = o.share * power / (1 + o.share * (power - 1));
      demand += general;
      slope += general * (m.elasticity + (1 - m.elasticity) * share);
      const quantity = m.tonnesAtReferencePrices[i]!;
      if (quantity <= 0 || cash[i]! <= 0) continue;
      const hardware = m.hardware[i]!;
      const full = m.fabrication[i]! + (hardware * price - 1) * quantity;
      const spend = Math.min(full, m.bids[i]!);
      const total = m.buildings[i]! + spend;
      const ordered = quantity * hardware * (spend / full) * Math.min(1, cash[i]! / total);
      demand += ordered;
      if (full > spend) slope += ordered * quantity * hardware * price / full;
      else if (cash[i]! < total) slope += ordered * quantity * hardware * price / total;
    }
    const offer = m.warehouses ? released(m.warehouses, price) : { sales: m.supply, slope: 0 };
    return { demand, sales: offer.sales, slope: slope + offer.slope * demand / offer.sales };
  }
  if (!(m.supply > 0) || !(previous > 0)) throw new RangeError('Check metal supply and the last quote');
  let price = previous, lower = 0, upper = Infinity;
  for (let k = 0; k < 15; k++) {
    const { demand, sales, slope } = response(price);
    const gap = Math.log(demand / sales);
    if (Math.abs(gap) <= 1e-12) return price;
    if (gap > 0) lower = price;
    else upper = price;
    const candidate = price * Math.exp(gap * demand / slope);
    if (lower < candidate && candidate < upper) price = candidate;
    else if (lower > 0 && upper < Infinity) price = Math.sqrt(lower * upper);
    else break;
  }
  return clearingPrice((p) => {
    const { demand, sales } = response(p);
    return demand - sales;
  }, previous);
}
