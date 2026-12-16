import { reserveYears } from '../data/deposits';
import { metals, referenceMix, usdPerTonne } from '../data/metals';
import type { CountryInput } from './types';
import type { Params } from './params';
import { oreGrade } from './materials';

/** Dollar weights refer to constant-price tonnage. Spot price changes
 * can influence output, never the electricity needed to process a tonne. */
export function kwhByMetal(mwhPerTonne: Record<string, number>) {
  return metals.map((name, j) => mwhPerTonne[name]! * 1000 / usdPerTonne[j]!);
}
export function expansionKwh(c: CountryInput, p: Params) {
  const weights = c.expansionMix ?? (c.mining?.latest ? c.mining.mix : referenceMix);
  return kwhByMetal(p.metalMwhPerTonne).reduce((s, v, j) => s + v * weights[j]!, 0);
}

/** The starting energy account already includes current extraction.
 * Allocate reported industrial power between metal and other production
 * in proportion to their estimated loads. This reconciles regional ore
 * quality, gaps in grid surveys and imports of partly refined metal. */
export function openingIndustry(c: CountryInput, available: number, unit: number, stock: number, p: Params) {
  const output = c.base.mineral / unit;
  const mix = c.mining?.latest ? c.mining.mix : (c.expansionMix ?? referenceMix);
  const volumes = mix.map((w) => w * output);
  const facilities = volumes.map((x, j) => Math.max(x, (c.mining?.facilities[j]?.capacity ?? 0) * usdPerTonne[j]!));
  const demand = c.mining ? Object.entries(c.mining.tonnes).reduce((s, [k, t]) => s + p.metalMwhPerTonne[k]! * t / 1e6, 0)
    : output * expansionKwh(c, p) / 1e9;
  const balance = available * (1 - c.base.mineral / c.gdp);
  const mine = balance + demand > 0 ? available * demand / (balance + demand) : 0;
  const primaryKwh = kwhByMetal(p.metalMwhPerTonne);
  const engineering = volumes.reduce((s, v, j) => s + v * primaryKwh[j]! / 1e9, 0);
  // Preserve the measured opening electricity total. Once an operator
  // changes its product mix, kWh depend on which commodity it extracts.
  if (engineering > 0 && mine > 0) {
    for (let j = 0; j < primaryKwh.length; j++) primaryKwh[j] = primaryKwh[j]! * mine / engineering;
  }
  const ordinary = available - mine;
  const scrap = stock / p.ordinaryMetal.life * p.ordinaryMetal.recoveryAtStart;
  const processing = kwhByMetal(p.recyclingMwhPerTonne);
  const scrapDemand = scrap * referenceMix.reduce((s, x, j) => s + x * processing[j]!, 0) / 1e9;
  // Scale scrap processing to the remaining measured industrial load.
  // The regional intensity is also used for later scrap contracts.
  const recycling = ordinary + scrapDemand > 0 ? ordinary * scrapDemand / (ordinary + scrapDemand) : 0;
  return {
    output, facilities, volumes, primaryKwh, productionTwh: ordinary - recycling, miningTwh: mine,
    recycling: processing.map((x) => scrapDemand > 0 ? x * recycling / scrapDemand : x),
  };
}

/** An operating mine can run harder when its own output is valuable.
 * Keep area, plant, ore depletion and electricity distinct for each
 * commodity. No metal borrows another metal's unused nameplate. */
export function existingMines(
  industry: ReturnType<typeof openingIndustry>, past: number | number[], prices: number | number[],
  p: Params, copperReady = 0,
) {
  const capacity: number[] = [], volumes: number[] = [];
  let aggregate = 0, production = 0, twh = 0;
  for (let j = 0; j < metals.length; j++) {
    const installed = industry.facilities[j]!;
    const extra = metals[j] === 'Copper' ? copperReady * usdPerTonne[j]! : 0;
    const base = industry.volumes[j]!;
    const normal = base * (installed > 0 ? 1 + extra / installed : 1);
    const extracted = typeof past === 'number' ? (industry.output > 0 ? past * base / industry.output : 0) : past[j]!;
    const grade = oreGrade(0, extracted, normal || installed, p, reserveYears[j]!);
    const price = (typeof prices === 'number' ? prices : prices[j]!) / grade;
    // The historical association applies to a price multiple, never a
    // maximum annual growth rate. A closed site can restart from its
    // observed peak when the output price rises above reference cost.
    const response = p.processing.activation;
    const request = normal > 0 ? normal * price ** response : installed * (1 - Math.max(1, price) ** -response);
    const throughput = Math.min(installed + extra, request);
    const amount = throughput / grade;
    const nameplate = (installed + extra) / grade;
    volumes.push(amount);
    capacity.push(nameplate);
    production += amount;
    aggregate += nameplate;
    twh += throughput * industry.primaryKwh[j]! / 1e9;
  }
  return { capacity: aggregate, production, twh, volumes, nameplate: capacity };
}

/** Initial in-use stock from the observed share of recycled supply.
 * Future salvage comes only from retiring material. */
export function openingMetalStock(primary: number, p: Params) {
  const x = p.ordinaryMetal;
  return primary * x.recycledShare / (1 - x.recycledShare) * x.life / x.recoveryAtStart;
}

export function scrapAccount(stock: number, waiting: number, equipment: number, p: Params) {
  const retired = stock / p.ordinaryMetal.life;
  const recovered = retired * p.recoveryRate;
  return { retired, recovered, available: waiting + equipment + recovered };
}
