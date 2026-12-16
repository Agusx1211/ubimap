import { addRating, emptyRating, lineInvoice, scaledRating, type Ingredients } from './line-metals';
import { fusionArea } from './premises';
import { windBill, type WindSite, type WindStart } from './wind';
import type { CountryInput } from './types';
import type { Params } from './params';
import { capitalDelay, leadTime, type Quantities } from './construction';
import { lineLeadTime, meter, type Contract, type LineBill, type Route } from './interconnect';
import type { Drilling, Field } from './geothermal';
import { chooseSites } from './site-choice';
import { clearLeases, unusedRoofs, type Application, type Lease, type SiteTerms } from './siting';
import { storageOverbuild } from './energy';
import { firmSolarCost, solarGwPerTwh } from './tech';

export interface GridState {
  plots?: import('./premises').Plots;
  roofs?: number;
  solar: number;
  wind: number;
  thermal: number;
  coalPlant: number;
  fusion: number;
  geothermal: number;
  transmitted: number;
  hosted: number;
  remoteSource: number;
  storage: number;
}

export type Generation = 'offshore' | Exclude<keyof GridState, 'plots' | 'roofs' | 'hosted' | 'remoteSource' | 'storage'>;
export interface ConnectionPrice {
  key: Generation;
  /** Cost per annual kWh including expected workshop and material charges. */
  purchase: number;
  yearly: number;
  /** Weighted years to delivery, including the host end of a new line. */
  years?: number;
  /** Annual cost per kWh of waiting for production, in the quote only. */
  carry?: number;
}

export interface Source extends ConnectionPrice {
  /** Local up-front expenditure per firm annual kWh at reference prices. */
  capital: number;
  left: number;
  route?: Route;
  field?: Field;
  windSite?: WindSite;
  roofOnly?: boolean;
  lease?: Lease;
}

export interface EquipmentPrices {
  panel: number;
  time: number;
  hostTimes: number[];
  wind: number;
  cell: number;
  fusion: number;
  fuel: number;
  coal: number;
  metalPremium: Ingredients;
  workshop: number;
  imports: number;
  charge: number;
}

// A sum of hundreds of grid commitments can leave a few ulps of
// apparent headroom at an exhausted site. Do not list that residue
// as an available technology, even for the first price enquiry.
function spare(total: number, booked: number) {
  const net = total - booked;
  return net > 1e-12 * Math.max(1, total) ? net : 0;
}

