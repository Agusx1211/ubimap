import { describe, expect, it } from 'vitest';
import history from '../data/history/metals.json';
import dataset from '../data/build/dataset.json';
import { mineAudit, orePairs } from '../src/analysis/metal-history';
import { capacityRatio, checkMineCapacity, copperOutlook, mineResponse } from '../src/data/mine-capacity';
import { metalOutput, usdPerTonne } from '../src/data/metals';
import { buildInputs, checkInvariants, makeParams, simulate } from '../src/model';
import { existingMines, openingIndustry } from '../src/model/extraction';
import { minePipeline } from '../src/model/mining';
import { minesPanel } from '../src/app/mines-panel';
import { readScenario, scenarioParams } from '../src/app/scenario';
import { country, errors } from './fixture';

const p = makeParams();
const chile = metalOutput('CHL');
const c = country('CHL', { mining: chile });
c.base.mineral = chile.latest;
c.gdp = c.base.mineral * 8;
const industry = openingIndustry(c, 1400, 1, 0, p);
const reset = () => usdPerTonne.map(() => 1);

describe('observed mine plant and price response', () => {
  it('pins real and physical histories, aligning observations at the forecast origin', () => {
    expect(checkMineCapacity()).toBe(true);
    const audit = mineAudit(history);
    expect(audit.model).toEqual(mineResponse);
    expect(audit.model.observations).toBe(308);
    expect(audit.test.fitted.count).toBe(98);
    expect(audit.test.trend.mean).toBeLessThan(audit.test.fitted.mean);
    const different = structuredClone(history);
    for (const x of different.series) {
      x.price.splice(41, 15, ...x.price.slice(41).map((q) => q * 2));
      x.production.splice(41, 14, ...x.production.slice(41).map((q) => q * 1.5));
    }
    const test = mineAudit(different);
    expect(test.validation).toEqual(audit.validation);
    expect(test.test.training).toEqual(audit.test.training);
    expect(test.test.fitted).not.toEqual(audit.test.fitted);
    expect(() => orePairs(history, 1970, 1980, 1)).toThrow();
  });

  it('keeps reported capacity separate from normal output and never displaces a higher demonstrated peak', () => {
    expect(capacityRatio('CHL', 'Copper').multiple).toBeCloseTo(6653 / 5300, 9);
    expect(capacityRatio('MYS', 'Aluminium').multiple).toBe(1);
    expect(capacityRatio('ZAF', 'Copper').source).toBe('regional');
    expect(capacityRatio('CHL', 'Lead').source).toBe('peak');
    const base = existingMines(industry, 0, reset(), p);
    expect(base.production).toBeCloseTo(chile.latest, 3);
    expect(base.twh).toBeCloseTo(industry.miningTwh, 7);
    expect(base.capacity).toBeGreaterThan(base.production);
    expect(base.volumes[2]! / usdPerTonne[2]!).toBeCloseTo(chile.tonnes.Copper!, 4);
  });

  it('can restart copper without increasing the run rate of any other metal', () => {
    const prices = reset();
    const base = existingMines(industry, 0, prices, p);
    prices[2] = 3;
    const costlier = existingMines(industry, 0, prices, p);
    expect(costlier.twh).toBeGreaterThan(base.twh);
    expect(costlier.volumes[2]).toBeGreaterThan(base.volumes[2]!);
    for (const j of [0, 1, 3, 4, 5, 6]) expect(costlier.volumes[j]).toBe(base.volumes[j]);
    prices[2] = 1e15;
    const full = existingMines(industry, 0, prices, p);
    expect(full.volumes[2]).toBeCloseTo(base.nameplate[2]!, 4);
    const cumulative = reset().map((_, j) => j === 2 ? base.volumes[2]! * 120 : 0);
    const depleted = existingMines(industry, cumulative, prices, p);
    expect(depleted.volumes[2]).toBeLessThan(full.volumes[2]!);
    const noResponse = makeParams();
    noResponse.processing.activation = 0;
    expect(existingMines(industry, 0, prices, noResponse)).toEqual(base);
  });

  it('books earlier copper deliveries only through the forecast and supports zero coverage', () => {
    const pipeline = minePipeline(c, p);
    const expected = (copperOutlook.at(-1)! / copperOutlook[0]! - 1) * chile.facilities[2]!.capacity;
    const deliveries = Array.from({ length: 10 }, (_, t) => pipeline.at(t).commission);
    expect(deliveries.reduce((s, x) => s + x.copper, 0)).toBeCloseTo(expected, 5);
    expect(deliveries.slice(5).every((x) => x.book === 0)).toBe(true);
    expect(deliveries.reduce((s, x) => s + x.book, 0)).toBeCloseTo(pipeline.book);
    expect(pipeline.at(0).copperReady).toBe(0);
    expect(pipeline.at(5).copperReady).toBeCloseTo(expected, 5);
    const off = scenarioParams(readScenario(new URLSearchParams('outlook=0&restart=0')));
    expect(minePipeline(c, off).book).toBe(0);
    expect(off.processing.activation).toBe(0);
  });

  it('balances the opening project book, individual tonnes and inherited capacity through delivery', () => {
    const params = makeParams('base', {}, { endYear: 2032 });
    const data = dataset as unknown as Parameters<typeof buildInputs>[0];
    const geo = dataset.geo as unknown as Parameters<typeof buildInputs>[1];
    const result = simulate(buildInputs(data, geo, params), params);
    expect(errors(result)).toEqual([]);
    const au = result.countries.AUS!;
    const cl = result.countries.CHL!;
    expect(au[0]!.materials.inherited.lithium).toBeGreaterThan(0);
    expect(au[0]!.lithium.capacity).toBeGreaterThan(au[0]!.lithium.extracted);
    expect(cl[0]!.materials.inherited.copper).toBeGreaterThan(0);
    expect(cl[5]!.materials.inherited.copper).toBe(0);
    expect(minesPanel(result.world[0]!, [cl[0]!], c)).toContain('Copper capacity');
    expect(minesPanel(result.world[0]!, [cl[0]!], c)).toContain('180M t');
    cl[1]!.materials.legacyTonnes[2]! += 1000;
    cl[3]!.materials.mineLots.pending[2]! += 1000;
    cl[4]!.materials.mineLots.produced[1]! += 1e9;
    au[0]!.materials.inherited.lithium += 100;
    const found = checkInvariants(result).map((x) => x.code);
    expect(found).toContain('mine-output');
    expect(found).toContain('mine-lots');
    expect(found).toContain('metal-output');
    expect(found).toContain('mining-pipeline');
    expect(found).toContain('battery-metal');
  }, 30000);
});
