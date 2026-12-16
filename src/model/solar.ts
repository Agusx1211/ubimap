import { solarAtlas } from '../data/solar';
import { storageOverbuild } from './energy';
import type { Params } from './params';
import { lerp } from './tech';

export interface SolarSites {
  /** Eligible area before the optional national siting restriction. */
  nearKm2: number;
  remoteKm2: number;
  /** Supply measured at the remote generator, before transmission. */
  remoteTwh: number;
  lineKm: number;
  roofsKm2: number;
  /** Average daily production by calendar month, per unit of firm daily supply. */
  seasonal: number[];
  /** Annual mean daily global horizontal irradiation, kWh/m². */
  ghi?: number;
  localProfile: boolean;
}

const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
export const calendarMean = (values: number[]) =>
  values.reduce((sum, v, month) => sum + v * days[month]!, 0) / 365;

/** The farm must support its quoted annual block even in the weakest
 * climatological month. Batteries handle the daily cycle only. Remote
 * projects pay for connections and losses separately from these panels. */
export function solarEndowment(iso: string, land: number, latitude: number, daily: number, p: Params) {
  const atlas = solarAtlas(iso), s = p.solar;
  const weakest = Math.min(...atlas.monthly);
  const seasonal = atlas.monthly.map((x) => x / weakest);
  const solarOverbuild = calendarMean(seasonal) * storageOverbuild(p);
  const solarCapacityFactor = daily / 24;
  const solarDensity = lerp(s.densityLow, s.densityHigh, (Math.abs(latitude) - 25) / 35);
  const firmTwhPerGw = solarCapacityFactor * 8.76 / solarOverbuild;
  // Geometry boundaries sometimes include more land than the national
  // accounts. Scale down all site classes together, never fill unmapped land.
  const scale = Math.min(1, land / atlas.mappedKm2);
  const nearKm2 = atlas.nearKm2 * scale, remoteKm2 = atlas.remoteKm2 * scale;
  const roofsKm2 = atlas.roofsKm2 * scale * s.rooftopUsable;
  const annualPerKm2 = solarDensity / 1000 * firmTwhPerGw * s.access;
  const remoteTwh = remoteKm2 * annualPerKm2;
  const rooftopSolarTwh = roofsKm2 * s.rooftopDensity / 1000 * firmTwhPerGw;
  const solarSites: SolarSites = {
    nearKm2, remoteKm2, remoteTwh, lineKm: atlas.lineKm, roofsKm2, seasonal, ghi: atlas.ghi, localProfile: atlas.localProfile,
  };
  return {
    solarSites, solarPotentialTwh: rooftopSolarTwh + nearKm2 * annualPerKm2 + remoteTwh,
    rooftopSolarTwh, solarCapacityFactor, solarOverbuild, solarDensity,
  };
}
