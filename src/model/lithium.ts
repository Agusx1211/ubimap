import { lithiumBenchmark, lithiumMwh, type LithiumDeposit } from '../data/lithium';
import { clearLithium, ordinaryLithium, packInputs, recycle, type LithiumStock } from './batteries';
import type { Params } from './params';
import type { CountryInput } from './types';

/** A tonne/year of capacity survives geometrically. Reserve enough
 * material for its entire expected production. A paid development can
 * turn measured resources into reserves, once and only once. */
export function developLithium(site: LithiumDeposit | undefined, stock: LithiumStock,
  extracted: number, completed: number, p: Params) {
  if (!site || !completed) return { added: 0, converted: 0 };
  const wear = p.processing.wear;
  const unclaimed = Math.max(0, (stock.reserves - extracted) * wear - stock.capacity * (1 - wear));
  const ordinary = Math.min(unclaimed, completed / site.cost);
  const extended = Math.min(stock.undeveloped * wear, Math.max(0, completed / site.cost - ordinary) / p.upstream.exploration);
  return { added: ordinary + extended, converted: extended / wear };
}

/** Before dispatch mines see inventories, current plant and last year's
 * purchases. A lower price can idle a mine. Failing to sell output leaves
 * it in stock, never in both a battery and an ore body. */
export function lithiumWork(
  inputs: CountryInput[], stocks: LithiumStock[], previousGrid: number, previousOther: number, p: Params, opening = false,
) {
  const capacity = stocks.map((x) => Math.min(x.reserves, x.capacity));
  const maximum = capacity.reduce((s, x) => s + x, 0);
  const available = stocks.reduce((s, x) => s + x.primaryStock + x.recoveredStock + recycle(x, p), 0);
  const replacement = (previousGrid + previousOther) * (1 + p.metalStockDays / 365);
  const share = opening ? 1 : maximum > 0 ? Math.max(0, Math.min(1, (replacement - available) / maximum)) : 0;
  return inputs.map((c, i) => {
    const quantity = opening ? Math.min(capacity[i]!, c.lithium?.production ?? 0) : capacity[i]! * share;
    const twh = c.lithium ? quantity * lithiumMwh(c.lithium, p.electricEquivalent) / 1e6 : 0;
    return { quantity, twh };
  });
}

export interface LithiumSite {
  deposit?: LithiumDeposit;
  opening: LithiumStock;
  pending: number;
  mined: number;
  /** Quoted fabrication price per dollar of investment. */
  price: number;
  powerPerKwh: number;
  hurdle: number;
}
interface Tranche {
  site: number;
  available: number;
  capital: number;
  kwh: number;
  ask: number;
}

/** All producers quote a share of the same shortage. Deduct capacity in
 * the construction queue. Development of less certain deposits can be
 * funded alongside existing reserves, at higher cost. Money and power
 * are still subject to the buyer's common portfolio allocation. */
export function lithiumProjects(
  sites: LithiumSite[], competing: number, expectedGwh: number, recycling: number, pack: ReturnType<typeof packInputs>, p: Params,
) {
  const terms = sites.map(() => ({ order: 0, cost: 0, first: 0, twh: 0, pendingTwh: 0 }));
  const tiers: Tranche[] = [];
  let committed = 0;
  for (const [i, x] of sites.entries()) {
    if (!x.deposit) continue;
    const wear = p.processing.wear;
    const mwh = lithiumMwh(x.deposit, p.electricEquivalent);
    const pending = developLithium(x.deposit, x.opening, x.mined, x.pending, p);
    // Already paid mines need a grid connection even if this auction
    // awards no expansion, or buys a different grade of ore.
    terms[i]!.pendingTwh = pending.added * mwh / 1e6;
    const running = x.opening.capacity * (1 - wear) + pending.added;
    const remaining = x.opening.reserves - x.mined + pending.converted;
    committed += running;
    const tranche = (available: number, capital: number) => {
      if (!(available > 0)) return;
      const ask = capital * x.price * (x.hurdle + wear) + mwh * 1000 * x.powerPerKwh;
      tiers.push({ site: i, available, capital, ask, kwh: mwh * 1000 });
    };
    tranche(remaining * wear - running, x.deposit.cost);
    tranche((x.opening.undeveloped - pending.converted) * wear, x.deposit.cost * p.upstream.exploration);
  }
  const cover = p.metalStockDays / 365;
  const market = clearLithium({ primary: committed, recycled: recycling, competing }, expectedGwh, pack, p);
  const reference = lithiumBenchmark.reference;
  tiers.sort((a, b) => a.ask - b.ask);
  for (let first = 0; first < tiers.length;) {
    const { ask } = tiers[first]!;
    if (ask > market.price) break;
    let end = first + 1, total = tiers[first]!.available;
    while (end < tiers.length && tiers[end]!.ask === ask) total += tiers[end++]!.available;
    const grid = ask <= pack.switchPrice ? expectedGwh * p.lithium.tonnesPerGwh : 0;
    const wanted = (ordinaryLithium(competing, ask, p) + grid) * (1 + cover * reference / ask);
    const accepted = Math.min(total, Math.max(0, wanted - recycling - committed));
    if (accepted === 0) break;
    for (let j = first; j < end; j++) {
      const row = tiers[j]!, target = terms[row.site]!;
      const volume = row.available / total * accepted;
      target.order += volume * row.capital;
      target.cost += volume * ask;
      target.first += volume * market.price;
      target.twh += volume * row.kwh / 1e9;
    }
    committed += accepted;
    first = end;
  }
  for (const row of terms) if (row.order > 0) {
    row.cost /= row.order;
    row.first /= row.order;
    row.twh /= row.order;
  }
  return terms;
}
