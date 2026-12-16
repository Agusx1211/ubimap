import { fuels, perFuel, fuelTotal, type ByFuel, type Fuel } from '../data/fuels';

const aggregate = (xs: ByFuel[]) => perFuel((k) => xs.reduce((s, row) => s + row[k], 0));

/** Start with proportional access to each fuel. Redistribute unused
 * entitlements to plants still looking for fuel. Each step fills all
 * remaining requests for a fuel or exhausts that fuel. */
function quota(plants: ByFuel[], requested: number[], supply: ByFuel) {
  const limits = aggregate(plants);
  const guarantee = perFuel((k) => limits[k] > 0 ? Math.min(1, supply[k] / limits[k]) : 0);
  const used = plants.map((x, i) => {
    const quota = perFuel((k) => x[k] * guarantee[k]);
    const q = fuelTotal(quota);
    const scale = q ? Math.min(1, requested[i]! / q) : 0;
    return perFuel((k) => quota[k] * scale);
  });
  const allocated = aggregate(used);
  const remaining = perFuel((k) => Math.max(0, supply[k] - allocated[k]));
  for (let round = 0; round < fuels.length; round++) {
    const bids = plants.map((x, i) => {
      const available = perFuel((k) => remaining[k] > 0 ? Math.max(0, x[k] - used[i]![k]) : 0);
      const n = fuelTotal(available);
      const fraction = n ? Math.min(1, Math.max(0, requested[i]! - fuelTotal(used[i]!)) / n) : 0;
      return perFuel((k) => fraction * available[k]);
    });
    const bid = aggregate(bids);
    if (!fuelTotal(bid)) break;
    for (const k of fuels) {
      const fill = bid[k] > 0 ? Math.min(1, remaining[k] / bid[k]) : 0;
      remaining[k] = Math.max(0, remaining[k] - bid[k]);
      for (let i = 0; i < used.length; i++) used[i]![k] += bids[i]![k] * fill;
    }
  }
  return used;
}

/** A quota can leave gas unused while a country with only oil plants
 * goes short. Find the shortest chain of fuel swaps that supplies more
 * energy. Each link redispatches existing compatible plants, preserving
 * total service in every intermediary. Share identical opportunities
 * proportionally so input order cannot favor a particular country. */
function reroute(plants: ByFuel[], requested: number[], supply: ByFuel, used: ByFuel[]) {
  const allocated = aggregate(used);
  const free = perFuel((k) => Math.max(0, supply[k] - allocated[k]));
  const slack = (i: number) => Math.max(0, requested[i]! - fuelTotal(used[i]!));
  // Ignore the roundoff of summing roughly a hundred national flows.
  const eps = 128 * Number.EPSILON * Math.max(1, fuelTotal(supply));
  type Leg = { from: Fuel; to?: Fuel; participants: number[]; quantity: number };
  function path(): Leg[] | undefined {
    const queue = fuels.filter((k) => free[k] > eps);
    if (!queue.length || !used.some((_, i) => slack(i) > eps)) return;
    const steps = new Map<Fuel, Leg[]>(queue.map((k) => [k, []]));
    for (const from of queue) {
      const room = plants.map((x, i) => Math.max(0, x[from] - used[i]![from]));
      for (const to of [undefined, ...fuels]) {
        if (to && steps.has(to)) continue;
        const participants = room.map((x, i) => Math.min(x, to ? used[i]![to] : slack(i)));
        const quantity = participants.reduce((s, x) => s + x, 0);
        if (quantity <= eps) continue;
        const legs = [...steps.get(from)!, { from, to, participants, quantity }];
        if (!to) return legs;
        steps.set(to, legs);
        queue.push(to);
      }
    }
  }

  for (let legs = path(); legs; legs = path()) {
    const start = legs[0]!.from;
    const amount = Math.min(free[start], ...legs.map((x) => x.quantity));
    free[start] -= amount;
    for (const { from, to, participants, quantity } of legs) {
      const ratio = amount / quantity;
      for (let i = 0; i < used.length; i++) {
        const q = participants[i]! * ratio;
        used[i]![from] += q;
        if (to) used[i]![to] = Math.max(0, used[i]![to] - q);
      }
    }
  }
  return used;
}

/** Prioritize the existing electricity contracts for fabrication and
 * the minimum power for homes and basic services, only to the extent
 * those loads still need a fuel after clean generation. No extra fuel
 * is available at this step. Every shipment still pays market price. */
export function allocateFuel(plants: ByFuel[], requested: number[], supply: ByFuel, required?: number[]) {
  const scheduled = reroute(plants, requested, supply, quota(plants, requested, supply));
  if (!required || !scheduled.some((x, i) => fuelTotal(x) + 1e-9 < required[i]!)) return scheduled;
  const priority = required.map((n, i) => Math.min(n, requested[i]!));
  const protectedUse = reroute(plants, priority, supply, quota(plants, priority, supply));
  const reserved = aggregate(protectedUse);
  const available = perFuel((k) => Math.max(0, supply[k] - reserved[k]));
  const extra = quota(
    plants.map((row, i) => perFuel((k) => Math.max(0, row[k] - protectedUse[i]![k]))),
    requested.map((q, i) => Math.max(0, q - fuelTotal(protectedUse[i]!))), available,
  );
  const used = protectedUse.map((row, i) => perFuel((k) => row[k] + extra[i]![k]));
  return reroute(plants, requested, supply, used);
}
