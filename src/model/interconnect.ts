import { lineWiring, type Rating, type Wiring } from './line-metals';
import type { WindMix } from './wind';
import { corridor } from '../data/corridors';
import { leadTime, deliveryYears, type Quantities } from './construction';
import type { Params } from './params';
import { solarGwPerTwh } from './tech';
import { distanceKm } from './trade';
import type { CountryInput } from './types';

/** Inputs to provide one TWh/year at the receiving grid. */
export interface LineBill {
  sent: number;
  panelsGw: number;
  cableCost: number;
  rating?: Rating;
  /** Share of the buyer's local solar order won by rooftop installers. */
  roofShare?: number;
  /** Turbine nameplate and feed-in cable per firm TWh, by site type. */
  turbines?: { size: WindMix; links: WindMix };
}

export interface Route extends LineBill {
  host: number;
  wiring?: Wiring;
  /** A long line to a remote site can also serve its own country. */
  remote: boolean;
  domestic: boolean;
  landKm: number;
  seaKm: number;
  efficiency: number;
}

export interface Contract {
  route: Route;
  delivered: number;
}

interface OperatingContract extends Contract {
  /** Landlord's share of the buyer's production income in TWh equivalents. */
  rights: number;
}

export interface LineOrder extends Contract {
  /** Annual site payment at signing prices. */
  rent?: number;
  years: number;
}

export interface Connection {
  from: string;
  remote: boolean;
  /** Nameplate TWh/year on either end. Storage is at the generator. */
  sent: number;
  delivered: number;
  /** Actual TWh used by this customer and annual royalty remitted. */
  used: number;
  /** Of which delivered directly in daylight above the firm block. */
  daylight: number;
  royalty: number;
  rent: number;
}

export function linkEfficiency(distanceKm: number, p: Params) {
  const x = p.energyImport;
  return (1 - x.lossPerTerminal) ** 2 * (1 - x.lossPer1000Km) ** (distanceKm / 1000);
}

/** Near and remote contracts even in the same country need separate
 * meters because the distance, losses, cost and available land differ. */
export const meter = (route: Pick<Route, 'host' | 'remote'>) => 2 * route.host + Number(route.remote);
export function transmission(inputs: CountryInput[], p: Params): Route[][] {
  const x = p.energyImport;
  return inputs.map((buyer, i) => inputs.flatMap((source, host) => {
    if (source.solarPotentialTwh <= source.rooftopSolarTwh) return [];
    const domestic = i === host;
    const remoteTwh = source.solarSites?.remoteTwh ?? 0;
    const line = domestic ? { landKm: 0, seaKm: 0 } :
      corridor(source.iso3, buyer.iso3) ?? { landKm: distanceKm(buyer, source), seaKm: 0 };
    const quote = (remote: boolean): Route => {
      const landKm = line.landKm + (remote ? source.solarSites!.lineKm : 0);
      const seaKm = line.seaKm;
      const efficiency = linkEfficiency(landKm + seaKm, p);
      const sent = 1 / efficiency;
      const cableMw = 1000 * sent / (8.76 * x.utilization);
      const cableCost = cableMw * (2000 * x.terminalPerKw + landKm * x.overland + seaKm * x.submarine);
      const panelsGw = sent * solarGwPerTwh(source.solarCapacityFactor, source.solarOverbuild);
      const rating = { mw: cableMw, overlandMwKm: cableMw * landKm, subseaMwKm: cableMw * seaKm };
      return { host, remote, domestic, landKm, seaKm, efficiency, sent, cableCost, panelsGw, rating, wiring: lineWiring(rating) };
    };
    const offers: Route[] = [];
    if (!domestic && source.solarPotentialTwh > source.rooftopSolarTwh + remoteTwh) offers.push(quote(false));
    if (remoteTwh > 0) offers.push(quote(true));
    return offers;
  }));
}

export function lineLeadTime(buyer: number, host: number, p: Params) {
  return Math.max(leadTime('transmitted', Math.max(host, buyer), p),
    leadTime('solar', host, p), leadTime('storage', host, p), leadTime('storage', buyer, p));
}

/** All items on a buyer's bid scale together when the invoice settles. */
export function lineOrders(
  offers: Contract[][], paid: Quantities[], factors: number[], p: Params,
): LineOrder[][] {
  return offers.map((contracts, i) => {
    const total = contracts.reduce((s, x) => s + x.delivered, 0);
    if (!paid[i]!.transmitted) return [];
    if (!total) throw new Error('Transmitted power has no supplier');
    return contracts.map(({ route, delivered }) => {
      const host = factors[route.host]!, buyer = factors[i]!;
      const years = lineLeadTime(buyer, host, p);
      return { route, delivered: paid[i]!.transmitted * delivered / total, years };
    });
  });
}

