import { windAtlas, windKinds, type WindClass } from '../data/wind';
import { deliveryYears, leadTime, type Quantities } from './construction';
import type { Params } from './params';
import { calendarMean } from './solar';

export interface WindPattern {
  /** Power relative to one firm unit, before shifting within the day. */
  day: number[];
  night: number[];
  overbuild: number;
}

export interface WindSite {
  id: number;
  key: WindClass;
  depth: number;
  /** GW of turbines per TWh of annual firm capacity at the grid. */
  gw: number;
  /** Firm TWh after line losses before scenario-specific exclusions. */
  eligibleTwh?: number;
  /** Annual firm TWh after line losses and site access. */
  room: number;
  /** Connection expenditure per rated watt. */
  cable: number;
  premium: number;
}

export interface WindResources {
  sites: WindSite[];
  patterns: Partial<Record<WindClass, WindPattern>>;
  /** Technical yield before siting restrictions, transmission and firming. */
  technical: number;
}

const pair = () => ({ wind: 0, offshore: 0 });
export type WindMix = ReturnType<typeof pair>;
export type WindStart = [number, number]; // resource tier, TWh/year
export interface WindReport {
  /** At the beginning of the current year, excluding inherited generation. */
  gw: WindMix;
  capacity: WindMix;
  starts: WindStart[];
}

/** For the stronger block, first reserve the energy needed to bring the
 * weaker one up to equal power after storage losses. Size for the weakest
 * month. This calculation says nothing about within-month wind droughts. */
function steady(dayPower: number, nightPower: number, day: number, eta: number) {
  const d = day * (dayPower > nightPower ? eta : 1);
  const n = (1 - day) * (nightPower > dayPower ? eta : 1);
  return (dayPower * d + nightPower * n) / (d + n);
}

export function windPattern(hourly: number[][], best: number, p: Params): WindPattern {
  const night = p.storage.hours / 24;
  const day = 1 - night;
  const edge = 12 * night;
  const span = Array.from({ length: 24 }, (_, h) => Math.max(0, Math.min(h + 1, 24 - edge) - Math.max(h, edge)));
  const block = (hours: number[], morning: boolean) => {
    const share = morning ? day : night;
    return hours.reduce((s, value, h) => s + value * (morning ? span[h]! : 1 - span[h]!), 0) / (24 * share);
  };
  const morning = hourly.map((x) => block(x, true)), evening = hourly.map((x) => block(x, false));
  // Preserve the published annual energy even where the representative
  // profile would push the best-equipped sites above their rated power.
  const ceiling = 1 / best;
  const curve = (raw: number[], scale: number) => raw.map((v) => Math.min(v * scale, ceiling));
  const delivered = (scale: number) => day * calendarMean(curve(morning, scale)) + night * calendarMean(curve(evening, scale));
  let lo = 0, hi = 1 / Math.min(...morning, ...evening);
  for (let k = 0; k < 48; k++) {
    const mid = (lo + hi) / 2;
    if (delivered(mid) < 1) lo = mid;
    else hi = mid;
  }
  const a = curve(morning, hi), b = curve(evening, hi);
  const firm = Math.min(...a.map((v, j) => steady(v, b[j]!, day, p.storage.roundTrip)));
  return { day: a.map((q) => q / firm), night: b.map((q) => q / firm), overbuild: 1 / firm };
}

export function windEndowment(iso: string, p: Params) {
  const atlas = windAtlas(iso);
  const w = p.wind, wire = p.energyImport;
  const patterns: WindResources['patterns'] = {};
  for (const k of windKinds) {
    const hours = k === 'wind' ? atlas.land : atlas.sea;
    if (!hours) continue;
    const relevant = atlas.sites.filter((r) => k === 'wind' ? !r[0] : !!r[0]);
    const best = Math.max(...relevant.map((r) => r[4]! / (r[3]! * 8.76)));
    patterns[k] = windPattern(hours, best, p);
  }
  let technical = 0, nameplate = 0;
  const sites = atlas.sites.map((row, id): WindSite => {
    const [depth, distance, , gw, twh] = row as [number, number, number, number, number];
    const key = depth ? 'offshore' : 'wind';
    const km = depth ? [12.5, 35, 75][distance]! * 1.852 : [25, 75, 200][distance]! * 1.609344;
    const cable = km * (depth ? wire.submarine : wire.overland) / 1e6;
    const efficiency = (1 - wire.lossPer1000Km) ** (km / 1000);
    const net = twh * efficiency / patterns[key]!.overbuild;
    technical += twh;
    nameplate += gw;
    const premium = !depth ? 1 : w.offshorePremium * (depth === 3 ? w.deepPremium : 1);
    return { id, key, depth, gw: gw / net, eligibleTwh: net, room: net * w.access, premium, cable };
  });
  const windSites: WindResources = { sites, patterns, technical };
  return {
    wind50: atlas.wind50, windSites, windPotentialTwh: sites.reduce((s, site) => s + site.room, 0),
    windCapacityFactor: technical / (8.76 * nameplate),
  };
}

