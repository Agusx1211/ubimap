import { describe, expect, it } from 'vitest';
import { country, robotConnection, toyWorld } from './fixture';
import { checkParams, makeParams } from '../src/model/params';
import { simulate } from '../src/model';
import { checkInvariants } from '../src/model/invariants';
import { expectedElectricity, retrofitCurve } from '../src/model/retrofits';
import { commitProjects, emptyProjects, Projects } from '../src/model/construction';
import { componentMetal, equipmentDesign, equipmentEnergy } from '../src/model/materials';
import { readScenario, scenarioParams } from '../src/app/scenario';
import type { CountryYear } from '../src/model/types';

const p = makeParams();
const base = p.retrofits.pricePerKwh, rate = p.requiredReturn;

describe('energy-saving investment', () => {
  it('only invests when the avoided power is worth the bill and prices pending work', () => {
    const curve = retrofitCurve(1, p);
    const order = curve.bid(0, 0, 2 * base, 1, 1, rate);
    expect(order.first).toBeGreaterThan(order.cost);
    expect(order.order).toBeGreaterThan(0);
    expect(curve.intensity(0)).toBe(1);
    expect(curve.bid(0, 0, base / 2, 1, 1, rate).order).toBe(0);
    expect(curve.bid(0, 0, 2 * base, 1, 3, rate).order).toBe(0);
    expect(curve.bid(0, order.order * 1.01, 2 * base, 1, 1, rate).order).toBe(0);
    expect(curve.bid(0, 0, 2 * base, 0.4, 1, rate).order).toBe(0);
  });

  it('recovers the specified long-run elasticity and equates the marginal return to the cost', () => {
    const curve = retrofitCurve(12, p);
    for (const price of [1.01, 2, 5, 24]) {
      const offer = curve.bid(0, 0, base * price, 1, 1, rate);
      expect(curve.intensity(offer.order)).toBeCloseTo(price ** -p.retrofits.elasticity, 10);
      const margin = 1e4;
      const saved = curve.intensity(offer.order - margin) - curve.intensity(offer.order + margin);
      expect(saved * 12e9 * price * base / (2 * margin)).toBeCloseTo(offer.cost, 7);
      expect(retrofitCurve(24, p).intensity(2 * offer.order)).toBeCloseTo(curve.intensity(offer.order), 9);
      expect(retrofitCurve(24, p).intensity(offer.order)).toBeGreaterThan(curve.intensity(offer.order));
    }
  });

  it('uses the last three known prices and ignores older history', () => {
    const history = [40000, 50, 100, 200].map((x) => ({ energy: { newSupplyCostPerMwh: x } })) as CountryYear[];
    expect(expectedElectricity([], p)).toBe(base);
    expect(expectedElectricity(history, p)).toBeCloseTo(0.1);
  });

  it('pays for material and electricity up front and releases only commissioned work', () => {
    const run = country('AAA'), order = { ...emptyProjects(), retrofit: 1e9 };
    const line = { cableCost: 0, sent: 0, panelsGw: 0 };
    const material = componentMetal(run, p, order, 1, line);
    expect(material.retrofit).toBe(1e9 * p.processPlant.metal);
    const power = equipmentEnergy(run, p, order, 1, equipmentDesign(1, 1, 1, p), line);
    expect(power.total).toBeCloseTo(p.processPlant.kwh);
    const q = new Projects();
    const first = commitProjects(q, order, 1, [], robotConnection(0), 1, p);
    expect(first.completed.retrofit / 1e9).toBeCloseTo(0.4);
    expect(q.advance().retrofit / 1e9).toBeCloseTo(0.6);
    expect(q.advance().retrofit).toBe(0);
  });

  it('audits upgrades, installed stock and counterfactual energy use independently of spending', () => {
    const quick = makeParams('base', {}, { endYear: 2034 });
    quick.retrofits.pricePerKwh = 0.004;
    const run = simulate(toyWorld(), quick);
    expect(run.issues.filter((x) => x.level === 'error')).toEqual([]);
    const series = Object.values(run.countries).flat();
    expect(series.some((x) => x.energy.retrofit.avoidedTwh > 0)).toBe(true);
    const audit = series.find((x) => x.energy.retrofit.stock > 0)!.energy.retrofit;
    audit.stock *= 2;
    audit.avoidedTwh += 1;
    expect(checkInvariants(run).some((x) => x.code === 'retrofits')).toBe(true);
  });

  it('can turn investment off and rejects invalid response parameters', () => {
    const off = scenarioParams(readScenario(new URLSearchParams('upgrade=0')));
    const curve = retrofitCurve(5, off);
    expect(curve.bid(0, 0, 100, 1, 1, rate).order).toBe(0);
    for (const value of [-1, 1, NaN]) {
      const invalid = makeParams();
      invalid.retrofits.elasticity = value;
      expect(() => checkParams(invalid)).toThrow('retrofit');
    }
  });
});