export function generationMenu(
  c: CountryInput, grid: GridState, costs: EquipmentPrices, fusionAvailable: boolean, p: Params,
  routes: Route[], spareSites: number[], heat: Field[], drilling: number,
  turbines: { site: WindSite; free: number }[] = [],
  lease?: { local: SiteTerms; all: SiteTerms[] },
): Source[] {
  const local = 0.5 + 0.5 * costs.imports;
  const charge = costs.charge + p.energyWear;
  const renewable = (price: number, capacity: number, overbuild: number) =>
    firmSolarCost(price, capacity, overbuild, costs.cell, p.storage.hours);
  const localSolar = renewable(costs.panel, c.solarCapacityFactor, c.solarOverbuild) * local;
  const wind = renewable(costs.wind, c.windCapacityFactor, p.wind.overbuild * storageOverbuild(p)) * local;
  const fusion = costs.fusion / (p.fusion.capacityFactor * 8.76) * local;
  const thermal = p.thermal.costPerWatt / (p.thermal.capacityFactor * 8.76) * local;
  // Include anticipated material cost and faster cell replacement in
  // technology choice. The actual invoice uses the clearing metal price.
  const metal = (premium: number, dollarsPerKw: number, factor: number) => premium * dollarsPerKw * factor / 1000;
  const charges = costs.metalPremium;
  const storageMetal = p.storage.metalPerKwh * p.storage.hours * charges.storage / 8760;
  const cells = costs.cell * local * p.storage.hours / 8760;
  const bank = (cells * costs.workshop + storageMetal) * (p.storage.wear - p.energyWear);
  const solarMetal = metal(charges.solar, p.solarMetalPerKw, solarGwPerTwh(c.solarCapacityFactor, c.solarOverbuild));
  const windMetal = metal(charges.wind, p.wind.metalPerKw, solarGwPerTwh(c.windCapacityFactor, p.wind.overbuild * storageOverbuild(p)));
  const combustionMetal = metal(charges.thermal, p.thermalMetalPerKw, 1 / (p.thermal.capacityFactor * 8.76));
  const nuclearMetal = metal(charges.fusion, p.fusion.metalPerKw, 1 / (p.fusion.capacityFactor * 8.76));
  const sources: Source[] = [];
  const yearsToPower = (key: Generation, route?: Route) => {
    if (route) return lineLeadTime(costs.time, costs.hostTimes[route.host]!, p);
    const plant = leadTime(key, costs.time, p);
    return key === 'solar' || key === 'wind' || key === 'offshore'
      ? Math.max(plant, leadTime('storage', costs.time, p)) : plant;
  };
  const source = (key: Generation, capital: number, inputs: number, extra: number, left: number, route?: Route, lease?: Lease) => {
    if (left <= 0) return;
    const purchase = capital * costs.workshop + inputs;
    const years = yearsToPower(key, route);
    // Storage wear is part of capital recovery. Lease payments,
    // royalties and fuel are paid only once production begins.
    const wear = route ? bank * route.sent : key === 'solar' || key === 'wind' ? bank : 0;
    const carry = (purchase * charge + wear) * (capitalDelay(years, costs.charge) - 1);
    const yearly = purchase * charge + carry + extra;
    sources.push({ key, capital, purchase, yearly, years, carry, left, route, lease });
  };
  const roofs = unusedRoofs(c, grid);
  if (roofs > 1e-12) {
    // Smaller installations pay for extra work on the building. Only
    // this installation premium responds to the local crew. The common
    // panel and storage prices already include manufacturing learning.
    const extra = costs.panel * p.solar.roofPremium * (costs.time / p.construction.timeScale);
    const roofCost = renewable(costs.panel + extra, c.solarCapacityFactor, c.solarOverbuild) * local;
    const roofMetal = metal(charges.rooftop ?? charges.solar, p.solar.roofMetalPerKw,
      solarGwPerTwh(c.solarCapacityFactor, c.solarOverbuild));
    source('solar', roofCost, roofMetal + storageMetal, bank, roofs);
    sources.at(-1)!.roofOnly = true;
  }
  source('solar', localSolar, solarMetal + storageMetal, bank + (lease?.local.farm.quote ?? 0) / 1e9,
    exportSites(c, grid), undefined, lease?.local.farm);
  if (!c.windSites) source('wind', wind, windMetal + storageMetal, bank, spare(c.windPotentialTwh, grid.wind));
  for (const { site, free } of turbines) {
    const { key, premium, gw, cable } = site;
    const cost = ((costs.wind * premium + cable) * gw * local + cells);
    const perKw = key === 'wind' ? p.wind.metalPerKw : p.wind.offshoreMetalPerKw;
    const inputs = metal(charges[key], perKw, gw) + charges[key] * p.processPlant.metal * cable * gw;
    const purchase = cost * costs.workshop + inputs + storageMetal;
    const siteLease = lease?.local.turbine[site.id];
    const years = yearsToPower(key);
    const carry = (purchase * charge + bank) * (capitalDelay(years, costs.charge) - 1);
    const yearly = purchase * charge + bank + carry + (siteLease?.quote ?? 0) / 1e9;
    sources.push({ key, capital: cost, purchase, yearly, years, carry,
      left: free, windSite: site, lease: siteLease });
  }
  if (fusionAvailable) {
    const room = grid.plots ? grid.plots.freeKm2 / grid.plots.fusionKm2PerTwh :
      spare(c.landKm2 / fusionArea(1, p), grid.fusion);
    source('fusion', fusion, nuclearMetal, 0, room);
  }
  source('thermal', thermal, combustionMetal, costs.fuel, Infinity);
  const coal = p.coalPlant;
  source('coalPlant', coal.costPerWatt * local / (coal.capacityFactor * 8.76),
    metal(charges.coalPlant, coal.metalPerKw, 1 / (coal.capacityFactor * 8.76)), costs.coal, Infinity);
  let accessible = 0;
  const deepMetal = metal(charges.geothermal, p.geothermal.metalPerKw, 1 / (p.geothermal.capacityFactor * 8.76));
  for (const field of heat) {
    if (!spare(field.remaining, 0)) continue;
    accessible += field.remaining;
    const capital = Math.max(field.floor, drilling) * local;
    const purchase = capital * costs.workshop + deepMetal;
    const years = yearsToPower('geothermal');
    const carry = purchase * (costs.charge + 1 / p.geothermal.lifetime) * (capitalDelay(years, costs.charge) - 1);
    const yearly = carry + purchase * (costs.charge + 1 / p.geothermal.lifetime + p.geothermal.maintenance);
    sources.push({ key: 'geothermal', capital, purchase, yearly, years, carry, left: accessible, field });
  }
  for (const route of routes) {
    const room = spareSites[meter(route)]!;
    if (room <= 0) continue;
    if (grid.plots && grid.plots.terminalKm2PerTwh > 0 && !spare(grid.plots.freeKm2, 0)) continue;
    const cable = route.cableCost / 1e9;
    const capital = (route.panelsGw * costs.panel + cable) * (route.domestic ? local : costs.imports) + cells * route.sent;
    const materials = metal(charges.transmitted, p.solarMetalPerKw, route.panelsGw) +
      (route.wiring ? lineInvoice(route.wiring, charges) / 1e9 : 0);
    const host = lease?.all[route.host];
    const siteLease = route.remote ? host?.remote : host?.farm;
    const rent = (siteLease?.quote ?? 0) / 1e9;
    const extra = (bank + rent) * route.sent + (route.domestic ? 0 : p.energyImport.royaltyPerMwh / 1000);
    source('transmitted', capital, materials + storageMetal * route.sent, extra, room * route.efficiency, route, siteLease);
  }
  sources.sort((a, b) => a.yearly - b.yearly);
  return sources;
}

