import type { Source } from './grid';
import type { Lease } from './siting';

interface Block {
  source: Source;
  first: number;
  capacity: number;
  slope?: { scale: number; overhead: number; total: number; taken: number };
}

/** A plateau in the supply curve is an ordinary fixed-price generator.
 * For leases, invert the reservation curve at the buyer's delivered
 * cost, converting both rent and available TWh through the same losses. */
function block(source: Source, buyer: number): Block {
  const { yearly, lease, route } = source;
  const capacity = source.field?.remaining ?? source.left;
  if (!lease || lease.base === 0) return { source, first: yearly, capacity };
  const flow = route?.sent ?? 1;
  const rivals = leaseCompetition(lease, buyer);
  const taken = (lease.booked + rivals) / flow;
  const total = lease.room / flow;
  if (taken >= total) return { source, first: Infinity, capacity: 0 };
  const scale = lease.base * flow / 1e9 / (1 / Math.sqrt(1 - lease.anchor) - 1);
  const overhead = yearly - lease.quote * flow / 1e9;
  const first = overhead + scale * (1 / Math.sqrt(1 - taken / total) - 1);
  return { source, first, capacity: Math.min(capacity, total - taken), slope: { scale, overhead, total, taken } };
}

/** An enquiry is information about competitors, never a new commitment.
 * Bidders must exclude their own previous request from the queue. */
export function leaseCompetition(site: Lease, buyer: number) {
  const book = site.enquiry;
  return book ? Math.max(0, book.total - (book.byBuyer.get(buyer) ?? 0)) : 0;
}

function quantity(b: Block, price: number) {
  if (price <= b.first) return 0;
  if (!b.slope) return b.capacity;
  const { scale, overhead, total, taken } = b.slope;
  const x = (price - overhead) / scale;
  const share = x / (1 + x) * (1 + 1 / (1 + x));
  return Math.max(0, Math.min(b.capacity, total * share - taken));
}

export interface Choice { source: Source; amount: number }

/** Buy the cheapest marginal units across several land markets. A
 * single farm can win part of the order even when the average cost of
 * putting the entire new load there would be prohibitive. Rationing,
 * actual payments and construction remain in the common grid market. */
export function chooseSites(menu: Source[], buyer: number, wanted: number, ceiling: number): Choice[] {
  if (!(wanted > 0) || !menu.some(x => x.lease && x.lease.base > 0)) return [];
  const offers = menu.map(x => block(x, buyer)).filter(b => b.capacity > 0 && b.first <= ceiling);
  offers.sort((a, b) => a.first - b.first);
  const active: Block[] = [];
  const result: Choice[] = [];
  const sum = (price: number) => active.reduce((s, b) => s + quantity(b, price), 0);
  const finish = (price: number, target: number) => {
    if (!active.length || target <= 0) return;
    if (active.length === 1) {
      result.push({ source: active[0]!.source, amount: Math.min(active[0]!.capacity, target) });
      return;
    }
    let low = active[0]!.first, high = price;
    for (let k = 0; k < 60; k++) {
      const mid = (low + high) / 2;
      if (mid === low || mid === high) break;
      if (sum(mid) < target) low = mid;
      else high = mid;
    }
    for (const b of active) {
      const amount = Math.min(target, quantity(b, high));
      if (amount > 0) result.push({ source: b.source, amount });
      target -= amount;
    }
  };
  let remaining = wanted;
  for (const b of offers) {
    const land = sum(b.first);
    if (land >= remaining) {
      finish(b.first, remaining);
      return result;
    }
    if (b.slope) {
      active.push(b);
      continue;
    }
    const take = Math.min(b.capacity, remaining - land);
    if (take === remaining - land) finish(b.first, land);
    if (take > 0) result.push({ source: b.source, amount: take });
    if (take === remaining - land) return result;
    remaining -= take;
  }
  if (active.length) {
    // At most the smaller of the remaining demand and affordable land
    // can be won. No infinite cost can be incurred on the last parcel.
    const all = active.reduce((s, b) => s + b.capacity, 0);
    if (!Number.isFinite(ceiling) && remaining >= all) {
      for (const b of active) result.push({ source: b.source, amount: b.capacity });
    } else {
      let high = ceiling;
      if (!Number.isFinite(high)) {
        high = Math.max(1, active.at(-1)!.first);
        while (sum(high) < remaining && high < Number.MAX_VALUE / 2) high *= 2;
      }
      finish(high, Math.min(sum(high), remaining));
    }
  }
  return result;
}
