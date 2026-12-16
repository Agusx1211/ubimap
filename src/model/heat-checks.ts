import { earthKm2, ocean } from './climate';
import type { SimulationResult } from './types';

/** Reconcile stocks of heat in both ocean layers with annual net energy.
 * Rebuild international delivery at the source using metered MWh. */
export function checkHeat(
  result: SimulationResult,
  error: (code: string, year: number, message: string, iso?: string) => void,
) {
  const close = (x: number, y: number) => Math.abs(x - y) <= 1e-7 * Math.max(1, Math.abs(y));
  const { inputs, params: p } = result;
  for (const [t, year] of result.years.entries()) {
    const world = result.world[t]!, current = world.heat, previous = result.world[t - 1]?.heat;
    const gain = (current.nextDeep - current.deep) * ocean.deep + (current.nextSurface - current.surface) * ocean.upper;
    if (!close(gain + current.radiated, current.forcing) ||
        !close(current.surface, previous?.nextSurface ?? 0) || !close(current.deep, previous?.nextDeep ?? 0) ||
        !close(current.direct + current.albedo, current.forcing) ||
        !close(current.carbonWarming + current.surface, world.warmingSinceStart)) {
      error('heat-balance', year, 'ocean heat uptake, atmospheric losses and applied temperature disagree');
    }
    const delivered = new Map<string, number>();
    for (const { iso3 } of inputs) {
      for (const link of result.countries[iso3]![t]!.energy.links) {
        if (link.from !== iso3) delivered.set(link.from, (delivered.get(link.from) ?? 0) + link.used);
      }
    }
    let natural = 0, thermal = 0, relocated = 0;
    for (const c of inputs) {
      const history = result.countries[c.iso3]!;
      const { energy: e, heat: h } = history[t]!;
      const s = e.supply;
      const used = s.fossil / p.electricEquivalent + s.fusion / p.fusion.efficiency + s.geothermal / p.geothermal.efficiency;
      const added = used - (c.energyTwh - c.cleanEnergyTwh) / p.electricEquivalent;
      const transfer = s.imported - (delivered.get(c.iso3) ?? 0);
      const sun = (c.solarSites?.ghi ?? 0) * e.solarLandKm2 * p.climate.albedo * 0.854 * 365;
      if (!close(h.primaryTwh, used) || !close(h.netImports, transfer) ||
          !close(h.direct * 8.76 * c.landKm2 / 1000, added + transfer) ||
          !close(h.albedo * 8.76 * c.landKm2, sun) || !close(h.local, history[t - 1]?.heat.nextLocal ?? 0) ||
          ![h.ambient, h.local, h.nextLocal].every(Number.isFinite) ||
          ![h.cropYield, h.humanProductivity, h.coolingLoad].every((v) => Number.isFinite(v) && v > 0)) {
        error('local-heat', year, 'heat released, solar absorption, line delivery or prior-year effect disagree', c.iso3);
      }
      natural += h.albedo * c.landKm2;
      thermal += h.direct * c.landKm2;
      relocated += h.netImports;
    }
    if (!close(current.albedo, natural / earthKm2) || !close(current.direct, thermal / earthKm2) ||
        Math.abs(relocated) > 1e-8 * Math.max(1, ...delivered.values())) {
      error('heat-flows', year, 'metered national heat flows do not reconcile to the planetary total');
    }
  }
}
