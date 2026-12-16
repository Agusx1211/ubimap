import { fuels } from '../data/fuels';
import type { CountryYear, SimulationResult } from './types';

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b));
type ErrorReporter = (code: string, year: number, message: string, iso?: string) => void;

export function checkFuels(result: SimulationResult, rows: CountryYear[], t: number, err: ErrorReporter) {
  const w = result.world[t]!, year = w.year;
  const { decline, cost, exploration } = result.params.upstream;
  let left = 0, available = 0;
  for (const key of fuels) {
    const m = w.fuels[key];
    let capacity = 0, extracted = 0, used = 0, reserves = 0, additional = 0, deliverable = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!, f = r.fuels[key], iso = result.inputs[i]!.iso3;
      capacity += f.capacity;
      reserves += f.reserves;
      additional += f.resources;
      extracted += f.extracted;
      used += f.used;
      deliverable += Math.min(f.capacity, f.reserves);
      if (Object.values(f).some((n) => !(n >= -1e-8 && Number.isFinite(n))) ||
          f.extracted > Math.min(f.capacity, f.reserves) * 1.000001 + 1e-8 ||
          f.used > f.plant * 1.000001 + 1e-8 ||
          !close(f.revenue, f.extracted * m.usdPerMwh * 1e6) ||
          !close(f.purchases, f.used * m.usdPerMwh * 1e6)) {
        err('fuel-use', year, key + ' withdrawal, equipment or payments disagree', iso);
      }
      const prev = result.countries[iso]![t - 1];
      if (!prev) continue;
      const last = prev.fuels[key];
      const developed = last.resources - f.resources;
      const newTwh = f.capacity - (1 - decline[key]) * last.capacity;
      const setup = newTwh + (exploration - 1) * decline[key] * developed;
      if (developed < -1e-8 || newTwh < -1e-8 || !close(last.reserves - last.extracted + developed, f.reserves) ||
          !close(setup, prev.projects.completed[key] / cost[key]) ||
          !close(f.plant, last.plant * (1 - result.params.energyWear) + (key === 'gas' ?
            prev.projects.completed.thermal + prev.energy.inherited.thermal : key === 'coal' ?
            prev.projects.completed.coalPlant + prev.energy.inherited.coalPlant : 0))) {
        err('fuel-stock', year, key + ' change exceeds financed work or reserves', iso);
      }
    }
    left += reserves + additional;
    available += deliverable;
    if (!close(m.capacity, capacity) || !close(m.reserves, reserves) || !close(m.resources, additional) ||
        !close(m.available, deliverable) || !close(m.extracted, extracted) || !close(m.used, used) ||
        !close(m.purchases, m.revenue) || !close(extracted, used) || !(m.usdPerMwh >= 0)) {
      err('fuel-market', year, key + ' does not clear in physical units or cash');
    }
  }
  if (!close(w.extractionLimitTwh, available) || !close(w.remainingFuelTwh, left)) {
    err('fuel-totals', year, 'world fossil stock or annual deliverability mismatch');
  }
  for (const [i, r] of rows.entries()) {
    const x = r.fuels;
    const receipts = x.oil.revenue + x.gas.revenue + x.coal.revenue;
    const paid = x.oil.purchases + x.gas.purchases + x.coal.purchases;
    if (!close(x.oil.used + x.gas.used + x.coal.used, r.energy.supply.fossil) ||
        !close(x.oil.plant + x.gas.plant + x.coal.plant, r.energy.capacity.fossil) ||
        !close(receipts - paid, r.netExports.fuel) || (!t && !close(receipts, result.inputs[i]!.base.fuel))) {
      err('fuel-balance', year, 'thermal power, receipts or net sales do not reconcile', result.inputs[i]!.iso3);
    }
  }
}
