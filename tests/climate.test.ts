import { describe, expect, it } from 'vitest';
import { makeParams, simulate, checkInvariants } from '../src/model';
import { climateEffects, heatAccounts, localTemperature, ocean, oceanStep, earthKm2 } from '../src/model/climate';
import { countryIndicators, worldIndicators } from '../src/model/indicators';
import { summarize } from '../src/app/scenario';
import { amounts } from '../src/app/trend';
import { metricValue } from '../src/app/scale';
import { toyWorld } from './fixture';

const inputs = toyWorld();
const p = makeParams('base', {}, { endYear: 2032 });
const base = simulate(inputs, p);
const opening = () => inputs.map((c) => ({ energy: structuredClone(base.countries[c.iso3]![0]!.energy) }));
const mild = inputs.map((c) => climateEffects(c, 0, p));

describe('energy and temperature', () => {
  it('conserves heat in the surface and deep layers under warming, cooling or a reversed gradient', () => {
    for (const flux of [-1, 0, 0.1, 4, 50]) {
      for (const [a, b] of [[0, 0], [1.3, 0], [-4, 5], [12, 9.5]] as const) {
        const y = oceanStep(a, b, flux);
        const delta = ocean.upper * (y.nextSurface - a) + ocean.deep * (y.nextDeep - b);
        expect(delta + y.radiated).toBeCloseTo(flux, 10);
      }
    }
    const stationary = oceanStep(2, 2, 2 * ocean.feedback);
    expect(stationary.nextDeep).toBeCloseTo(2, 14);
    expect(stationary.nextSurface).toBeCloseTo(2, 14);
    const pulse = oceanStep(0, 0, 1);
    expect(pulse.nextSurface).toBeGreaterThan(pulse.nextDeep);
    expect(pulse.nextDeep).toBeGreaterThan(0);
    const later = oceanStep(pulse.nextSurface, pulse.nextDeep, 0);
    expect(later.nextDeep).toBeGreaterThan(pulse.nextDeep);
    expect(later.nextSurface).toBeLessThan(pulse.nextSurface);
  });

  it('matches independent subannual integration of both layers', () => {
    const step = oceanStep(0.35, 0.1, 3.5);
    const n = 30_000;
    let surface = step.surface, deep = step.deep;
    for (let i = 0; i < n; i++) {
      const transfer = 0.73 * (surface - deep);
      surface += (3.5 - surface * 1.13 - transfer) / (7.3 * n);
      deep += transfer / (106 * n);
    }
    expect(step.nextSurface).toBeCloseTo(surface, 5);
    expect(step.nextDeep).toBeCloseTo(deep, 7);
  });

  it('counts thermal primary energy once on dispatch and allows negative forcing after a fossil retirement', () => {
    const rows = opening();
    const before = heatAccounts(inputs, rows, mild, undefined, 0, p);
    expect(before.global.forcing).toBeCloseTo(0, 10);
    const e = rows[0]!.energy;
    e.capacity.fusion += 5000;
    e.supply.wind += 100;
    e.supply.solar += 50;
    expect(heatAccounts(inputs, rows, mild, undefined, 0, p).global.forcing).toBeCloseTo(0, 10);
    e.supply.fusion += 40;
    e.supply.geothermal += 12;
    const run = heatAccounts(inputs, rows, mild, undefined, 0, p);
    expect(run.global.direct).toBeCloseTo(200 * 1000 / (8.76 * earthKm2), 14);
    expect(run.global.surface).toBe(0);
    expect(run.global.nextSurface).toBeGreaterThan(0);
    e.supply.fossil -= 100;
    const clean = heatAccounts(inputs, rows, mild, run.global, 0.1, p);
    expect(clean.global.direct).toBeLessThan(0);
    expect(clean.global.surface).toBe(run.global.nextSurface);
    expect(clean.global.carbonWarming).toBe(0.1);
  });

  it('uses irradiation and operating ground area at the source, then relocates metered electricity without changing global heat', () => {
    const sites = structuredClone(inputs), rows = opening();
    sites[0]!.solarSites = { nearKm2: 100, remoteKm2: 0, remoteTwh: 0, lineKm: 0,
      roofsKm2: 20, seasonal: Array(12).fill(1), localProfile: false, ghi: 4.8 };
    rows[0]!.energy.solarLandKm2 = 10;
    const before = heatAccounts(sites, rows, mild, undefined, 0, p);
    rows[1]!.energy.links.push({ from: sites[0]!.iso3, remote: false, sent: 9, delivered: 8, used: 6, daylight: 1, royalty: 113, rent: 0 });
    const run = heatAccounts(sites, rows, mild, undefined, 0, p);
    expect(run.global).toEqual(before.global);
    expect(run.global.albedo).toBeCloseTo(10 * 200 * p.climate.albedo * 0.854 / earthKm2, 16);
    expect(run.country[0]!.netImports).toBe(-6);
    expect(run.country[1]!.netImports).toBe(6);
    expect(run.country[1]!.albedo).toBe(0);
    expect(run.country[1]!.nextLocal).toBeGreaterThan(0);
  });

  it('uses wind, mixing and a lagged temperature anomaly for local economic exposure', () => {
    expect(localTemperature(0, 3, p)).toBe(0);
    expect(localTemperature(1, 5, p)).toBeCloseTo(0.01, 3);
    const high = localTemperature(1000, 3, p);
    expect(high).toBeLessThan(10);
    expect(high).toBeLessThan(localTemperature(1000, 7, p));
    const affected = climateEffects(inputs[0]!, 0, p, high);
    expect(affected.humanProductivity).toBeLessThan(1);
    expect(affected.cropYield).toBeLessThan(1);
    expect(affected.coolingLoad).toBeGreaterThan(1);
    expect(climateEffects(inputs[0]!, 0, p, -1).coolingLoad).toBeLessThan(1);
    for (const c of inputs) for (const [t, r] of base.countries[c.iso3]!.entries()) {
      expect(r.heat.local).toBe(base.countries[c.iso3]![t - 1]?.heat.nextLocal ?? 0);
    }
  });

  it('audits national heat and both ocean layer stocks independently', () => {
    const altered = structuredClone(base);
    altered.world[1]!.heat.nextDeep += 0.03;
    altered.countries.AAA![3]!.heat.direct += 2;
    const errors = checkInvariants(altered).map((e) => e.code);
    expect(errors).toContain('heat-balance');
    expect(errors).toContain('local-heat');
    expect(errors).toContain('heat-flows');
  });

  it('uses the selected map measure in every national and world comparison', () => {
    const summary = summarize(base);
    for (const key of ['automation', 'clean', 'utilization', 'prices', 'warming'] as const) {
      for (const [t, world] of base.world.entries()) {
        const rows = base.inputs.map((c) => base.countries[c.iso3]![t]!);
        expect(amounts(summary, inputs, null, key)[t]).toBe(worldIndicators(rows, world)[key]);
        for (const [i, c] of inputs.entries()) {
          const value = metricValue(key, rows[i]!, c);
          expect(amounts(summary, inputs, c.iso3, key)[t]).toBe(value);
          expect(countryIndicators(rows[i]!)[key]).toBe(value);
        }
      }
    }
  });
});
