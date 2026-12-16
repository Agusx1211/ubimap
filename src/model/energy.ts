import type { Params } from './params';
import { bidPrice } from './bid-price';

export type DispatchRegime = 'unconstrained' | 'machine_curtailment' | 'industrial_curtailment' | 'essential_shortfall';

export interface PowerDemand {
  homes: number;
  production: number;
  robots: number;
  compute: number;
  robotBuilding: number;
  infrastructure: number;
  syntheticFood: number;
  mining: number;
}

/** One set of buyers with different values for a scarce MWh. Revenue
 * is the sector's prospective annual receipts at full utilization. */
export interface Load { twh: number; revenue: number }
export interface PowerOrders {
  homes: number;
  robots: number;
  productionAt: (u: number) => number;
  industryRevenue: number;
  outputAt: (u: number, twh: number) => number;
  compute: Load;
  food: Load;
  primary: Load;
  expansion: Load;
  lithium: Load;
  recycling: Load;
  robotBuilding: number;
  infrastructure: number;
  essentialHomes: number;
  essentialIndustry: number;
}

/** Construct the demand curve once. A factory needs power both for
 * motors and for processing what they make. Within each use, the fraction
 * who will pay a shadow price p is v/(v+p) where v is gross economic
 * value per TWh. The same opportunity-cost curve governs connections.
 * Equal valuations reproduce pro-rata curtailment. A high metal price
 * can keep a smelter running even if other users sell back their hours.
 *
 * The shadow price distributes physically scarce hours. Cash fuel bills,
 * import royalties and actual capital purchases are recorded separately. */
export function powerMarket(q: PowerOrders) {
  const { homes, productionAt, robots, robotBuilding, infrastructure } = q;
  const building = robotBuilding + infrastructure;
  const basic = productionAt(0);
  const productionFull = productionAt(1);
  const priorityHomes = Math.min(q.essentialHomes, homes);
  const priorityIndustry = Math.min(q.essentialIndustry, basic);
  const firm = building + priorityHomes + priorityIndustry;
  const other = q.compute.twh + q.food.twh + q.primary.twh + q.expansion.twh + q.lithium.twh + q.recycling.twh;
  const wanted = homes + building + productionFull + robots + other;
  const industrial = q.industryRevenue / (productionFull + robots);
  const quote = (load: Load) => load.twh > 0 && load.revenue > 0 ? load.revenue / load.twh : industrial;
  const compute = quote(q.compute), food = quote(q.food), primary = quote(q.primary);
  const expansion = quote(q.expansion), lithium = quote(q.lithium), recycling = quote(q.recycling);
  const hours = (price: number, value: number) => value / (price + value);
  const variable = (load: Load, price: number, value: number) => load.twh * hours(price, value);
  const service = (u: number) => priorityIndustry + (productionFull - priorityIndustry) * u;

  // A provisional metal bid changes the shadow price for all buyers.
  // The available TWh and the priority loads stay fixed across bids.
  const dispatch = (capacity: number, metalBid = 1) => {
    if (building > capacity + 1e-8 * Math.max(1, capacity)) throw new RangeError('Factory deliveries exceed the power reserved for them');
    const regime: DispatchRegime = wanted <= capacity + 1e-10 ? 'unconstrained'
      : capacity < firm - 1e-9 ? 'essential_shortfall'
      : capacity < building + homes + basic ? 'industrial_curtailment' : 'machine_curtailment';
    const shortfall = Math.max(0, firm - capacity);
    const protectedShare = firm > building ? Math.max(0, 1 - shortfall / (firm - building)) : 1;
    const available = capacity - firm;
    const excess = (price: number) => {
      const u = hours(price, industrial);
      return (homes - priorityHomes + robots) * u + Math.min(productionAt(u), service(u)) - priorityIndustry +
        variable(q.compute, price, compute) + variable(q.food, price, food) +
        variable(q.primary, price, primary * metalBid) + variable(q.expansion, price, expansion * metalBid) +
        variable(q.lithium, price, lithium) + variable(q.recycling, price, recycling * metalBid) - available;
    };
    const price = regime === 'unconstrained' ? 0 : available <= 1e-10 ? Infinity :
      bidPrice(excess, industrial * (wanted - capacity) / available, Math.min(available, wanted - capacity));
    const utilisation = hours(price, industrial);
    const fullProduction = productionAt(utilisation);
    const output = Math.min(fullProduction, service(utilisation) * protectedShare);
    const industry = q.outputAt(utilisation, output);
    const powered = {
      compute: hours(price, compute), food: hours(price, food), primary: hours(price, primary * metalBid),
      expansion: hours(price, expansion * metalBid), lithium: hours(price, lithium), recycling: hours(price, recycling * metalBid),
    };
    const demand: PowerDemand = {
      homes: priorityHomes * protectedShare + (homes - priorityHomes) * utilisation,
      production: output, robotBuilding, infrastructure,
      compute: q.compute.twh * powered.compute, robots: robots * utilisation,
      syntheticFood: q.food.twh * powered.food,
      mining: q.primary.twh * powered.primary + q.expansion.twh * powered.expansion + q.lithium.twh * powered.lithium + q.recycling.twh * powered.recycling,
    };
    const total = Object.values(demand).reduce((a, b) => a + b, 0);
    return { regime, utilisation, industry, powered, demand, total, wanted, shortfall, unserved: Math.max(0, wanted - total) };
  };
  return { wanted, firm, dispatch };
}

/** Losses on the part of each day's energy shifted through batteries. */
export function storageOverbuild(p: Params): number {
  return 1 + (p.storage.hours / 24) * (1 / p.storage.roundTrip - 1);
}

/** One TWh/year is an average flow of 1,000 / 8,760 GW. */
export const storageGwhPerTwh = (p: Params) => (1000 * p.storage.hours) / 8760;
