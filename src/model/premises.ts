import { footprintFit } from '../data/buildings';
import type { Params } from './params';
import { solarLandPerTwh } from './tech';
import type { CountryInput } from './types';

/** Commercial buildings use additional ground or pay for height. Annual
 * floor demand responds to the real stock of conventional productive
 * assets. Each fully funded replacement year also advances the observed
 * trend. Unfunded maintenance creates no claim on a new plot. */
export function renewalYears(completed: number, stock: number, depreciation: number) {
  return completed > 0 ? Math.min(1, completed / (stock * depreciation)) : 0;
}

/** Relative construction cost per unit of useful space. Continuous at
 * the change in the measured height elasticity. */
export function verticalCost(height: number, multiple: number, p: Params) {
  const { floorMetres, lowFloors, lowElasticity, highElasticity } = p.buildings;
  const low = Math.min(multiple, Math.max(1, floorMetres * lowFloors / height));
  return low ** lowElasticity * (multiple / low) ** highElasticity;
}

export interface District {
  /** Commercial building footprint, existing and additional. */
  areaKm2: number;
  extraKm2: number;
  /** Height and cost relative to the opening construction mix. */
  height: number;
  unitCost: number;
  /** Gross capital and site-constrained capital services use the same units. */
  productive: number;
  /** Advance the trend only when replacement investment is delivered. */
  renewedYears: number;
  /** Receiving terminals and nearby ground panels in operation. */
  terminalsKm2: number;
  solarKm2: number;
  fusionKm2: number;
}

/** Rights to existing plants take precedence. Additional industrial
 * space uses the same screened, near-settlement land as local panels
 * and power stations. Contractors can add floors on occupied plots. */
export function district(
  c: CountryInput, stock: number, renewedYears: number, solarKm2: number, terminalsKm2: number, p: Params, fusionTwh = 0,
): District {
  const base = c.premises;
  const area = base?.areaKm2 ?? 0;
  const normalHeight = base ? base.volumeM3 / (area * 1e6) : 0;
  const demand = area * Math.exp(footprintFit.trend * renewedYears) * (stock / c.capitalStock) ** footprintFit.elasticity;
  const fusionKm2 = fusionArea(fusionTwh, p);
  const spare = Math.max(0, (c.solarSites?.nearKm2 ?? 0) - solarKm2 - terminalsKm2 - fusionKm2);
  const extraKm2 = Math.min(spare, Math.max(0, demand - area));
  const areaKm2 = area + extraKm2;
  const multiple = areaKm2 > 0 ? Math.max(1, demand / areaKm2) : 1;
  const unitCost = base ? verticalCost(normalHeight, multiple, p) : 1;
  // A taller structure changes the amount of space bought by the building
  // component of investment. Machinery and vehicles keep their own costs.
  const share = c.fixedAssets?.structureShare ?? 1;
  const productive = stock * (1 - share * (1 - 1 / unitCost));
  return { areaKm2, extraKm2, height: normalHeight * multiple, unitCost, productive, renewedYears, solarKm2, terminalsKm2, fusionKm2 };
}

export interface Plots {
  /** Unclaimed near-settlement land after outstanding obligations. */
  freeKm2: number;
  /** Legally and physically eligible farm capacity including booked land. */
  farmTwh: number;
  farmKm2PerTwh: number;
  /** Receiving side only. Sending equipment fits within the host farm. */
  terminalKm2PerTwh: number;
  fusionKm2PerTwh: number;
}

/** Measure a site against the nameplate rating of the plant, regardless
 * of how many MWh actually get dispatched in a particular year. */
export function fusionArea(twh: number, p: Params) {
  return twh / (8.76 * p.fusion.capacityFactor) * p.fusion.km2PerGw;
}

export function terminalArea(sent: number, p: Params) {
  return sent / (8.76 * p.energyImport.utilization) * p.energyImport.terminalKm2PerGw;
}

export function farmArea(c: CountryInput, twh: number) {
  return twh * solarLandPerTwh(c.solarCapacityFactor, c.solarOverbuild, c.solarDensity);
}

export function openPlots(c: CountryInput, x: District, p: Params): Plots | undefined {
  if (!c.solarSites || !c.premises) return undefined;
  const available = Math.max(0, c.solarSites.nearKm2 - x.extraKm2 - x.terminalsKm2 - x.fusionKm2);
  const legal = c.solarPotentialTwh - c.solarSites.remoteTwh - c.rooftopSolarTwh;
  const farmKm2PerTwh = farmArea(c, 1);
  return {
    freeKm2: Math.max(0, available - x.solarKm2),
    farmTwh: Math.min(legal, available / farmKm2PerTwh),
    farmKm2PerTwh, fusionKm2PerTwh: fusionArea(1, p), terminalKm2PerTwh: terminalArea(1, p),
  };
}
