import { allocateFuel } from './fuel-allocation';
export { allocateFuel } from './fuel-allocation';
import { fuels, perFuel, fuelTotal, fuelPrices, type Fuel, type ByFuel } from '../data/fuels';
import type { CountryInput } from './types';
import type { Commissioning } from './inherited';
import { capitalDelay, leadTime, type Quantities } from './construction';
import type { Params } from './params';

const total = (xs: number[]) => xs.reduce((s, n) => s + n, 0);
const aggregate = (xs: ByFuel[]) => perFuel((k) => xs.reduce((s, row) => s + row[k], 0));
const value = (xs: ByFuel, prices: ByFuel) => xs.oil * prices.oil + xs.gas * prices.gas + xs.coal * prices.coal;

/** Useful energy, net of the fuel sector's own consumption, in TWh of
 * electricity-equivalent services. Each fuel has its own conversion factor
 * to reconcile production and demand within the 102-country sample. */
export interface Field {
  capacity: number;
  reserves: number;
  resources: number;
}
export interface FuelBalance extends Field {
  plant: number;
  extracted: number;
  used: number;
  revenue: number;
  purchases: number;
}
export interface FuelMarket extends FuelBalance {
  requested: number;
  available: number;
  /** Dollars per MWh of useful output at the plant gate. */
  usdPerMwh: number;
  price: number;
}

export function openingFuels(inputs: CountryInput[]) {
  // Users keep their observed fuel mix. Allocate the matched physical
  // production of each fuel in proportion to measured national output.
  // Analytical toy countries use a single generic gas market.
  const plants = inputs.map((c) => {
    const mix = perFuel((k) => c.deposits?.[k].consumption ?? 0);
    if (!fuelTotal(mix)) mix.gas = 1;
    return perFuel((k) => mix[k] * (c.energyTwh - c.cleanEnergyTwh) / fuelTotal(mix));
  });
  const demand = aggregate(plants);
  const receipts = inputs.map((c) => perFuel((k) =>
    c.deposits ? c.deposits[k].production * fuelPrices[k] * 1e9 : k === 'gas' ? c.base.fuel : 0));
  const sales = aggregate(receipts);
  const prices = perFuel((k) => demand[k] ? sales[k] / demand[k] : 0);
  const fields = inputs.map((c, i) => perFuel((k): Field => {
    if (!c.deposits) {
      const capacity = prices[k] > 0 ? receipts[i]![k] / prices[k] : 0;
      return { capacity, reserves: capacity * 207714 / 4273.2, resources: capacity * 656326 / 4273.2 };
    }
    const ratio = prices[k] > 0 ? 1e9 * fuelPrices[k] / prices[k] : 0;
    const row = c.deposits[k];
    return { capacity: ratio * row.production, reserves: ratio * row.reserves, resources: ratio * row.resources };
  }));
  const direct = inputs.map((c, i) => perFuel((k) =>
    c.deposits ? Math.max(0, plants[i]![k] - c.deposits[k].electricityTwh) : 0));
  return { fields, plants, direct, basePlants: plants, prices, sales, demand, baseUse: plants.map((x) => value(x, prices)) };
}

export type FuelSystem = ReturnType<typeof openingFuels>;

/** One market for each fuel. When production exceeds orders the marginal
 * site idles. When buyers are rationed their bids raise prices, but a
 * higher clearing price alone cannot create a single additional TWh. */
