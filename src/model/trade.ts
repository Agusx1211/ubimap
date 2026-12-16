/**
 * Power contracts are observed in the simulation. Farm income can travel
 * in both directions. Other sectors estimate routes for their net positions
 * from the partner records and geography.
 */
import { distanceKm, fitFlows } from './flow-fit';
import { farmProfile } from '../data/food-trade';
import { tradeAffinity } from '../data/partners';
import { GOODS, type CountryInput, type CountryYear, type Good, type ProjectionView } from './types';

export type TradeGood = Good | 'capital';
export const TRADE_GOODS: readonly TradeGood[] = [...GOODS, 'capital'];

export interface Flow {
  from: string;
  to: string;
  good: TradeGood;
  /** Nominal value, units of general output. */
  value: number;
}

/** How fast trade falls with distance, per good. 0 = distance does not matter. */
const DISTANCE_DECAY: Record<TradeGood, number> = {
  general: 0.65,
  hardware: 0.5,
  power: 1.5,
  food: 1,
  fuel: 0.6,
  mineral: 0.6,
  experience: 1.2,
  ai: 0,
  capital: 0,
};

export { distanceKm, fitFlows } from './flow-fit';

export function bilateralFlows(result: ProjectionView, yearIndex: number): Flow[] {
  const inputs = result.inputs;
  const rows = inputs.map((c) => result.countries[c.iso3]![yearIndex]!);
  const flows: Flow[] = [];
  for (const good of TRADE_GOODS) {
    if (good === 'power') {
      rows.forEach((row, i) => {
        for (const line of row.energy.links) if (line.royalty > 0) {
          flows.push({ from: line.from, to: inputs[i]!.iso3, good, value: line.royalty });
        }
      });
      continue;
    }
    if (good === 'food') {
      const price = result.world[yearIndex]!.prices.food;
      const sold = rows.map(r => price * (r.food.production - r.food.home));
      const bought = rows.map(r => price * (r.food.quantity - r.food.home));
      const persistence = 0.5 ** (yearIndex / 20);
      // Start from measured sourcing patterns wherever available. Let
      // them fade towards gravity on the same horizon as goods trade.
      const matrix = fitFlows(sold, bought, (i, j) => {
        if (i === j) return 0;
        const from = inputs[i]!, to = inputs[j]!;
        const pair = farmProfile(from.iso3)?.partners[to.iso3];
        const affinity = pair ? pair ** persistence : tradeAffinity(from.iso3, to.iso3, yearIndex);
        return affinity / (distanceKm(from, to) + 500);
      });
      matrix.forEach((row, i) => row.forEach((value, j) => {
        if (value > 0) flows.push({ from: inputs[i]!.iso3, to: inputs[j]!.iso3, good, value });
      }));
      continue;
    }
    const net = rows.map((r) => (good === 'capital' ? r.foreignIncome : r.netExports[good]));
    const sellers: number[] = [];
    const buyers: number[] = [];
    net.forEach((x, i) => (x > 0 ? sellers : x < 0 ? buyers : []).push(i));
    const decay = DISTANCE_DECAY[good];
    const matrix = fitFlows(
      sellers.map((i) => net[i] as number),
      buyers.map((j) => -(net[j] as number)),
      (si, bj) => {
        if (decay === 0) return 1;
        const from = inputs[sellers[si]!]!;
        const to = inputs[buyers[bj]!]!;
        const affinity = good === 'experience' ? 1 : tradeAffinity(from.iso3, to.iso3, yearIndex);
        return Math.pow(distanceKm(from, to) + 500, -decay) * affinity;
      },
    );
    matrix.forEach((row, si) =>
      row.forEach((value, bj) => {
        if (value > 0) flows.push({ from: (inputs[sellers[si] as number] as CountryInput).iso3, to: (inputs[buyers[bj] as number] as CountryInput).iso3, good, value });
      }),
    );
  }
  return flows;
}