/** Each buyer–host pair has a single operating balance and separate
 * dated cohorts under construction. No right to land, power or royalties
 * is transferred when another buyer cancels its own purchase. */
export class Interconnectors {
  private due: { buyer: number; contract: OperatingContract }[][] = [];
  private operating: Map<number, OperatingContract>[];

  constructor(private inputs: CountryInput[]) {
    this.operating = inputs.map(() => new Map());
  }

  opening() {
    const zero = () => this.inputs.map(() => 0);
    const imported = zero(), domestic = zero(), transmitted = zero(), loss = zero();
    const hosted = zero(), remoteSource = zero(), foreign = zero();
    const plannedExports = zero(), plannedRemote = zero(), plannedLoss = zero();
    this.operating.forEach((suppliers, buyer) => {
      for (const { route, delivered } of suppliers.values()) {
        transmitted[buyer]! += delivered;
        if (route.domestic) domestic[buyer]! += delivered;
        else {
          imported[buyer]! += delivered;
          foreign[route.host]! += delivered * route.sent;
        }
        (route.remote ? remoteSource : hosted)[route.host]! += delivered * route.sent;
        loss[buyer]! += delivered * (route.sent - 1);
      }
    });
    for (const batch of this.due) if (batch) {
      for (const { buyer, contract: { route, delivered } } of batch) {
        (route.remote ? plannedRemote : plannedExports)[route.host]! += delivered * route.sent;
        plannedLoss[buyer]! += delivered * (route.sent - 1);
      }
    }
    return { circuits: this.operating.map((s) => Array.from(s.values())), imported, domestic, transmitted, hosted, remoteSource, foreign, loss, plannedExports, plannedRemote, plannedLoss };
  }

  settle(utilization: number[], p: Params, surplus?: Map<number, number>[], valuePerTwh?: number[]) {
    const royalties = this.inputs.map(() => 0);
    const rents = this.inputs.map(() => ({ hosted: 0, imported: 0, remote: 0 }));
    const links: Connection[][] = this.operating.map((suppliers, i) => {
      const list: Connection[] = [];
      for (const { route, delivered, rights } of suppliers.values()) {
        const rent = rights * (valuePerTwh?.[i] ?? 1);
        const daylight = surplus?.[i]?.get(meter(route)) ?? 0;
        const used = delivered * utilization[i]! + daylight;
        const royalty = route.domestic ? 0 : used * 1e6 * p.energyImport.royaltyPerMwh + rent;
        if (route.domestic) rents[i]!.remote += rent;
        else {
          rents[route.host]!.hosted += rent;
          rents[i]!.imported += rent;
        }
        royalties[route.host]! += royalty;
        royalties[i]! -= royalty;
        list.push({ remote: route.remote, from: this.inputs[route.host]!.iso3, sent: delivered * route.sent, delivered, used, daylight, royalty, rent });
      }
      return list;
    });
    return { links, royalties, rents };
  }

  advance(orders: LineOrder[][], surviving: number, valuePerTwh?: number[]) {
    let panelsGw = 0;
    const domestic = this.inputs.map(() => 0), imported = this.inputs.map(() => 0);
    for (const [buyer, starts] of orders.entries()) for (const { route, delivered, years, rent = 0 } of starts) {
      const rights = rent / (valuePerTwh?.[buyer] ?? 1);
      for (const [age, value] of deliveryYears(delivered, years)) {
        (this.due[age - 1] ??= []).push({ buyer, contract: { route, delivered: value, rights: delivered > 0 ? rights * (value / delivered) : 0 } });
      }
    }
    for (const assets of this.operating) for (const c of assets.values()) {
      c.delivered *= surviving;
      c.rights *= surviving;
    }
    for (const { buyer, contract } of this.due.shift() ?? []) {
      panelsGw += contract.delivered * contract.route.panelsGw;
      const ledger = this.operating[buyer]!;
      (contract.route.domestic ? domestic : imported)[buyer]! += contract.delivered;
      const current = ledger.get(meter(contract.route));
      if (current) {
        current.delivered += contract.delivered;
        current.rights += contract.rights;
      } else ledger.set(meter(contract.route), contract);
    }
    return { panelsGw, domestic, imported };
  }
}