/** Per-TWh turbine bill for the projects actually selected. */
export function windBill(sites: WindSite[], starts: WindStart[]) {
  const size = pair(), links = pair(), amount = pair();
  for (const [id, q] of starts) {
    const { key, gw, cable } = sites[id]!;
    size[key] += q * gw;
    links[key] += q * gw * cable * 1e9;
    amount[key] += q;
  }
  for (const k of windKinds) {
    if (!amount[k]) continue;
    size[k] /= amount[k];
    links[k] /= amount[k];
  }
  return { size, links };
}

export function fundedWind(resources: WindResources | undefined, planned: WindStart[], paid: Quantities): WindStart[] {
  if (!resources) return [];
  const selected = pair();
  for (const [id, q] of planned) selected[resources.sites[id]!.key] += q;
  const orders: WindStart[] = [];
  for (const [id, q] of planned) {
    const k = resources.sites[id]!.key;
    if (paid[k] > 0) orders.push([id, q * (paid[k] / selected[k])]);
  }
  return orders;
}

/** Paid orders occupy a site immediately. Finished projects produce
 * electricity the following January. Retirements release their own sites. */
export class WindFleet {
  private installed: Float64Array;
  private due: WindStart[][] = [];

  constructor(private sites: WindSite[]) {
    this.installed = new Float64Array(sites.length);
  }

  opening() {
    const gw = pair(), capacity = pair();
    for (const site of this.sites) {
      const q = this.installed[site.id]!;
      gw[site.key] += site.gw * q;
      capacity[site.key] += q;
    }
    return { gw, capacity };
  }

  offers(wear: number) {
    const occupied = this.installed.map((q) => (1 - wear) * q);
    for (const batch of this.due) {
      if (batch) for (const [id, amount] of batch) occupied[id]! += amount;
    }
    return this.sites.flatMap((site) => {
      const free = site.room - occupied[site.id]!;
      return free > 1e-12 * Math.max(1, site.room) ? [{ site, free }] : [];
    });
  }

  advance(starts: WindStart[], factor: number, p: Params) {
    for (const [id, quantity] of starts) {
      const delay = Math.max(leadTime(this.sites[id]!.key, factor, p), leadTime('storage', factor, p));
      for (const [year, value] of deliveryYears(quantity, delay)) {
        (this.due[year - 1] ??= []).push([id, value]);
      }
    }
    for (let k = 0; k < this.installed.length; k++) this.installed[k]! *= 1 - p.energyWear;
    for (const [id, quantity] of this.due.shift() ?? []) this.installed[id]! += quantity;
  }
}

/** Deliver steady contracted output first. When batteries are scarce,
 * wind can still serve demand directly in either part of the day. */
export function windSurplus(
  resource: WindResources | undefined, capacity: WindMix, coverage: number, p: Params,
) {
  const day = new Array<number>(12).fill(0), night = new Array<number>(12).fill(0);
  const n = p.storage.hours / 24, d = 1 - n, eta = p.storage.roundTrip;
  for (const k of windKinds) {
    const pattern = resource?.patterns[k], q = capacity[k];
    if (!pattern || !q) continue;
    for (let t = 0; t < 12; t++) {
      const a = pattern.day[t]! - coverage;
      const b = pattern.night[t]! - coverage;
      day[t]! += q * Math.max(0, a + Math.min(0, b) * n / (d * eta));
      night[t]! += q * Math.max(0, b + Math.min(0, a) * d / (n * eta));
    }
  }
  return { day, night };
}