const nearSites = (c: CountryInput, grid: GridState) => grid.plots ? grid.plots.farmTwh + c.rooftopSolarTwh :
  c.solarPotentialTwh - (c.solarSites?.remoteTwh ?? 0);

export function powerSites(c: CountryInput, g: GridState, own = 0) {
  return [exportSites(c, g, own), spare(c.solarSites?.remoteTwh ?? 0, g.remoteSource)];
}

/** Free nearby ground after existing reservations. Domestic roof space
 * is separate, and never an input to an export contract. */
export function exportSites(c: CountryInput, g: GridState, localFarms = 0) {
  return spare(nearSites(c, g), g.hosted + g.solar + unusedRoofs(c, g) + localFarms);
}

/** Unmatched load needs an existing connection. The resource cost of
 * displacing local industry belongs in the annual operating decision,
 * separate from the invoice for a new plant or line. */
export function connectionValue(quote: ConnectionPrice, wanted: number, supplied: number, forgone: number) {
  const unavailable = wanted > 0 ? Math.max(0, 1 - supplied / wanted) : 0;
  const scarcity = forgone * unavailable;
  return { ...quote, scarcity, yearly: quote.yearly + scarcity };
}

/** Buyers request a portfolio, in cost order, up to each source's
 * available supply. A site with one free kWh must not delay a whole
 * country by one bidding round. Domestic generation is committed first.
 * Split contested sites and fuel in proportion to simultaneous bids.
 * Only rejected quantities return to the market. Each round fills all
 * requests or exhausts one more shared source.
 * Meet incremental loads first and consider fuel savings second. */
