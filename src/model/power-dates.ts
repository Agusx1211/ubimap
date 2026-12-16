import { supportedShare, type ElectricityUse } from './plant-load';

export const loads = ['compute', 'robots', 'food', 'mines', 'lithium'] as const satisfies readonly ElectricityUse[];
export type ByLoad = Record<ElectricityUse, number>;
export const noPower = (): ByLoad => ({ compute: 0, robots: 0, food: 0, mines: 0, lithium: 0 });

export interface Booking {
  /** Expected annual TWh at full operation, including extra production. */
  need: number;
  /** Existing capacity expected to be freed by higher bids. */
  leased: number;
  /** Spare capacity on the surviving grid. */
  spare: number;
  /** Power tied to equipment ordered before or during this year. */
  earlier: number;
  ordered: number;
  /** A change in the final financing mix can leave uncovered demand.
   * Purchased machines still arrive. Annual dispatch determines actual use. */
  exposed: number;
  /** Mean commissioning delay relative to construction alone, in years. */
  wait: number;
}
export type Bookings = Record<ElectricityUse, Booking>;

export interface Connections {
  /** Full load of the final paid order for each of the five end uses. */
  demand: ByLoad;
  /** Existing connections won above the industrial tariff, net of idle
   * machines at the same site, and before the financing decision. */
  reserved: ByLoad;
  /** Available after older commitments, including projects still in progress. */
  surplus: number;
  /** Expected fuel coverage for earlier orders. */
  gas: number;
  coal: number;
  /** The cumulative motor and incremental factory load of the first
   * fraction of a paid robot order. */
  robotPower: (fraction: number) => number;
}

export interface SupplyDate { age: number; twh: number }

/** Existing and newly signed power may have different delivery dates.
 * Pay for the grid separately and only once. First meet older demand.
 * Remaining common supply is shared by the final loads after honoring
 * each industry's own connection rights. */
export function bookPower(
  connection: Connections, previous: SupplyDate[], current: SupplyDate[],
  factoryYears: ByLoad, deliver: (k: ElectricityUse, share: number, age: number) => void,
): Bookings {
  const { demand, reserved } = connection;
  const booking = {} as Bookings;
  let common = 0;
  for (const k of loads) {
    const need = demand[k], leased = Math.min(need, reserved[k]);
    if (!(need >= 0 && leased >= 0 && Number.isFinite(need))) throw new RangeError('Invalid power request');
    booking[k] = { need, leased, spare: 0, earlier: 0, ordered: 0, exposed: 0, wait: 0 };
    common += need - leased;
  }
  const old = connection.surplus - previous.reduce((total, x) => total + x.twh, 0);
  const blocks = new Map<number, { earlier: number; ordered: number }>();
  const add = (kind: 'earlier' | 'ordered', x: SupplyDate) => {
    if (!(x.twh > 0)) return;
    const block = blocks.get(x.age) ?? { earlier: 0, ordered: 0 };
    block[kind] += x.twh;
    blocks.set(x.age, block);
  };
  for (const lot of previous) add('earlier', lot);
  for (const lot of current) add('ordered', lot);
  const spare = Math.min(common, Math.max(0, old));
  let deficit = Math.max(0, -old);
  let outstanding = common - spare;
  let earlier = 0, ordered = 0;
  const timetable: SupplyDate[] = [];
  for (const [age, block] of [...blocks].sort(([a], [b]) => a - b)) {
    if (outstanding <= 0) break;
    const supply = block.earlier + block.ordered;
    const available = Math.min(outstanding, Math.max(0, supply - deficit));
    deficit = Math.max(0, deficit - supply);
    if (!(available > 0)) continue;
    earlier += available * block.earlier / supply;
    ordered += available * block.ordered / supply;
    outstanding -= available;
    timetable.push({ age, twh: available });
  }

  for (const kind of loads) {
    const b = booking[kind];
    const fraction = common > 0 ? (b.need - b.leased) / common : 0;
    b.spare = spare * fraction;
    b.earlier = earlier * fraction;
    b.ordered = ordered * fraction;
    b.exposed = outstanding * fraction;
    const factory = factoryYears[kind];
    const last = Math.max(Math.ceil(factory), timetable.at(-1)?.age ?? 1);
    // Match the fastest equipment deliveries to the first power arrivals.
    // Uncovered projects have no promised supply date. They enter the fleet
    // with the last matched cohort and bid for power like any idle unit.
    let available = b.leased + b.spare;
    let connected = 0, shipped = 0, next = 0;
    for (let age = 1; age <= last; age++) {
      while (next < timetable.length && timetable[next]!.age <= age) {
        available += fraction * timetable[next++]!.twh;
      }
      const ready = Math.max(0, Math.min(1, age + 1 - factory));
      if (!ready) continue;
      if (!b.need || !fraction || next === timetable.length) connected = 1;
      else if (connected < ready && available > 0) {
        connected = kind === 'robots' ? supportedShare(connection.robotPower, available) :
          Math.min(1, available / b.need);
      }
      const share = Math.min(ready, connected) - shipped;
      if (share > 0) {
        deliver(kind, share, age);
        shipped += share;
      }
      // Integral of the readiness gap equals the difference in mean dates.
      b.wait += Math.max(0, ready - shipped);
      if (shipped >= 1) break;
    }
  }
  return booking;
}
