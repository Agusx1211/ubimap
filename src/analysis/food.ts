import { average } from './fit';

type Series = (number | null)[];
type Measure = 'calories' | 'protein';
interface National {
  calories: Series;
  protein: Series;
  spending: Series;
  basket: Series;
}
interface Margin { farm: number; source: string; year: number }
export interface FoodHistory {
  first: number;
  last: number;
  cpi: number;
  country: Record<string, National>;
  margins: Record<string, Margin>;
  overlap: number[][];
  world: { price: number[]; production: number[]; population: number[]; spending: number[] };
}

type Pair = { x: number; y: number };
const logChange = (a: number, b: number) => Math.log(b / a);
const curve = (x: number, scale: number) => x / (scale + x);
const fit = (obs: Pair[]) => {
  const num = obs.reduce((s, v) => s + v.y * v.x, 0), den = obs.reduce((s, v) => s + v.x * v.x, 0);
  if (!(num > 0 && den > 0)) throw new RangeError('Check food demand estimates');
  return num / den;
};
const absMean = (values: number[]) => 100 * average(values.map(Math.abs));
const score = (data: Pair[], elasticity: number) => ({
  observations: data.length, error: absMean(data.map((v) => v.y - elasticity * v.x)),
  unchanged: absMean(data.map((v) => v.y)),
});

/** Exclude the changeover between the historical and current FAO
 * balance-sheet series in 2009–10. Compare within-country changes. */
function supplyPairs(h: FoodHistory, periods: number[][], item: Measure, scale: number) {
  const obs: Pair[] = [];
  for (const c of Object.values(h.country)) {
    for (const period of periods) {
      const t = period[0]! - h.first, u = period[1]! - h.first;
      const before = c.spending[t], after = c.spending[u];
      const a = c[item][t], b = c[item][u];
      if (!a || !b || !before || !after) continue;
      obs.push({ x: logChange(curve(before, scale), curve(after, scale)), y: logChange(a, b) });
    }
  }
  return obs;
}

/** At world scale net trade cancels. The production index still
 * includes changes in stocks, losses and the mix of farm products.
 * The 27% farm share is the published 2015 food-at-home average.
 * This is a conditional volume check using observed price changes. */
const farmShare = 0.27;
function worldPairs(h: FoodHistory, start: number, end: number, span: number, scale: number) {
  const { price, production, population, spending } = h.world;
  const quantity = (t: number) => production[t]! / population[t]!;
  const consumer = (t: number) => spending[t]! / (1 + farmShare * (price[t]! / 100 - 1));
  const previous = (t: number) => spending[t]! / (1 + (spending[t]! / 4000) ** 0.85) * (price[t]! / 100) ** -0.4;
  const obs = [];
  for (let t = start - h.first; t + span <= end - h.first; t++) {
    const u = t + span;
    obs.push({
      x: logChange(curve(consumer(t), scale), curve(consumer(u), scale)),
      old: logChange(previous(t), previous(u)), y: logChange(quantity(t), quantity(u)),
    });
  }
  return obs;
}

export function fitFood(h: FoodHistory) {
  const dev = [[1990, 1995], [1995, 2000], [2000, 2005], [2005, 2009], [2010, 2015]];
  const fits = [500, 1000, 2000, 4000, 8000, 16_000, 32_000, 64_000, 128_000].map((scale) => {
    const estimate = (item: Measure) => {
      const obs = supplyPairs(h, dev, item, scale);
      const elasticity = fit(obs);
      return { elasticity, ...score(obs, elasticity) };
    };
    const calories = estimate('calories'), protein = estimate('protein');
    return { scale, calories, protein, loss: calories.error + protein.error };
  });
  const selected = fits.sort((a, b) => a.loss - b.loss)[0]!;
  const quantity = worldPairs(h, 1990, 2015, 5, selected.scale);
  const volume = fit(quantity);
  return { ...selected, volume, quantity: score(quantity, volume) };
}

function last(series: Series, start: number) {
  for (let t = series.length - 1; t >= 0; t--) {
    const value = series[t];
    if (value) return { year: start + t, value };
  }
  return null;
}

function farmRelationship(h: FoodHistory) {
  const obs = Object.entries(h.margins).flatMap(([iso, { farm }]) => {
    const spend = last(h.country[iso]!.spending, h.first);
    return spend ? [{ iso, farm, x: Math.log(spend.value), y: Math.log(farm / (1 - farm)) }] : [];
  });
  const estimate = (sample: typeof obs) => {
    const mx = average(sample.map((v) => v.x)), my = average(sample.map((v) => v.y));
    const a = average(sample.map((v) => (v.x - mx) * (v.y - my))) / average(sample.map((v) => (v.x - mx) ** 2));
    return { slope: a, intercept: my - a * mx };
  };
  const error = absMean(obs.map(({ iso, x, farm }) => {
    const model = estimate(obs.filter((v) => v.iso !== iso));
    return farm - 1 / (1 + Math.exp(-model.intercept - model.slope * x));
  }));
  return {
    ...estimate(obs), cases: obs.length, error, constant: absMean(obs.map((v) => v.farm - farmShare)),
    sameYear: {
      cases: h.overlap.length, error: absMean(h.overlap.map((x) => x[0]! - x[1]!)),
      constant: absMean(h.overlap.map((x) => farmShare - x[1]!)),
    },
  };
}

export function foodAudit(h: FoodHistory) {
  const fitted = fitFood(h);
  const test = (periods: number[][]) => {
    const outcome = (key: Measure) => score(supplyPairs(h, periods, key, fitted.scale), fitted[key].elasticity);
    return { calories: outcome('calories'), protein: outcome('protein') };
  };
  const quantity = (span: number) => {
    const obs = worldPairs(h, 2015, 2024, span, fitted.scale);
    return { ...score(obs, fitted.volume), prior: absMean(obs.map((v) => v.y - v.old)) };
  };
  const validation = {
    shorter: test([[2015, 2020], [2020, 2024]]), full: test([[2015, 2024]]),
    fiveYears: quantity(5), nineYears: quantity(9),
  };
  const country = Object.fromEntries(Object.entries(h.country).map(([iso, x]) => [iso, {
    calories: last(x.calories, h.first), protein: last(x.protein, h.first), spending: last(x.spending, h.first),
    basket: last(x.basket, h.first), margin: h.margins[iso] ?? null,
  }]));
  return { fitted, validation, imputation: farmRelationship(h), country, cpi: h.cpi };
}
