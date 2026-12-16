import { defaultShare, isListingBasis, type ListingRule } from '../model/listings';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { DATA_DIR } from '../data/load';
import type { Dataset } from '../data/validate';
import { buildInputs, makeParams, simulate, type GeoPoint, type Pace, type Toggles } from '../model';
import { ratePlan, type RatePlan } from '../model/borrowing';
import { FOOD_EFFICIENCY, foodTechnology } from '../model/food-plants';
import { FIRST_YEAR, LAST_YEAR } from '../model/horizon';

export function options(command: 'run' | 'trace') {
  const { values } = parseArgs({
    options: {
      pace: { type: 'string', default: 'base' },
      year: { type: 'string' },
      fusion: { type: 'boolean' },
      calories: { type: 'boolean' },
      'food-efficiency': { type: 'string' },
      life: { type: 'boolean' },
      pool: { type: 'boolean' },
      'ai-premium': { type: 'boolean' },
      'early-robots': { type: 'boolean' },
      country: { type: 'string' },
      investment: { type: 'string' },
      entry: { type: 'string', default: 'investment' },
      entrants: { type: 'string' },
      rates: { type: 'string' },
      shock: { type: 'string' },
      csv: { type: 'boolean' },
    },
  });
  const unavailable = command === 'run' ? ['country', 'investment', 'csv'] : ['early-robots'];
  for (const option of unavailable) {
    if (Object.hasOwn(values, option)) throw new Error(`--${option} does not apply to model:${command}`);
  }
  const basis = values.entry;
  if (!isListingBasis(basis)) throw new RangeError('Choose --entry investment, profits or steady');
  if (basis === 'steady' && values.entrants !== undefined) throw new RangeError('The historical pace uses a fixed rate');
  const share = Number(values.entrants ?? defaultShare(basis));
  if (!Number.isInteger(share) || share < 0 || share > 100) throw new RangeError('Choose a whole number from 0 to 100 for --entrants');
  const entry: ListingRule = { listingBasis: basis, entrantShare: share / 100 };
  const country = String(values.country ?? 'USA').toUpperCase();
  const investment = Number(values.investment ?? 100_000);
  const year = values.year === undefined && command === 'trace' ? undefined : Number(values.year ?? 2036);
  if (year !== undefined && (!Number.isInteger(year) || year < FIRST_YEAR || year > LAST_YEAR)) {
    throw new RangeError(`Choose a year from ${FIRST_YEAR} to ${LAST_YEAR}`);
  }
  if (!(Number.isFinite(investment) && investment >= 0)) throw new RangeError('Choose a nonnegative investment in 2026 USD');
  const efficiency = Number(values['food-efficiency'] ?? FOOD_EFFICIENCY * 100) / 100;
  if (!(efficiency > 0 && efficiency <= 1)) throw new RangeError('Choose a food efficiency above 0 and at most 100');
  const toggles: Toggles = {
    fusion: !!values.fusion, energyToCalories: !!values.calories || values['food-efficiency'] !== undefined, lifeExtension: !!values.life,
    blocPooling: !!values.pool, earlyRobots: !!values['early-robots'], aiPremium: !!values['ai-premium'],
  };
  const rates = ratePlan(Number(values.rates), Number(values.shock ?? 2031));
  if ((values.rates || values.shock) && rates.mode === 'neutral') {
    throw new Error('Use --rates 1979, 2000, 2007 or 2022 and optionally --shock 2027–2100');
  }
  return { entry, pace: values.pace as Pace, rates, toggles, efficiency, year, country, investment, csv: !!values.csv };
}

export function runScenario(pace: Pace, toggles: Toggles, rates: RatePlan = { mode: 'neutral' }, efficiency = FOOD_EFFICIENCY, entry?: ListingRule) {
  const dataset = JSON.parse(readFileSync(join(DATA_DIR, 'build/dataset.json'), 'utf8')) as Dataset & { geo: Record<string, GeoPoint> };
  const params = makeParams(pace, toggles, { rates });
  if (entry) params.equity = { ...params.equity, ...entry };
  const food = foodTechnology(efficiency);
  params.foodKwhPerDollar = food.kwh;
  params.processing = { ...params.processing, foodCapital: food.capital };
  return simulate(buildInputs(dataset, dataset.geo, params), params);
}
