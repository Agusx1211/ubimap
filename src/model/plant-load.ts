import type { Params } from './params';
import { combineTasks, lerp } from './tech';
import { capability } from './technology';

export interface IndustryLoad {
  /** TWh per unit of the initial production scale for old and new plant. */
  inherited: number;
  standard: number;
  /** Fraction of opening plant still in service. */
  surviving: number;
  efficiency: number;
}

/** Prepare the same physical production curve for the order book and
 * for dispatch. A robot draws motor power as well as enabling extra
 * production. Use the integral load change when buying a whole batch. */
export function physicalLoad(
  energy: IndustryLoad, productiveScale: number, makers: number, initial: number, tasks: number, work: number, p: Params,
) {
  function at(stock: number) {
    const mix = combineTasks(work * stock, makers, tasks);
    // Inherited plant retains the domestic industry mix. Additional
    // throughput uses the same energy per unit of physical output across
    // sites. A financial centre's GDP/kWh does not describe a new factory.
    const scale = productiveScale * (mix.effective / initial) ** (1 - p.capitalShare);
    const old = Math.min(energy.surviving, scale);
    const production = energy.efficiency * (old * energy.inherited + (scale - old) * energy.standard);
    const marginalLoad = energy.efficiency * (scale >= energy.surviving ? energy.standard : energy.inherited);
    const motors = stock * p.robotKwhPerYear / 1e9;
    const marginal = scale * marginalLoad * (1 - p.capitalShare) * mix.marginal * work / mix.effective + p.robotKwhPerYear / 1e9;
    return { production, scale, motors, total: production + motors, marginal };
  }
  return at;
}

/** At a fixed connection, use the plants producing the most output
 * per MWh first. Inverting the weighted average intensity would let a
 * proposed energy-intensive expansion cut the output of a running site.
 * This handles both efficient incumbents and more efficient new plant. */
export function productionServed(energy: IndustryLoad, scale: number, twh: number) {
  if (scale === 0) return 1;
  const old = Math.min(energy.surviving, scale);
  const low = Math.min(energy.inherited, energy.standard);
  const high = Math.max(energy.inherited, energy.standard);
  const first = energy.inherited <= energy.standard ? old : scale - old;
  const budget = twh / energy.efficiency;
  const remaining = budget - first * low;
  const produced = remaining < 0 ? budget / low : high > 0 ? first + remaining / high : scale;
  return Math.min(1, produced / scale);
}

export function robotPerformance(year: number, p: Params) {
  const frontier = capability('physical', year, 1, p);
  const fraction = frontier / (p.toggles.earlyRobots ? 0.99 : p.automatableMax);
  return lerp(p.robotWorkStart, p.robotWorkMature, fraction);
}

/** Largest fraction of a portfolio that can be supplied from a given
 * connection. Diminishing marginal returns make a straight pro rata
 * reduction unsafe close to a change in the task regime. */
export function supportedShare(load: (fraction: number) => number, available: number) {
  if (load(1) <= available) return 1;
  if (available <= 0) return 0;
  let low = 0, high = 1;
  for (let k = 0; k < 35; k++) {
    const step = (low + high) / 2;
    if (load(step) > available) high = step;
    else low = step;
  }
  return low;
}


export type ElectricityUse = 'compute' | 'robots' | 'food' | 'mines' | 'lithium';
export interface PowerBid { kind: ElectricityUse; twh: number; value: number }

/** Existing industrial customers give up supply if a new project pays
 * enough to compensate them. Less valuable loads sell first. For price
 * v above the ordinary tariff t, supply approaches the flexible load as
 * (v-t)/(v-t+opportunity). Clear from the highest-value use down. */
export function leaseConnections(available: number, tariff: number, opportunity: number, bids: PowerBid[]) {
  const allocated = { compute: 0, robots: 0, food: 0, mines: 0, lithium: 0 };
  let used = 0;
  const willing = bids.filter((x) => x.value > tariff && x.twh > 0).sort((a, b) => b.value - a.value);
  for (const bid of willing) {
    const premium = bid.value - tariff;
    const power = available * premium / (premium + opportunity);
    const exchanged = Math.min(bid.twh, Math.max(0, power - used));
    allocated[bid.kind] += exchanged;
    used += exchanged;
  }
  return allocated;
}

