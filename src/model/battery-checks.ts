import { minePipeline } from './mining';
import { lithiumBenchmark, lithiumMwh } from '../data/lithium';
import type { SimulationResult } from './types';
import { leadTime } from './construction';
import { storageGwhPerTwh } from './energy';
import type { LithiumYear } from './batteries';

const close = (x: number, y: number) => Math.abs(x - y) <= 1e-6 * Math.max(1, Math.abs(y));
const above = (x: number, y: number) => x > y + 1e-7 * Math.max(1, y);

type Report = (code: string, year: number, message: string, iso?: string) => void;

/** Account separately for the grid's share of each chemistry on the
 * precise dates of storage installation. The grid audit supplies the
 * gross capacity and commissioning date of each line on the host side. */
export function batterySchedule(result: SimulationResult, error: Report) {
  const { params: p } = result;
  const cells = result.inputs.map(() => new Map<number, number>());
  const ratio = storageGwhPerTwh(p);
  return (year: number, i: number, t: number) => {
    const iso = result.inputs[i]!.iso3, r = result.countries[iso]![t]!;
    const due = cells[i]!, { paid: q, timeFactor } = r.projects;
    const intensity = q.storage ? r.lithium.grid / q.storage : 0;
    let remaining = q.storage;
    const delay = leadTime('storage', timeFactor, p);
    const add = (gwh: number, years: number) => {
      remaining -= gwh;
      if (!(gwh > 0 && intensity > 0)) return;
      for (let k = Math.floor(years); k <= Math.ceil(years); k++) {
        const y = year + k;
        due.set(y, (due.get(y) ?? 0) + intensity * gwh * (1 - Math.abs(years - k)));
      }
    };
    for (const k of ['solar', 'wind', 'offshore'] as const) {
      add(q[k] * ratio, Math.max(delay, leadTime(k, timeFactor, p)));
    }
    const finish = () => {
      if (above(-remaining, q.storage * 1e-8)) error('battery-schedule', year, 'missing cells for a power contract', iso);
      add(Math.max(0, remaining), delay);
      if (!close(r.lithium.delivered, due.get(year + 1) ?? 0)) {
        error('battery-schedule', year, 'lithium delivered before or after its storage cohort', iso);
      }
      due.delete(year + 1);
    };
    return { line: (sent: number, years: number) => add(sent * ratio, years), finish };
  };
}

