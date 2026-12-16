import type { Params } from './params';
import type { CountryInput, EnergyAccount } from './types';

/** Heat capacities use W yr/m²/K. Feedback and exchange use W/m²/K.
 * Geoffroy et al. (2013) CMIP5 mean, applied only to *additional*
 * non-carbon heat. CO₂ has its own cumulative emissions response. */
export const ocean = { upper: 7.3, deep: 106, feedback: 1.13, exchange: 0.73 };
export const earthKm2 = 510e6;
const watts = 1000 / 8.76; // W/m² per TWh/yr per km²
const transmission = 0.854;

/** Exact one-year solution for uniform heat input throughout the year.
 * Both layers approach F/λ. Each deviation is a sum of the same two
 * decaying modes. Integrate the upper layer to measure heat radiated. */
const { upper: c, deep: d, feedback: loss, exchange: k } = ocean;
const trace = (loss + k) / c + k / d;
const fast = (trace + Math.sqrt(trace ** 2 - 4 * loss * k / (c * d))) / 2;
const slow = loss * k / (c * d * fast);
const f = Math.expm1(-fast), s = Math.expm1(-slow);

export function oceanStep(surface: number, deep: number, forcing: number) {
  const sink = k * (surface - deep);
  const x = surface - forcing / loss;
  const y = deep - forcing / loss;
  const a = ((loss * surface + sink - forcing) / c - slow * x) / (fast - slow);
  const b = (-sink / d - slow * y) / (fast - slow);
  const nextSurface = surface + f * a + s * (x - a);
  const nextDeep = deep + f * b + s * (y - b);
  const meanSurface = surface - (1 + f / fast) * a - (1 + s / slow) * (x - a);
  return { surface, deep, nextSurface, nextDeep, radiated: loss * meanSurface };
}

/** A local sensitivity experiment. Background ventilation combines with
 * buoyant mixing (Deardorff velocity scale). Rising heat flux increases
 * the ventilation rate. A reduction in heating generates no new updraft.
 * Annual, area-averaged wind and a representative mixed layer are proxies. */
export function localTemperature(flux: number, wind: number, p: Params) {
  const { localResponse, mixingDepth } = p.climate;
  const buoyancy = Math.cbrt(9.81 * mixingDepth * Math.max(0, flux) / (300 * 1.2 * 1005));
  return localResponse * flux * wind / Math.hypot(wind, buoyancy);
}

export function climateEffects(nation: CountryInput, warming: number, p: Params, local = 0) {
  const exposure = 0.5 + 0.5 * Math.cos(nation.lat * Math.PI / 180);
  const ambient = exposure * warming + local;
  return {
    ambient, local,
    cropYield: Math.exp(-p.climate.cropLoss * ambient),
    coolingLoad: Math.exp(Math.log1p(p.climate.cooling) * ambient),
    humanProductivity: Math.exp(-p.climate.heatLoss * ambient),
  };
}
type Effects = ReturnType<typeof climateEffects>;

export type HeatYear = ReturnType<typeof oceanStep> & {
  /** Global incremental flows in W/m² relative to the opening year. */
  forcing: number;
  direct: number;
  albedo: number;
  carbonWarming: number;
};

export interface CountryHeat extends Effects {
  /** Primary thermal input. Working electricity dissipates after use. */
  primaryTwh: number;
  /** Metered international flows relocate heat at the point of use. */
  netImports: number;
  /** Changes in W/m² of national land. Direct includes net imports. */
  direct: number;
  albedo: number;
  nextLocal: number;
}

/** Bills are settled before the climate update. The realized year's
 * energy can influence next year's load, yields and productivity.
 * Domestic transmission and two-way international payments add no heat.
 * No general second charge for sunlight or kinetic energy is appropriate.
 * A panel can change the fraction of light reflected back to space. */
export function heatAccounts(
  inputs: CountryInput[], rows: { energy: EnergyAccount }[], effects: Effects[],
  previous: HeatYear | undefined, carbonWarming: number, p: Params,
): { global: HeatYear; country: CountryHeat[] } {
  const index = new Map(inputs.map((nation, i) => [nation.iso3, i]));
  const imports = inputs.map(() => 0);
  for (const [i, { energy }] of rows.entries()) {
    for (const link of energy.links) {
      const host = index.get(link.from);
      if (host === undefined) throw new RangeError('Unknown source of electricity');
      if (host === i) continue;
      imports[i]! += link.used;
      imports[host]! -= link.used;
    }
  }

  let direct = 0, albedo = 0;
  const sources = inputs.map((nation, i) => {
    const { supply, solarLandKm2 } = rows[i]!.energy;
    const primaryTwh = supply.fossil / p.electricEquivalent + supply.fusion / p.fusion.efficiency +
      supply.geothermal / p.geothermal.efficiency;
    const base = (nation.energyTwh - nation.cleanEnergyTwh) / p.electricEquivalent;
    const added = (primaryTwh - base) * watts;
    const incident = (nation.solarSites?.ghi ?? 0) * (1000 / 24);
    const absorbed = solarLandKm2 * p.climate.albedo * incident * transmission;
    direct += added / earthKm2;
    albedo += absorbed / earthKm2;
    return { primaryTwh, netImports: imports[i]!, direct: (added + imports[i]! * watts) / nation.landKm2,
      albedo: absorbed / nation.landKm2 };
  });
  const forcing = direct + albedo;
  const global = { direct, albedo, forcing, carbonWarming,
    ...oceanStep(previous?.nextSurface ?? 0, previous?.nextDeep ?? 0, forcing) };
  const country = sources.map((source, i) => ({
    ...effects[i]!, ...source,
    nextLocal: localTemperature(source.direct + source.albedo - forcing, inputs[i]!.wind50 ?? 5, p),
  }));
  return { global, country };
}