export function siteGrid(
  countries: CountryInput[], menus: Source[][], grids: GridState[], orders: Quantities[],
  growth: number[], retire: number[], fuelRoom: { gas: number; coal: number }, savedFuel: (buyer: number, cost: number) => number,
  valuePerKwh?: number[],
) {
  const zero = () => countries.map(() => 0);
  const hosted = countries.flatMap(() => [0, 0]);
  const fuelAvailable = { ...fuelRoom };
  const fuelRequests = { gas: 0, coal: 0 };
  const links: Contract[][] = countries.map(() => []);
  const turbines: WindStart[][] = countries.map(() => []);
  const fields: Drilling[][] = countries.map(() => []);
  const lines: LineBill[] = countries.map(() => ({ sent: 0, panelsGw: 0, cableCost: 0 }));
  const capital = zero(), purchase = zero(), yearly = zero(), provided = zero();
  // Separate power applications from firm orders. Bids from different
  // routes can draw on the very same parcel of land.
  const provisional = orders.map((q) => ({ ...q }));
  const reserved = zero();
  const reservedWind = countries.map((c) => new Float64Array(c.windSites?.sites.length ?? 0));
  const reservedRoofs = zero(), orderedRoofs = zero();
  const farms = (i: number) => Math.max(0, provisional[i]!.solar - reservedRoofs[i]!);
  const stations = zero();
  // A line makes two land claims. Generation needs land at its source.
  // Conversion equipment at the receiving grid competes with nearby PV.
  function freeGround(i: number) {
    const grid = grids[i]!, plots = grid.plots;
    if (!plots) return Infinity;
    const farm = farms(i);
    return spare(plots.freeKm2, stations[i]! + provisional[i]!.fusion * plots.fusionKm2PerTwh +
      (farm + hosted[2 * i]!) * plots.farmKm2PerTwh);
  }
  const applications = new Map<Lease, Application[]>();
  type Use = 'growth' | 'replacement';
  interface Reservation { buyer: number; offer: Source; amount: number; purpose: Use; lease?: Application }
  const reservations: Reservation[] = [];
  function reserve(buyer: number, offer: Source, amount: number, purpose: Use) {
    if (amount <= 0) return;
    provisional[buyer]![offer.key] += amount;
    if (offer.roofOnly) reservedRoofs[buyer]! += amount;
    if (offer.windSite) reservedWind[buyer]![offer.windSite.id]! += amount;
    reserved[buyer]! += amount;
    const r: Reservation = { buyer, offer, amount, purpose };
    if (offer.lease) {
      // Production sets the maximum bid. The separate fuel saving
      // test is repeated at settlement with the new land price.
      const sent = offer.route?.sent ?? 1;
      const limit = valuePerKwh?.[buyer] ?? Infinity;
      const premium = (limit - offer.yearly) * 1e9 / sent;
      r.lease = { requested: amount * sent, approved: 0, offer: offer.lease.quote + premium };
      if (!applications.has(offer.lease)) applications.set(offer.lease, []);
      applications.get(offer.lease)!.push(r.lease);
    }
    if (offer.route) {
      hosted[meter(offer.route)]! += amount * offer.route.sent;
      stations[buyer]! += amount * offer.route.sent * (grids[buyer]!.plots?.terminalKm2PerTwh ?? 0);
    }
    reservations.push(r);
  }
  const forGrowth = zero(), duration = zero(), financing = zero();
  function commit({ buyer, offer, amount, purpose, lease }: Reservation, cleared: Map<Lease, number>) {
    const sent = offer.route?.sent ?? 1;
    const delta = offer.lease ? (cleared.get(offer.lease)! - offer.lease.quote) * sent / 1e9 : 0;
    const available = lease ? lease.approved / sent : amount;
    const replaced = provided[buyer]! - forGrowth[buyer]!;
    const q = purpose === 'growth' ? available :
      Math.min(available, savedFuel(buyer, offer.yearly + delta) - replaced);
    if (q <= 0) return;
    if (purpose === 'growth') forGrowth[buyer]! += q;
    orders[buyer]![offer.key] += q;
    if (offer.roofOnly) orderedRoofs[buyer]! += q;
    provided[buyer]! += q;
    duration[buyer]! += q * (offer.years ?? 1);
    financing[buyer]! += q * (offer.carry ?? 0);
    capital[buyer]! += q * offer.capital;
    purchase[buyer]! += q * offer.purchase;
    yearly[buyer]! += q * (offer.yearly + delta);
    if (offer.windSite) turbines[buyer]!.push([offer.windSite.id, q]);
    if (offer.field) fields[buyer]!.push({ field: offer.field, quantity: q });
    const line = offer.route;
    if (line) {
      const signed = links[buyer]!.find((x) => x.route === line);
      if (signed) signed.delivered += q;
      else links[buyer]!.push({ route: line, delivered: q });
      const bill = lines[buyer]!;
      bill.sent += q * line.sent;
      bill.panelsGw += q * line.panelsGw;
      bill.cableCost += q * line.cableCost;
      if (line.rating) addRating(bill.rating ??= emptyRating(), line.rating, q);
    }
  }

  function allocate(demand: number[], savings?: (buyer: number, cost: number) => number) {
    const purpose = savings ? 'replacement' : 'growth';
    const prior = reserved.slice();
    const firstFuel: ('gas' | 'coal' | undefined)[] = [];
    // Split new demand at equal marginal cost. Keep the original menu
    // behind those bids in case a site, terminal or fuel is rationed.
    const firstChoice = menus.map((menu, i) => savings ? [] :
      chooseSites(menu, i, demand[i]!, valuePerKwh?.[i] ?? Infinity));
    const cursor = new Uint32Array(countries.length);
    let left = demand.map((x, i) => {
      const bids = firstChoice[i]!;
      return bids.length ? Math.min(x, bids.reduce((s, b) => s + b.amount, 0)) : x;
    });
    while (left.some((q) => q > 0)) {
      // Snapshot all shared capacities before processing any buyer.
      // Buyers may be listed in any order, including upstream exporters.
      const remaining = new Float64Array(2 * countries.length);
      const stationRequests = new Float64Array(countries.length);
      for (let i = 0; i < countries.length; i++) {
        const c = countries[i]!, grid = grids[i]!;
        remaining[2 * i] = spare(exportSites(c, grid, farms(i)), hosted[2 * i]!);
        if (grid.plots) remaining[2 * i] = Math.min(remaining[2 * i]!, freeGround(i) / grid.plots.farmKm2PerTwh);
        remaining[2 * i + 1] = spare(spare(c.solarSites?.remoteTwh ?? 0, grid.remoteSource), hosted[2 * i + 1]!);
      }
      const requested = new Float64Array(remaining.length), bids: { buyer: number; offer: Source; amount: number }[] = [];
      const fossil = { gas: 0, coal: 0 };
      for (let i = 0; i < left.length; i++) {
        let need = left[i]!;
        if (!(need > 0)) continue;
        let replaced = reserved[i]! - prior[i]!;
        const menu = menus[i]!;
        const plots = grids[i]!.plots;
        const preferred = firstChoice[i]!;
        for (let j = cursor[i]!; j < menu.length + preferred.length; j++) {
          cursor[i] = j;
          const block = preferred[j];
          const offer = block?.source ?? menu[j - preferred.length]!;
          const wanted = block ? Math.min(need, block.amount) : need;
          // Load can stay unserved. A factory can forgo its output instead
          // of paying a higher annual connection bill to keep it running.
          if (!block && valuePerKwh && offer.yearly > valuePerKwh[i]!) break;
          if (savings) {
            need = Math.min(need, savings(i, offer.yearly) - replaced);
            if (!(need > 0)) break;
          }
          let amount: number;
          if (offer.route) {
            const host = meter(offer.route), sent = offer.route.sent;
            const yard = (plots?.terminalKm2PerTwh ?? 0) * sent;
            const room = yard ? spare(freeGround(i), stationRequests[i]!) / yard : Infinity;
            amount = Math.min(wanted, need, remaining[host]! / sent, room);
            if (!amount) continue;
            requested[host]! += amount * sent;
            stationRequests[i]! += amount * yard;
          } else if (offer.key === 'thermal' || offer.key === 'coalPlant') {
            const fuel = offer.key === 'thermal' ? 'gas' : 'coal';
            if (!firstFuel[i]) {
              // Submit a single forward request even if either plant
              // could burn the fuel to meet the same demand.
              firstFuel[i] = fuel;
              fuelRequests[fuel] += need;
            }
            amount = Math.min(wanted, need, fuelAvailable[fuel]);
            if (!amount) continue;
            fossil[fuel] += amount;
          } else {
            const booked = offer.windSite ? reservedWind[i]![offer.windSite.id]! : offer.roofOnly ? reservedRoofs[i]! :
              offer.key === 'solar' ? farms(i) + hosted[2 * i]! : provisional[i]![offer.key];
            amount = Math.min(wanted, need, spare(offer.left, booked));
            if (plots && (offer.key === 'fusion' || (offer.key === 'solar' && !offer.roofOnly))) {
              const area = spare(freeGround(i), stationRequests[i]!);
              const footprint = offer.key === 'fusion' ? plots.fusionKm2PerTwh : plots.farmKm2PerTwh;
              amount = Math.min(amount, area / footprint);
            }
            if (!amount) continue;
            reserve(i, offer, amount, purpose);
            replaced += amount;
            need = spare(need, amount);
            if (!need) break;
            continue;
          }
          bids.push({ buyer: i, offer, amount });
          replaced += amount;
          need = spare(need, amount);
          if (!need) break;
        }
      }
      // Ration each contested plot against all simultaneous claims.
      // Every line must clear at both ends. The most oversubscribed
      // site is exhausted first and unsuccessful bids can move on.
      const areaFill = stationRequests.map((km2, i) => {
        const plots = grids[i]!.plots;
        if (!plots) return 1;
        const total = km2 + requested[2 * i]! * plots.farmKm2PerTwh;
        return total > 0 ? Math.min(1, freeGround(i) / total) : 1;
      });
      const fill = requested.map((x, i) => {
        if (x <= 0) return 0;
        const host = i >> 1;
        const free = i % 2 ? remaining[i]! :
          spare(exportSites(countries[host]!, grids[host]!, farms(host)), hosted[i]!);
        return Math.min(i % 2 ? 1 : areaFill[host]!, free / x);
      });
      const thermal = { gas: 0, coal: 0 };
      for (const k of ['gas', 'coal'] as const) {
        thermal[k] = fossil[k] > 0 ? Math.min(1, fuelAvailable[k] / fossil[k]) : 0;
        fuelAvailable[k] = spare(fuelAvailable[k], fossil[k]);
      }
      left = zero();
      for (const { buyer: i, offer, amount } of bids) {
        const fraction = offer.route ? Math.min(areaFill[i]!, fill[meter(offer.route)]!) : thermal[offer.key === 'thermal' ? 'gas' : 'coal'];
        const q = amount * fraction;
        reserve(i, offer, q, purpose);
        left[i]! += spare(amount, q);
      }
    }
  }
  allocate(growth);
  allocate(retire, savedFuel);
  const cleared = new Map<Lease, number>();
  for (const [site, bids] of applications) cleared.set(site, clearLeases(site, bids));
  for (const r of reservations) commit(r, cleared);
  const desiredGrid = growth.map((x, i) => x + (provided[i]! - forGrowth[i]!));
  // The actual mix can be dearer than the first unit. Reprice the
  // portfolio before buying its associated equipment and connections.
  const prices = provided.map((amount, i): ConnectionPrice => {
    if (amount <= 0) return menus[i]![0]!;
    const q = orders[i]!;
    let key: Generation = 'solar';
    for (const k of ['wind', 'offshore', 'thermal', 'coalPlant', 'fusion', 'geothermal', 'transmitted'] as const) if (q[k] > q[key]) key = k;
    const line = lines[i]!;
    if (q.solar > 0) line.roofShare = orderedRoofs[i]! / q.solar;
    if (turbines[i]!.length) line.turbines = windBill(countries[i]!.windSites!.sites, turbines[i]!);
    if (q.transmitted > 0) {
      line.sent /= q.transmitted;
      line.panelsGw /= q.transmitted;
      line.cableCost /= q.transmitted;
      if (line.rating) line.rating = scaledRating(line.rating, 1 / q.transmitted);
    }
    return { key, purchase: purchase[i]! / amount, yearly: yearly[i]! / amount,
      years: duration[i]! / amount, carry: financing[i]! / amount };
  });
  return { links, fields, turbines, lines, prices, capital, purchase, forGrowth, desiredGrid, fuelRequests };
}
