import { describe, expect, it } from 'vitest';
import dataset from '../data/build/dataset.json';
import { buildInputs, makeParams, simulate, type SimulationResult } from '../src/model';
import type { MapDataset } from '../src/app/data';
import { LEVERS, LEVER_KEYS, scenarioParams, standard } from '../src/app/scenario';
import { gridOutput } from '../src/model/workshops';
import { externalOffer } from '../src/model/international';
import { checkInvariants } from '../src/model/invariants';

function opening(fast: boolean) {
  const stress = standard('fast');
  for (const key of LEVER_KEYS) stress.policy[key] = LEVERS[key].min;
  const p = fast ? scenarioParams(stress) : makeParams('base');
  p.endYear = p.startYear;
  const data = dataset as unknown as MapDataset;
  return simulate(buildInputs(data, data.geo, p), p);
}

// Undo the CES response of ordinary demand to reveal the fixed basket
// that both economies would choose at reference prices.
function impliedWeights(r: SimulationResult) {
  const year = r.world[0]!;
  const weighted = year.metals.map((q) =>
    q.ordinary * q.usdPerTonne / q.price * (q.price / year.prices.mineral) ** r.params.metalMix.substitution);
  const sum = weighted.reduce((x, y) => x + y, 0);
  return weighted.map(x => x / sum);
}

describe('opening-year material market', () => {
  it('can reprice rooftop orders even before the first new mine opens', () => {
    const current = opening(false);
    const stress = opening(true);
    for (const r of [current, stress]) expect(r.issues.filter(x => x.level === 'error')).toEqual([]);
    for (const q of current.world[0]!.metals) expect(q.price).toBeCloseTo(1, 7);
    const before = current.world[0]!.metals[1]!;
    const after = stress.world[0]!.metals[1]!;
    expect(after.name).toMatch(/aluminium/i);
    expect(after.equipmentByUse.rooftop).toBeGreaterThan(before.equipmentByUse.rooftop);
    expect(after.price).toBeGreaterThan(before.price);
    expect(after.closingInventory).toBeLessThan(before.closingInventory);
    expect(after.ordinary).toBeGreaterThan(0);
    impliedWeights(stress).forEach((w, j) => expect(w).toBeCloseTo(impliedWeights(current)[j]!, 7));
    // Tamper with the price while preserving the apparent dollar price
    // per tonne. The physical sale from inventories must still match.
    after.price *= 2;
    after.usdPerTonne *= 2;
    expect(checkInvariants(stress).some(x => x.code === 'metal-tonnes')).toBe(true);
  }, 30_000);

  it('improves estimates of funded grid construction over a credit-only bid in the early expansion', () => {
    const data = dataset as unknown as MapDataset;
    const p = makeParams('base', {}, { endYear: 2036 });
    const run = simulate(buildInputs(data, data.geo, p), p);
    expect(run.issues.filter(x => x.level === 'error')).toEqual([]);
    let grossError = 0, netError = 0;
    for (const rows of Object.values(run.countries)) {
      for (let t = 1; t < rows.length; t++) {
        const r = rows[t]!, prior = rows[t - 1]!;
        const gross = Math.max(r.grossGeneralOutput, prior.gni + r.grossGeneralOutput - prior.grossGeneralOutput);
        const unlimited = gross * prior.windfall.rate + externalOffer(r.financing, Math.max(0, gross - prior.foreignIncome));
        const error = (bid: number) => Math.abs(r.investment - Math.min(bid, r.financing.requested));
        grossError += error(unlimited);
        netError += error(r.financing.budget);
      }
    }
    expect(netError).toBeGreaterThan(0);
    expect(netError).toBeLessThan(grossError);
    let credit = 0, quoted = 0, volume = 0;
    for (const r of Object.values(run.countries).flat()) {
      if (r.year === p.startYear) continue;
      const { requested, creditOnly, expected } = r.energy.gridOrders;
      const bought = gridOutput(r.projects.paid);
      credit += Math.abs(bought - creditOnly);
      quoted += Math.abs(bought - expected);
      volume += requested;
    }
    expect(quoted).toBeLessThan(credit);
    expect(quoted / volume).toBeLessThan(0.1);
    // Forecasts may err in either direction and cannot be the final invoices.
    expect(quoted).toBeGreaterThan(0);
    run.countries.USA![5]!.projects.connections.robots.wait += 1;
    expect(checkInvariants(run).some(x => x.code === 'project-power')).toBe(true);
  }, 60_000);
});
