/** Trace farm-sector value in food at home, manufacturing and catering.
 * A customs shipment includes processing, distribution and inputs.
 * It cannot be counted dollar for dollar as farm output. */
import { distanceKm, fitFlows } from '../model/flow-fit';

interface Observation {
  agriculture: number | null;
  exports: number;
  imports: number;
  measured?: {
    total: number;
    sold: number;
    bought: number;
    domestic: number;
    partners: Record<string, number>;
  };
}

export interface FoodTradeHistory {
  first: number;
  last: number;
  country: Record<string, Observation[]>;
}

type Direction = 'sold' | 'bought';
type Locations = Record<string, { lat: number; lon: number }>;
const border = (o: Observation, side: Direction) => side === 'sold' ? o.exports : o.imports;
const sum = <T>(a: T[], read: (x: T, i: number) => number) => a.reduce((s, o, i) => s + read(o, i), 0);
const ratio = (a: Observation[], side: Direction) =>
  sum(a, (o) => o.measured![side]) / sum(a, (o) => border(o, side));

function farmShare(a: Observation[]) {
  return sum(a, (o) => o.measured!.domestic + o.measured!.sold) / sum(a, (o) => o.measured!.total);
}

function median(xs: number[]) {
  const x = [...xs].sort((a, b) => a - b);
  return (x[Math.floor((x.length - 1) / 2)]! + x[Math.floor(x.length / 2)]!) / 2;
}

/** The fraction of a country's trade bill earned by farms tends to be
 * lower for large processing or re-export hubs. Use only inputs we
 * also have for economies without OECD accounts. */
function calibrate(training: Observation[], side: Direction) {
  const obs = training.filter(o => o.agriculture).map(o => {
    const gross = border(o, side);
    return { x: Math.log(gross / o.agriculture!), y: Math.log(o.measured![side] / gross) };
  });
  const a = sum(obs, o => o.x) / obs.length, b = sum(obs, o => o.y) / obs.length;
  const slope = sum(obs, o => (o.x - a) * (o.y - b)) / sum(obs, o => (o.x - a) ** 2);
  return { slope, intercept: b - slope * a, pooled: ratio(training, side) };
}

function estimate(o: Observation, side: Direction, model: ReturnType<typeof calibrate>) {
  const gross = border(o, side);
  return gross * (o.agriculture
    ? Math.exp(model.intercept + model.slope * Math.log(gross / o.agriculture))
    : model.pooled);
}

/** Compare on total dollars so a very small reported flow, including a
 * country with very few farm exports, cannot dominate a percentage. */
function validate(data: FoodTradeHistory, countries: string[], side: Direction) {
  const history = (iso: string) => data.country[iso]!.slice(0, 2);
  const pairs = countries.map(iso => {
    const fit = calibrate(countries.filter(k => k !== iso).flatMap(history), side);
    const o = data.country[iso]![2]!;
    return {
      actual: o.measured![side],
      withheld: estimate(o, side, fit),
      pooled: border(o, side) * fit.pooled,
      local: border(o, side) * ratio(history(iso), side),
      last: history(iso)[1]!.measured![side],
    };
  });
  const error = (which: 'withheld' | 'pooled' | 'local' | 'last') =>
    100 * sum(pairs, p => Math.abs(p[which] - p.actual)) / sum(pairs, p => p.actual);
  return { withheld: error('withheld'), pooled: error('pooled'), local: error('local'), last: error('last') };
}

/** Given totals for the observed partner group, compare partner flows
 * with a gravity estimate. The ratio captures specialization and supply
 * chains without counting distance twice for nearby countries. */
function regional(data: FoodTradeHistory, countries: string[], geo: Locations, years: number[]) {
  const actual = countries.map(k => countries.map(j => k === j ? 0 :
    sum(years, t => data.country[k]![t]!.measured!.partners[j]!)));
  const sold = actual.map(row => sum(row, x => x));
  const bought = countries.map((_, j) => sum(actual, row => row[j]!));
  const gravity = (i: number, j: number) => i === j ? 0 :
    1 / (500 + distanceKm(geo[countries[i]!]!, geo[countries[j]!]!));
  const fit = (weight: (i: number, j: number) => number) => fitFlows(sold, bought, weight);
  const alone = fit(gravity);
  const links = actual.map((row, i) => row.map((flow, j) => flow > 0 ? flow / alone[i]![j]! : 1));
  const error = (xs: number[][]) =>
    50 * sum(actual, (row, i) => {
      return row.reduce((s, v, j) => s + Math.abs(v - xs[i]![j]!), 0);
    }) / sum(sold, x => x);
  const compare = (prior: number[][]) => ({
    withLinks: error(fit((i, j) => gravity(i, j) * prior[i]![j]!)),
    distance: error(alone),
  });
  return { links, compare };
}

export function farmTradeAudit(data: FoodTradeHistory, geo: Locations) {
  if (data.first !== 2020 || data.last !== 2024) throw new RangeError('Check farm trade periods');
  const iso = Object.keys(data.country).sort();
  const measured = iso.filter(k => data.country[k]![2]!.measured);
  const prior = regional(data, measured, geo, [0, 1]);
  const shareError = 100 / measured.length * sum(measured, k => {
    const others = measured.filter(p => p !== k).map(p => farmShare(data.country[p]!.slice(0, 2)));
    return Math.abs(farmShare([data.country[k]![2]!]) - median(others));
  });
  const validation = {
    shareError,
    economies: measured.length, sold: validate(data, measured, 'sold'), bought: validate(data, measured, 'bought'),
    routes: regional(data, measured, geo, [2]).compare(prior.links),
  };
  const observations = (k: string) => data.country[k]!.slice(0, 3);
  const links = regional(data, measured, geo, [0, 1, 2]).links;
  const sample = measured.flatMap(observations);
  const share = median(measured.map(k => farmShare(observations(k))));
  const sold = calibrate(sample, 'sold'), bought = calibrate(sample, 'bought');
  const country = Object.fromEntries(iso.map(k => {
    const o = data.country[k]!.at(-1)!;
    const i = measured.indexOf(k);
    const source = i >= 0 ? 'accounts' : o.agriculture ? 'trade' : 'pooled';
    const value = (side: Direction) => i >= 0 ? border(o, side) * ratio(observations(k), side) :
      estimate(o, side, side === 'sold' ? sold : bought);
    const fraction = i >= 0 ? farmShare(observations(k)) : share;
    const partners = i < 0 ? {} : Object.fromEntries(measured.filter(j => j !== k).map(j =>
      [j, Number(links[i]![measured.indexOf(j)]!.toPrecision(6))]));
    return [k, { source, fraction, sold: Math.round(value('sold')), bought: Math.round(value('bought')),
      exports: o.exports, imports: o.imports, partners }];
  }));
  return { inputs: { sold, bought, share }, validation, country };
}

