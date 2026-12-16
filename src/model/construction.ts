import { bookPower, type Bookings, type Connections, type SupplyDate } from './power-dates';
import { fuels } from '../data/fuels';
import type { LineOrder } from './interconnect';
import type { Params } from './params';

export const assets = ['robots', 'compute', 'solar', 'wind', 'offshore', 'transmitted', 'thermal', 'coalPlant', 'fusion', 'geothermal', 'storage', 'mines', 'lithium', 'food', 'retrofit', ...fuels, 'structures'] as const;
export type BuildKind = typeof assets[number];
export type BuildTimes = Record<BuildKind, number>;
export type Quantities = Record<BuildKind, number>;
export const emptyProjects = (): Quantities => ({
  robots: 0, compute: 0, solar: 0, wind: 0, offshore: 0, transmitted: 0, thermal: 0, coalPlant: 0, fusion: 0, geothermal: 0,
  storage: 0, mines: 0, lithium: 0, food: 0, retrofit: 0, oil: 0, gas: 0, coal: 0, structures: 0,
});

export interface BuildLedger {
  /** Opening unfinished work, new paid starts and completions for next January. */
  pending: Quantities;
  paid: Quantities;
  completed: Quantities;
  /** Ratio of time required to time at the opening mix of workers. */
  timeFactor: number;
  /** Scheduled commissioning of a new robot order, years after purchase. */
  robotLead: number;
}

/**
 * A powered robot adds work on tasks it can actually do. People, AI, tools
 * and robots contribute through the same effective work calculation used for
 * output. Serial processes, cooling, surveys and commissioning take time even
 * with abundant labor. There is no rule about last year's number of starts.
 */
export function timeFactor(workPerWorker: number, p: Params) {
  const x = p.construction;
  if (!(workPerWorker > 0)) throw new RangeError('Construction needs productive work');
  return x.timeScale * (1 - x.laborShare + x.laborShare / workPerWorker);
}

export function leadTime(kind: BuildKind, factor: number, p: Params) {
  // A purchase cannot provide the work, power or profits that paid for it.
  return Math.max(1, factor * p.construction.years[kind]);
}

/** Extra carrying cost of committing the whole purchase price today.
 * A one-year order earns its first return next year. A fractional lead
 * has the exact present value of the two delivery cohorts. Worn units
 * start depreciating at delivery and fuel costs start with production. */
export function capitalDelay(years: number, rate: number) {
  if (!(years >= 1 && rate > -1)) throw new RangeError('Invalid project timing or discount rate');
  if (years === 1 || rate === 0) return 1;
  const early = Math.floor(years), late = years - early;
  return (1 + rate) ** (early - 1) / (1 - late + late / (1 + rate));
}

/** Split the two sides of the same sale on exactly the same dates. */
export function deliveryYears(quantity: number, years: number): [number, number][] {
  const lower = Math.floor(years);
  const later = quantity * (years - lower);
  return later > 0 ? [[lower, quantity - later], [lower + 1, later]] : [[lower, quantity]];
}

/**
 * Annual cohorts. A 2.4-year project represents many contracts of varying
 * sizes, 60% entering service in two years and 40% in three. A paid cohort
 * never vanishes if conditions change. Do not depreciate unfinished work.
 */
export class Projects {
  private due: Quantities[] = [];
  private balance = emptyProjects();

  get pending(): Readonly<Quantities> { return this.balance; }

  /** Expected generation by delivery date from projects paid for before
   * the current auction. A plant awaiting fuel cannot promise nameplate. */
  pendingPower(gas: number, coal: number) {
    const earlier: SupplyDate[] = [];
    for (const [i, lot] of this.due.entries()) {
      if (!lot) continue;
      const twh = lot.solar + lot.wind + lot.offshore + lot.transmitted + lot.fusion + lot.geothermal
        + lot.thermal * gas + lot.coalPlant * coal;
      if (twh > 0) earlier.push({ age: i + 1, twh });
    }
    return earlier;
  }

  schedule(kind: BuildKind, quantity: number, years: number) {
    if (quantity === 0) return;
    if (!(quantity > 0 && years >= 1 && Number.isFinite(quantity + years))) throw new RangeError(`Invalid ${kind} project of ${quantity} over ${years}`);
    this.balance[kind] += quantity;
    for (const [age, value] of deliveryYears(quantity, years)) {
      (this.due[age - 1] ??= emptyProjects())[kind] += value;
    }
  }