export function checkBatteries(result: SimulationResult, error: Report) {
  const { params: p, inputs } = result;
  const pipelines = inputs.map((c) => minePipeline(c, p));
  const { tonnesPerGwh: mass, otherLife } = p.lithium;
  const use = lithiumBenchmark.worldUse, grid = lithiumBenchmark.gridGwh * mass;
  const share = use <= grid ? 0 : Math.max(0, (use * lithiumBenchmark.batteryShare - grid) / (use - grid));
  for (const [t, year] of result.years.entries()) {
    const world = result.world[t]!, b = world.batteries;
    const rows = inputs.map((c) => result.countries[c.iso3]![t]!);
    const sum = (k: keyof LithiumYear) => rows.reduce((s, r) => s + r.lithium[k], 0);
    const fail = (why: string, iso?: string) => error('battery-metal', year, why, iso);
    for (const [i, c] of inputs.entries()) {
      const row = rows[i]!, x = row.lithium, iso = c.iso3;
      const prior = result.countries[iso]![t - 1]?.lithium;
      if (Object.values(x).some((v) => !Number.isFinite(v) || v < -1e-7)) fail('invalid lithium stock or flow', iso);
      const site = c.lithium;
      const openingReserve = site?.reserve ?? 0, wear = p.processing.wear;
      if (!close(x.reserves, prior ? prior.reserves + prior.converted - prior.extracted : openingReserve) ||
          !close(x.undeveloped, prior ? prior.undeveloped - prior.converted : (site?.resource ?? 0) - openingReserve) ||
          !close(x.capacity, prior ? prior.capacity * (1 - wear) + prior.added : pipelines[i]!.lithiumStart) ||
          above(x.extracted, Math.min(x.capacity * row.energy.powered.lithium, x.reserves)) ||
          above(x.converted, x.undeveloped) || above(x.converted * wear, x.added) ||
          above(x.added, (x.reserves - x.extracted + x.converted) * wear - x.capacity * (1 - wear)) ||
          !close((x.added + (p.upstream.exploration - 1) * x.converted * wear) * (site?.cost ?? 0),
            row.projects.completed.lithium + row.materials.inherited.lithium * (site?.cost ?? 0)) ||
          !close(x.miningTwh, x.extracted * (site ? lithiumMwh(site, p.electricEquivalent) : 0) / 1e6)) {
        fail('extraction, resource conversion, mine investment or power use disagree', iso);
      }
      if (!close(x.primaryStock, prior ? prior.primaryStock + prior.extracted - prior.primarySold : 0) ||
          !close(x.recoveredStock, prior ? prior.recoveredStock + prior.recycled - prior.recoveredSold : 0) ||
          !close(x.installed, prior ? prior.installed * (1 - p.storage.wear) + prior.delivered : 0) ||
          !close(x.otherCells, prior ? prior.otherCells * (1 - 1 / otherLife) + prior.other * share : 0) ||
          !close(x.inTransit, prior ? prior.inTransit + prior.grid - prior.delivered : 0) ||
          !close(x.recycled, p.recoveryRate * (x.installed * p.storage.wear + x.otherCells / otherLife)) ||
          above(x.installed, row.energy.storageGwh * mass) || above(x.inTransit, row.projects.pending.storage * mass) ||
          above(x.primarySold, x.primaryStock + x.extracted) || above(x.recoveredSold, x.recoveredStock + x.recycled)) {
        fail('unsold metal, pending delivery, retirement or recovery disagrees', iso);
      }
      if (!close(x.grid / mass + x.alternativeGwh, row.projects.paid.storage) ||
          !close(x.purchases, b.pricePerTonne * (x.grid + x.other)) ||
          !close(x.sales, b.pricePerTonne * (x.primarySold + x.recoveredSold))) {
        fail('paid cells or lithium invoice disagree', iso);
      }
    }
    const balance: Record<keyof Omit<typeof b, 'pricePerTonne' | 'switchPrice' | 'lithiumGwh' | 'collectorSaving' | 'sodiumPremium'>, keyof LithiumYear> = {
      remainingTonnes: 'reserves', undevelopedTonnes: 'undeveloped', extractionCapacityTonnes: 'capacity',
      installedTonnes: 'installed', inTransitTonnes: 'inTransit', otherCellTonnes: 'otherCells', scrapTonnes: 'recoveredStock',
      minedStockTonnes: 'primaryStock', freshTonnes: 'extracted', recoveredTonnes: 'recycled', deliveredTonnes: 'delivered',
      reusedTonnes: 'recoveredSold', primarySoldTonnes: 'primarySold', gridTonnes: 'grid', otherTonnes: 'other',
      convertedTonnes: 'converted', alternativeGwh: 'alternativeGwh',
    };
    for (const [key, field] of Object.entries(balance)) {
      if (!close(b[key as keyof typeof b], sum(field as keyof LithiumYear))) fail(key + ' disagrees with country accounts');
    }
    if (!close(b.lithiumGwh + b.alternativeGwh, world.storageBuiltGwh) ||
        !close(b.gridTonnes, b.lithiumGwh * mass) || !close(sum('purchases'), sum('sales')) ||
        !close(b.gridTonnes + b.otherTonnes, b.primarySoldTonnes + b.reusedTonnes) ||
        (b.lithiumGwh > 1e-6 && above(b.pricePerTonne, b.switchPrice)) ||
        (b.alternativeGwh > 1e-6 && above(b.switchPrice, b.pricePerTonne))) {
      fail('stationary and competing demand, supply or chemistry choice disagree');
    }
  }
}
