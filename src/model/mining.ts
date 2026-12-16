import { lithiumBenchmark } from '../data/lithium';
import { copperOutlook, lithiumOutlook } from '../data/mine-capacity';
import { metals, usdPerTonne } from '../data/metals';
import type { CountryInput } from './types';
import type { Params } from './params';

export interface MineDelivery {
  /** Copper and lithium feedstock capacity in tonnes per year. */
  copper: number;
  lithium: number;
  /** Construction paid before the opening date, at reference costs. */
  book: number;
}
const idle: MineDelivery = { copper: 0, lithium: 0, book: 0 };

/** Outlook vintages predate most simulated investment decisions. Infer
 * the legacy pipeline only through the reported last year. Copper units
 * join the existing apparatus whose recovery declines as ore is depleted.
 * Lithium plant retires separately, so a net forecast requires replacing
 * worn units as well. Pre-funded projects are subject to operating power
 * constraints, and no new growth rate is imposed beyond the outlook. */
export function minePipeline(c: CountryInput, p: Params) {
  const scale = p.processing.inherited;
  const j = metals.indexOf('Copper');
  const cu = c.mining?.facilities[j]?.capacity ?? 0;
  const site = c.lithium;
  const li = site?.production ?? 0;
  const liWeight = li / lithiumBenchmark.worldMine;
  const wear = p.processing.wear;
  const opening = Math.max(li, lithiumOutlook[0]! * liWeight * 1000);
  // Never claim an inherited project without already identified reserves.
  const available = Math.max(li, (site?.reserve ?? 0) * wear);
  const lithiumStart = Math.min(available, opening);
  let unclaimed = Math.max(0, available - lithiumStart);
  let copperReady = 0, book = 0;
  const due: MineDelivery[] = [];
  for (let t = 1; t < Math.max(copperOutlook.length, lithiumOutlook.length); t++) {
    const copper = t < copperOutlook.length ?
      scale * cu * (copperOutlook[t]! - copperOutlook[t - 1]!) / copperOutlook[0]! : 0;
    const gross = t < lithiumOutlook.length ?
      (lithiumOutlook[t]! - (1 - wear) * lithiumOutlook[t - 1]!) * 1000 * liWeight : 0;
    const lithium = Math.min(unclaimed, scale * gross);
    unclaimed -= lithium;
    const cost = copper * usdPerTonne[j]! * p.processing.mineCapital + lithium * (site?.cost ?? 0);
    due.push({ copper, lithium, book: cost });
    book += cost;
  }
  const years = due.map((commission, t) => {
    const committed = due.slice(t).reduce((s, z) => s + z.lithium, 0) * (site?.cost ?? 0);
    const ready = copperReady;
    copperReady += commission.copper;
    return { commission, copperReady: ready, committed };
  });
  const after = { commission: idle, copperReady, committed: 0 };
  return { lithiumStart, book, at: (elapsed: number) => years[elapsed] ?? after };
}
