import profile from '../../data/benchmarks/food.json';
import { ISO3_LIST } from './countries';

interface Observation { year: number; value: number }
export interface FoodSource {
  calories: Observation | null;
  protein: Observation | null;
  basket: Observation | null;
  spending: Observation | null;
  margin: { farm: number; source: string; year: number } | null;
}

const rows: Record<string, FoodSource> = profile.country;
export const foodEvidence = profile.validation;
export const foodFit = profile.fitted;
export const openingPrice = profile.cpi;
export function foodSource(iso: string): FoodSource {
  return rows[iso] ?? { calories: null, protein: null, spending: null, basket: null, margin: null };
}

export function farmEstimate(spending: number) {
  const { slope, intercept } = profile.imputation;
  return 1 / (1 + Math.exp(-intercept - slope * Math.log(spending)));
}

export function checkFood() {
  let cost = 0, calories = 0;
  for (const iso of ISO3_LIST) {
    const row = rows[iso];
    if (!row) throw new RangeError('Missing food benchmark for ' + iso);
    if (row.margin && !(row.margin.farm > 0 && row.margin.farm < 1)) throw new RangeError('Check farm share for ' + iso);
    for (const obs of [row.protein, row.calories, row.basket, row.spending]) {
      if (obs && !(obs.value > 0 && obs.year >= 2010 && obs.year <= 2024)) throw new RangeError('Check food data for ' + iso);
    }
    if (row.basket) cost++;
    if (row.calories && row.protein) calories++;
  }
  if (calories < 100 || cost < 90 || !(foodFit.volume > 0 && foodFit.volume < 1)) {
    throw new RangeError('Food demand calibration has insufficient coverage');
  }
}
