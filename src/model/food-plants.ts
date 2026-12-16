import { clearFood, foodQuantity, type FoodBid } from './food-demand';
import { MIN_GENERAL_BUDGET_SHARE } from './consumption';

/** A unit of the opening farm commodity corresponds to about 900 kcal
 * reaching retail. Scale the output per unit of equipment and per kWh
 * together. These numbers describe a hypothetical bulk commodity. */
export const FOOD_ENERGY = 900 / 860;
export const FOOD_EFFICIENCY = 0.1;
export const FOOD_CAPITAL = 6.1;

export function foodTechnology(efficiency: number) {
  if (!(efficiency > 0 && efficiency <= 1)) throw new RangeError('Invalid food plant efficiency');
  return { kwh: FOOD_ENERGY / efficiency, capital: FOOD_CAPITAL * (FOOD_EFFICIENCY / efficiency) };
}

export interface PlantCost {
  /** Annual cost of equipment and electricity per unit of food. */
  equipment: number;
  power: number;
}
export interface PlantSite extends PlantCost {
  /** Maximum affordable volume if all credit went here, including power. */
  affordable: number;
}
export interface FoodProject extends PlantCost {
  /** Expected clearing price before any of this year's new plants. */
  first: number;
  /** Capacity sought before allocating credit among projects. */
  order: number;
}

export interface FoodOutlook {
  bids: FoodBid[];
  income: number[];
  travel: number[];
  shelter: number;
  harvest: number;
  elasticity: number;
  committed: number;
  prior: number;
}

/** Demand left for all plants at one quote, after competing purchases
 * and farm output. At zero this is finite because consumption saturates. */
function residual(market: FoodOutlook, price: number) {
  const { bids, income, travel, shelter, harvest, elasticity } = market;
  const cap = 1 - MIN_GENERAL_BUDGET_SHARE - shelter;
  let demand = 0;
  for (let i = 0; i < bids.length; i++) {
    const q = foodQuantity(bids[i]!, price);
    const joint = price * q / income[i]! + travel[i]!;
    demand += joint <= cap ? q : q * cap / joint;
  }
  return demand - harvest * price ** elasticity;
}

/** Competing locations quote the same world buyers. At each cost,
 * subtract what farms, existing plants and less costly proposals can
 * already supply. The credit and power auctions can reduce an order
 * further. This is a forecast, with no access to future realizations. */
export function foodProjects(market: FoodOutlook, sites: PlantSite[], enabled: boolean): FoodProject[] {
  const { bids, income, travel, shelter, harvest, elasticity, committed, prior } = market;
  // Backlogged projects cannot be forced to operate at a loss. If they
  // already exceed demand even at zero, no new investment has a buyer.
  const first = committed > 0 && committed >= residual(market, 0) ? 0
    : clearFood(bids, income, travel, shelter, harvest, elasticity, committed, prior);
  const projects = sites.map(({ equipment, power }) => ({ equipment, power, first, order: 0 }));
  if (enabled && first > 0) {
    const allocations = clearPlants(market, sites.map(s => ({ cost: s.equipment + s.power, capacity: s.affordable })));
    allocations.forEach((v, i) => { projects[i]!.order = v; });
  }
  return projects;
}

/** Select the cheapest offers first. For installed plants only the power
 * bill competes with the farm price. Any capacity left idle releases its
 * electricity for other uses before seasonal dispatch. New capacity must
 * also earn back its initial investment. */
export function clearPlants(market: FoodOutlook, offers: { cost: number; capacity: number }[]) {
  const orders = offers.map(() => 0);
  const schedule = offers.map(({ cost, capacity }, i) => ({ i, cost, quantity: capacity }))
    .filter(x => x.quantity > 0).sort((a, b) => a.cost - b.cost);
  let promised = market.committed;
  for (let j = 0; j < schedule.length;) {
    const cost = schedule[j]!.cost;
    if (!(Number.isFinite(cost) && cost >= 0)) throw new RangeError('Check food production cost');
    const available = residual(market, cost) - promised;
    if (available <= 0) break;
    let end = j, room = 0;
    while (end < schedule.length && schedule[end]!.cost === cost) room += schedule[end++]!.quantity;
    // Equal-cost suppliers receive the same fraction of their bid.
    const filled = Math.min(1, available / room);
    for (; j < end; j++) {
      const q = schedule[j]!;
      orders[q.i] = q.quantity * filled;
    }
    promised += room * filled;
  }
  return orders;
}