  advance(): Quantities {
    const ready = this.due.shift() ?? emptyProjects();
    // Re-sum outstanding cohorts. Subtracting completed trillion-dollar
    // contracts from equally large balances would leave phantom orders.
    this.balance = emptyProjects();
    for (const batch of this.due) if (batch) {
      for (const k of assets) this.balance[k] += batch[k];
    }
    return ready;
  }

  /** Equivalent of an investment flow already in progress at the start. */
  inherit(annual: number, years: number, kind: BuildKind = 'structures') {
    for (let t = 1; t < years; t++) this.schedule(kind, annual * Math.min(1, years - t), t);
  }
}

/** Replace worn stock, allow for expected growth and target a desired
 * capital/output ratio at delivery. Do not place duplicate orders. */
export function buildingPlan(
  stock: number, pending: number, target: number, trend: number, delay: number, p: Params, wear = p.depreciation.structures,
) {
  const ongoing = stock * (wear + trend);
  // A stock pays for many years. Its owners value persistent utilization,
  // attenuating one-year interruptions over the capital recovery period.
  const recovery = p.requiredReturn + wear;
  const committed = pending - Math.max(0, delay - 1) * Math.max(0, ongoing);
  const adjustment = (target - stock - committed) * recovery;
  return Math.max(0, ongoing + adjustment);
}

export interface BookedProjects extends BuildLedger { connections: Bookings }

/** Fund new equipment and its firming cells as one contract. If it needs
 * a new power connection, equipment starts operating with the generation.
 * Hosts use the same cross-border connection date as the importers. */
export function commitProjects(
  queue: Projects, paid: Quantities, factor: number, links: LineOrder[],
  connection: Connections, cellsPerTwh: number, p: Params,
  traceStorage?: (gwh: number, delay: number) => void,
  traceMine?: (capacity: number, delay: number) => void,
): BookedProjects {
  const pending = { ...queue.pending };
  const time = (k: BuildKind) => leadTime(k, factor, p);
  const energy = ['solar', 'wind', 'offshore', 'thermal', 'coalPlant', 'transmitted', 'fusion', 'geothermal'] as const;
  const previous = queue.pendingPower(connection.gas, connection.coal);
  const current: SupplyDate[] = [];
  let replacement = paid.storage;
  const connect = (k: typeof energy[number], quantity: number, delay: number, variableTwh: number) => {
    queue.schedule(k, quantity, delay);
    if (variableTwh > 0) {
      const storage = variableTwh * cellsPerTwh;
      queue.schedule('storage', storage, delay);
      traceStorage?.(storage, delay);
      replacement -= storage;
    }
    for (const [age, twh] of deliveryYears(quantity, delay)) current.push({ age, twh });
  };
  for (const k of energy) {
    if (paid[k] === 0 || k === 'transmitted') continue;
    const needsCells = k === 'solar' || k === 'wind' || k === 'offshore';
    const delay = needsCells ? Math.max(time(k), time('storage')) : time(k);
    connect(k, paid[k], delay, needsCells ? paid[k] : 0);
  }
  for (const { route, delivered, years } of links) connect('transmitted', delivered, years, delivered * route.sent);
  if (replacement < -1e-8 * Math.max(1, paid.storage)) throw new Error('Storage missing from power contract');
  const factory = { robots: time('robots'), compute: time('compute'), food: time('food'), mines: time('mines'), lithium: time('lithium') };
  const connections = bookPower(connection, previous, current, factory,
    (k, share, age) => {
      queue.schedule(k, paid[k] * share, age);
      if (k === 'mines') traceMine?.(paid.mines * share, age);
    });
  const robotLead = factory.robots + connections.robots.wait;
  queue.schedule('storage', Math.max(0, replacement), time('storage'));
  traceStorage?.(Math.max(0, replacement), time('storage'));
  for (const k of fuels) queue.schedule(k, paid[k], time(k));
  queue.schedule('retrofit', paid.retrofit, time('retrofit'));
  queue.schedule('structures', paid.structures, time('structures'));
  return { pending, paid, completed: queue.advance(), timeFactor: factor, robotLead, connections };
}

