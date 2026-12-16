import { accuracy, average, fitTrend, type Pair } from './fit';

export interface OreHistory {
  start: number;
  series: { commodity: string; production: number[]; price: number[] }[];
}

/** Price at the forecast origin vs a preceding moving geometric mean.
 * Inputs always end at the origin. Output is the next year's change.
 * Iron ore tonnes are compared only with iron ore tonnes, never Fe. */
export function orePairs(h: OreHistory, first: number, last: number, span: number) {
  if (span < 1 || first - span < h.start || last <= first) throw new RangeError('Check the mineral forecast window');
  return h.series.flatMap(({ production, price }) => {
    const points: Pair[] = [];
    for (let t = first - h.start; t < last - h.start; t++) {
      const current = production[t]!, next = production[t + 1]!, prior = price.slice(t - span, t);
      if (!(Math.min(...prior, price[t]!, current, next) > 0) || prior.length !== span) {
        throw new RangeError('Missing metal series or year');
      }
      points.push({ x: Math.log(price[t]!) - average(prior.map(Math.log)), y: Math.log(next / current) });
    }
    return points;
  });
}

/** A forecasting association. Prices also respond to supply, so this
 * cannot identify a causal response of a machine to a price change. */
export function mineAudit(h: OreHistory) {
  const score = (end: number, until: number, span: number) => {
    const rows = orePairs(h, 1980, end, span);
    const training = fitTrend(rows), test = orePairs(h, end, until, span);
    const { intercept, persistence } = training;
    return {
      span, end, until, trained: rows.length, training,
      fitted: accuracy(test.map(({ x, y }) => intercept + persistence * x - y)),
      trend: accuracy(test.map(({ y }) => intercept - y)),
      unchanged: accuracy(test.map(({ y }) => -y)),
    };
  };
  const validation = [1, 3, 5, 10].map((x) => score(2000, 2010, x));
  const { span } = validation.reduce((a, b) => a.fitted.mean <= b.fitted.mean ? a : b);
  const test = score(2010, 2024, span);
  const all = orePairs(h, 1980, 2024, span);
  const { intercept, persistence } = fitTrend(all);
  const model = { span, observations: all.length, trend: intercept, response: persistence, test };
  return { model, validation, test };
}