export function extractFuels(system: FuelSystem, requested: number[], p: Params, required?: number[]) {
  const { fields, plants, prices, sales } = system;
  const output = fields.map((x) => perFuel((k) => Math.min(x[k].reserves, x[k].capacity)));
  const available = aggregate(output);
  const use = allocateFuel(plants, requested, available, required);
  const delivered = aggregate(use);
  const wanted = aggregate(plants.map((x, i) => {
    const fraction = fuelTotal(x) ? Math.min(1, requested[i]! / fuelTotal(x)) : 0;
    return perFuel((k) => x[k] * fraction);
  }));
  const index = perFuel((k) => {
    if (!available[k]) return wanted[k] ? 1 : 0;
    const load = delivered[k] / available[k];
    return Math.max(wanted[k] / available[k] > 1 ? wanted[k] / available[k] : 0, load ** (1 / p.supplyElasticity.fuel));
  });
  const rate = perFuel((k) => index[k] * prices[k]);
  const country = fields.map((x, i) => perFuel((k): FuelBalance => {
    const extracted = available[k] ? output[i]![k] * (delivered[k] / available[k]) : 0;
    const used = use[i]![k];
    return { ...x[k], plant: plants[i]![k], extracted, used, revenue: extracted * rate[k], purchases: used * rate[k] };
  }));
  const market = perFuel((k): FuelMarket => {
    const sum = (key: keyof FuelBalance) => country.reduce((n, r) => n + r[k][key], 0);
    return {
      capacity: sum('capacity'), plant: sum('plant'), reserves: sum('reserves'), resources: sum('resources'),
      extracted: sum('extracted'), used: sum('used'), revenue: sum('revenue'), purchases: sum('purchases'),
      requested: wanted[k], available: available[k], usdPerMwh: rate[k] / 1e6, price: index[k],
    };
  });
  const price = fuelTotal(sales) ? value(sales, index) / fuelTotal(sales) : 0;
  // Cash settles at each fuel’s own price. Dividing by a composite
  // index and multiplying back can distort a small net trade position.
  const receipts = country.map((x) => x.oil.revenue + x.gas.revenue + x.coal.revenue);
  const purchases = country.map((x) => x.oil.purchases + x.gas.purchases + x.coal.purchases);
  return { country, market, price, receipts, purchases, used: use.map(fuelTotal), available: fuelTotal(available) };
}
export type FuelRun = ReturnType<typeof extractFuels>;

/** Upstream projects are measured in constant-cost equipment dollars.
 * Work on an existing field taps proved reserves. Development beyond a
 * normal field lifetime converts a finite quantity of additional resources
 * to reserves. A depleted resource cannot be spent twice. */
export function develop(field: Field, k: Fuel, spent: number, p: Params): Field {
  const { decline, cost, exploration } = p.upstream;
  const units = spent / cost[k];
  const ordinary = Math.min(units, Math.max(0, field.reserves * decline[k] - field.capacity));
  const discovery = Math.min(field.resources, (units - ordinary) / (exploration * decline[k]));
  // Once discovery is exhausted, operators can still drill faster into the
  // remaining reserves. Equipment may be stranded after the last withdrawal.
  const added = units - discovery * decline[k] * (exploration - 1);
  return { capacity: field.capacity + added, reserves: field.reserves + discovery, resources: field.resources - discovery };
}

function remaining(field: FuelBalance, k: Fuel, p: Params) {
  return { capacity: field.capacity * (1 - p.upstream.decline[k]), resources: field.resources,
    reserves: Math.max(0, field.reserves - field.extracted) };
}

export function closeFuels(run: FuelRun, delivered: Quantities[], inherited: Commissioning[], p: Params) {
  const fields = run.country.map((x, i) => perFuel((k) => develop(remaining(x[k], k, p), k, delivered[i]![k], p)));
  const plants = run.country.map((x, i) => perFuel((k) => x[k].plant * (1 - p.energyWear) +
    newBurners(k, delivered[i]!, inherited[i]!)));
  return { fields, plants };
}

export function initialDrilling(fields: ByFuel<Field>, p: Params) {
  return perFuel((k) => fields[k].capacity * p.upstream.decline[k] * p.upstream.cost[k]);
}


function newBurners(k: Fuel, built: Quantities, inherited: Commissioning) {
  return k === 'gas' ? built.thermal + inherited.thermal :
    k === 'coal' ? built.coalPlant + inherited.coalPlant : 0;
}

/** Carrier-specific expansion bids. Buyers can only connect new thermal
 * generation against wells and mines already financed. Their unmet requests inform
 * next year's exploration offers. All output still needs physical delivery.
 * Existing oil equipment can be maintained as long as it has customers. */
