import { bidPrice } from './bid-price';
import { orePurchases, oreSales, type OreDemand } from './materials';
import type { Params } from './params';
import type { seasonalSupply } from './seasonal';

type Season = ReturnType<typeof seasonalSupply>;
type RegionalSupply = { primary: number; expansion: number; recycling: number };

/** After mines schedule their shifts, power buyers can still revise bids.
 * The current grid, thermal contracts, warehouse stocks and processing
 * capacity are known. Renew the previous order book at the quoted price
 * and clear that market together with the day/night electricity auctions.
 * Today's investment, wages and final spot prices are not yet observable.
 * Relative prices by metal come from the last close throughout this call. */
export function minePower(
  seasons: Season[], fuel: number[], offers: RegionalSupply[], forecast: OreDemand, last: number,
  initial: number, p: Pick<Params, 'demandElasticity' | 'metalStockDays'>, opening = false,
) {
  const schedules = seasons.map((s, i) => s.schedule(fuel[i]!));
  let guaranteed = 0;
  const exposed: ((multiple: number) => number)[] = [];
  for (let i = 0; i < offers.length; i++) {
    const { primary, expansion, recycling } = offers[i]!;
    if (primary + expansion + recycling === 0) continue;
    const schedule = schedules[i]!;
    const quote = (multiple: number) => {
      const blocks = schedule.bid(multiple);
      let supply = 0;
      for (let j = 0; j < blocks.length; j++) {
        const { powered } = blocks[j]!;
        supply += schedule.blocks[j]!.weight * (primary * powered.primary +
          expansion * powered.expansion + recycling * powered.recycling);
      }
      return supply;
    };
    if (schedule.blocks.every((b) => !b.flexible)) guaranteed += quote(1);
    else exposed.push(quote);
  }
  const production = (price: number) => {
    let output = guaranteed;
    for (const quote of exposed) output += quote(price / last);
    return output;
  };
  const demand = (price: number) => orePurchases(forecast, price, p.demandElasticity.mineral);
  const sales = (price: number) => oreSales(forecast, production(price), price, p.metalStockDays);
  // Opening volumes and power use are observed and calibrate the order
  // book itself. In later years high bids can buy hours from other users.
  const price = opening ? 1 : bidPrice((v) => demand(v) - sales(v), initial, demand(initial));
  const energyUse = seasons.map((s, i) => s.settle(schedules[i]!, price / last));
  return { energyUse, price };
}
