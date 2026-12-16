import { describe, expect, it } from 'vitest';
import history from '../data/history/buildings.json';
import capital from '../data/history/capital.json';
import projection from '../data/benchmarks/buildings.json';
import { footprintAudit, type BuildingHistory } from '../src/analysis/buildings';
import { checkBuildings, premises } from '../src/data/buildings';
import { checkFixedAssets, fixedAssets } from '../src/data/fixed-assets';
import { makeParams, simulate } from '../src/model';
import { emptyProjects } from '../src/model/construction';
import { siteGrid, type GridState, type Source } from '../src/model/grid';
import { district, openPlots, renewalYears, terminalArea, verticalCost } from '../src/model/premises';
import { country, errors, toyWorld } from './fixture';

describe('capital and nonresidential buildings', () => {
  it('covers the sample and reconciles the national accounts ratios to the asset survey', () => {
    checkBuildings();
    checkFixedAssets();
    expect(Object.keys(history)).toHaveLength(102);
    expect(Object.keys(capital)).toHaveLength(97);
    expect(premises('SGP')).toEqual({ areaKm2: 19.501404, volumeM3: 316160196 });
    expect(fixedAssets('USA', 0).stockToGdp).toBeCloseTo(3.415, 3);
    expect(fixedAssets('VEN', 0).active).toBeLessThan(0.4);
    const proxy = fixedAssets('PNG', 0.21);
    expect(proxy.observed).toBe(false);
    expect(proxy.formation).toBe(0.21);
    expect(proxy.stockToGdp).toBeGreaterThan(0);
  });

  it('reproduces the saved forecast and keeps 2010–20 outcomes out of the frozen fit', () => {
    const { baseline, model } = footprintAudit(history, capital);
    expect(model).toEqual(projection);
    expect(baseline.observations).toBe(283);
    expect(baseline.fitted.count).toBe(97);
    expect(baseline.fitted.mean).toBeLessThan(baseline.constant.mean);
    const next: BuildingHistory = structuredClone(history);
    next.USA!.S2020 *= 4;
    const { baseline: revised } = footprintAudit(next, capital);
    expect(revised.frozen).toEqual(baseline.frozen);
    expect(revised.refit).not.toEqual(baseline.refit);
  });

  it('depreciates the domestic stock and corporate assets consistently', () => {
    const p = makeParams();
    p.endYear = 2034;
    const world = toyWorld();
    world[0]!.fixedAssets = fixedAssets('IRL', 0);
    const r = simulate(world, p);
    expect(errors(r)).toEqual([]);
    const [opening, following] = r.countries.AAA!;
    const wear = world[0]!.fixedAssets.wear;
    expect(wear).not.toBe(p.depreciation.structures);
    expect(following!.capitalStock / opening!.capitalStock).toBeCloseTo(
      1 - wear + opening!.projects.completed.structures / opening!.capitalStock, 9);
  });

  it('uses the observed height curve and protects capacity on previously booked sites', () => {
    const p = makeParams();
    const h = p.buildings.lowFloors * p.buildings.floorMetres;
    expect(verticalCost(h / 2, 2, p)).toBeCloseTo(2 ** 0.1);
    expect(verticalCost(h / 2, 4, p)).toBeCloseTo(2 ** 0.1 * 2 ** 0.26);
    expect(renewalYears(0, 100, 0.05)).toBe(0);
    expect(renewalYears(2.5, 100, 0.05)).toBe(0.5);
    expect(renewalYears(15, 100, 0.05)).toBe(1);
    const c = country('AAA', {
      premises: { areaKm2: 2, volumeM3: 20e6 },
      solarSites: { nearKm2: 8, remoteKm2: 0, remoteTwh: 0, lineKm: 0, roofsKm2: 1, seasonal: Array(12).fill(1), localProfile: false },
    });
    const target = 10 * c.capitalStock;
    const easy = district(c, target, 5, 0, 0, p);
    const dense = district(c, target, 5, 5, 3, p);
    expect(easy.productive).toBe(target);
    expect(easy.extraKm2).toBeGreaterThan(0);
    expect(dense.extraKm2).toBe(0);
    expect(openPlots(c, dense, p)!.freeKm2).toBe(0);
    expect(dense.height).toBeGreaterThan(easy.height);
    expect(dense.productive).toBeLessThan(target);
    expect(dense.productive).toBeGreaterThan(c.capitalStock);
  });
});

describe('receiving substations', () => {
  const local: GridState = { solar: 0, wind: 0, thermal: 0, coalPlant: 0, fusion: 0, geothermal: 0,
    transmitted: 0, hosted: 0, remoteSource: 0, storage: 0, roofs: 0,
    plots: { freeKm2: 10, farmTwh: 10, farmKm2PerTwh: 1, terminalKm2PerTwh: 1, fusionKm2PerTwh: 2 } };
  const offer = (host: number, sent: number): Source => ({
    key: 'transmitted', left: 10, purchase: 1, capital: 1, yearly: 1,
    route: { host, remote: false, domestic: false, landKm: 0, seaKm: 10, cableCost: 1, panelsGw: 1, sent, efficiency: 1 / sent },
  });
  const countries = [country('AAA', { rooftopSolarTwh: 0 }), country('BBB', { rooftopSolarTwh: 0 })];

  it('takes six hectares for the receiving side of a 2 GW link', () => {
    const p = makeParams();
    expect(terminalArea(2 * 8.76 * p.energyImport.utilization, p)).toBeCloseTo(0.06, 10);
  });

  it('shares each site across simultaneous export farms and import terminals with losses', () => {
    const runs = [1, 1.25, 2];
    for (const sent of runs) {
      const contracts = siteGrid(countries, [[offer(1, sent)], [offer(0, sent)]], [local, local],
        countries.map(emptyProjects), [60, 60], [0, 0], { coal: 0, gas: 0 }, () => 0);
      for (const received of contracts.forGrowth) expect(received * sent).toBeCloseTo(5, 9);
    }
  });

  it('books a new power plant and receiving stations against the same physical site', () => {
    const plant: Source = { key: 'fusion', left: 3, purchase: 0.7, capital: 0.7, yearly: 0.7 };
    const orders = countries.map(emptyProjects);
    siteGrid(countries, [[plant, offer(1, 1)], []], [local, local], orders, [20, 0], [0, 0],
      { coal: 0, gas: 0 }, () => 0);
    expect(orders[0]!.fusion).toBe(3);
    expect(orders[0]!.transmitted).toBe(4);
  });

  it('can choose a different technology when a buyer has no land for another station', () => {
    const filled = { ...local, plots: { ...local.plots!, freeKm2: 0 } };
    const alt: Source = { key: 'wind', purchase: 2, capital: 2, yearly: 2, left: 8 };
    const orders = countries.map(emptyProjects);
    siteGrid(countries, [[offer(1, 1), alt], [alt]], [filled, local], orders, [8, 0], [0, 0],
      { coal: 0, gas: 0 }, () => 0);
    expect(orders[0]!.wind).toBe(8);
    expect(orders[0]!.transmitted).toBe(0);
  });
});