export function planFields(
  system: FuelSystem, run: FuelRun, pending: Readonly<Quantities>[], inherited: Commissioning[], sought: ByFuel,
  factors: number[], hurdles: number[], equipmentCost: number[], p: Params,
) {
  const { decline, cost, exploration } = p.upstream;
  const wear = 1 - p.energyWear;
  const pipeline = run.country.map((row, i) => perFuel((k) =>
    develop(remaining(row[k], k, p), k, pending[i]![k], p)));
  const totalPlant = perFuel((k) => run.market[k].plant * wear +
    total(pending.map((x, i) => newBurners(k, x, inherited[i]!))));
  const potential = perFuel((k) => total(pipeline.map((x) => Math.min(x[k].reserves, x[k].capacity))));
  const thermalRoom = perFuel((k) => k === 'oil' ? 0 : Math.max(0, potential[k] - totalPlant[k]));
  const guaranteed = perFuel((k) => {
    const supply = total(run.country.map((r) => {
      const field = remaining(r[k], k, p);
      return Math.min(field.capacity, field.reserves);
    }));
    const capacity = totalPlant[k] + thermalRoom[k];
    return capacity ? Math.min(1, supply / capacity) : 1;
  });
  const expected = perFuel((k) => totalPlant[k] ? Math.min(1, potential[k] / totalPlant[k]) : 1);
  const firm = run.country.map((r) => fuelTotal(perFuel((k) => r[k].plant * wear * guaranteed[k])));
  const planned = run.country.map((r, i) => fuelTotal(perFuel((k) =>
    (r[k].plant * wear + newBurners(k, pending[i]!, inherited[i]!)) * expected[k])));

  const proposals = run.country.map(() => perFuel(() => ({ order: 0, first: 0, cost: 0 })));
  for (const k of fuels) {
    const m = run.market[k];
    if (!m.capacity && !m.reserves && !m.resources) continue;
    const users = Math.min(m.plant, Math.max(m.used, m.requested)) * wear;
    const use = users + totalPlant[k] - m.plant * wear + sought[k];
    const candidates = pipeline.map((x, i) => {
      const field = x[k];
      const years = leadTime(k, factors[i]!, p);
      const survive = Math.max(0, field.capacity - run.country[i]![k].capacity *
        ((1 - decline[k]) - (1 - decline[k]) ** years));
      const working = Math.min(survive, field.reserves);
      const routine = Math.max(0, field.reserves * decline[k] - working);
      const newSites = field.resources * decline[k];
      const fraction = working > 0 ? Math.max(0, 1 - field.reserves * decline[k] / working) : routine ? 0 : 1;
      const drilling = cost[k] * (1 + (newSites > 0 ? fraction * (exploration - 1) : 0));
      const annual = (hurdles[i]! + decline[k]) * equipmentCost[i]! * capitalDelay(years, hurdles[i]!);
      const hurdle = annual * drilling;
      // Producers that have already built the distribution network have
      // lower costs. Unworked resources still compete at exploration cost.
      const offer = Math.max(system.prices[k], m.usdPerMwh * 1e6);
      const activity = working + routine + newSites / exploration;
      const score = activity * Math.max(0, offer / hurdle - 1);
      return { score, working, annual, offer, drilling, routine, newSites, remaining: field.reserves + field.resources };
    });
    const wanted = Math.max(0, use - total(candidates.map((q) => q.working)));
    const weights = total(candidates.map((q) => q.score));
    if (!(wanted > 0 && weights > 0)) continue;
    for (let i = 0; i < candidates.length; i++) {
      const q = candidates[i]!;
      const amount = Math.min(wanted * q.score / weights, Math.max(0, q.remaining - q.working));
      const frontier = Math.min(q.newSites, Math.max(0, amount - q.routine));
      const bill = cost[k] * (amount + frontier * (exploration - 1));
      const value = q.offer * amount;
      proposals[i]![k] = { order: value > q.annual * bill ? bill : 0,
        first: bill > 0 ? value / bill : 0, cost: q.annual };
    }
  }
  // A lasting new connection must cover the cost of replacing a
  // declining well or mine even when spare fuel is cheap today.
  const offered = perFuel((k) => Math.max(run.market[k].usdPerMwh / 1000, (p.requiredReturn + decline[k]) * cost[k] / 1e9));
  return { firm, planned, thermalRoom, proposals, offered, expected };
}


/** A generator can displace electricity made by burning fuel. It cannot
 * instantly replace the heaters and engines burning fuels directly.
 * These retire with capital turnover. As fuel orders shrink, marginal
 * savings fall along the supply curve until no further swap pays. */
export function replacementDemand(system: FuelSystem, run: FuelRun, t: number, p: Params) {
  const survival = (1 - p.energyWear) ** t;
  const eligible = run.country.map((row, i) => perFuel((k) =>
    row[k].plant > 0 ? row[k].used * Math.max(0, 1 - system.direct[i]![k] * survival / row[k].plant) : 0));
  return (i: number, cost: number) => {
    let desired = 0;
    for (const k of fuels) {
      const rate = run.market[k].usdPerMwh / 1000;
      if (rate > cost) desired += eligible[i]![k] * (1 - (cost / rate) ** p.supplyElasticity.fuel);
    }
    return desired;
  };
}
