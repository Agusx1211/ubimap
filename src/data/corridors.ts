import grid from '../../data/trade/corridors.json';
import { ISO3_LIST } from './countries';

const pairs: Record<string, number[]> = grid.pairs;
const key = (a: string, b: string) => a < b ? a + b : b + a;

export function corridor(a: string, b: string) {
  const pair = pairs[key(a, b)];
  return pair && { landKm: pair[0]!, seaKm: pair[1]! };
}

export function checkCorridors() {
  for (const [i, a] of ISO3_LIST.entries()) for (const b of ISO3_LIST.slice(i + 1)) {
    const route = corridor(a, b);
    if (!route || !(route.landKm >= 0 && route.seaKm >= 0 && route.landKm + route.seaKm > 0)) {
      throw new Error(`Invalid interconnection distances for ${a} and ${b}`);
    }
  }
}
