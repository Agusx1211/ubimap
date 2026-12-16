import { entryHistory, type EntryLedger } from '../model/entry-path';
import { defaultShare, isListingBasis, type ListingBasis } from '../model/listings';
import { FOOD_EFFICIENCY, foodTechnology } from '../model/food-plants';
import { robotHistory } from './robot-trial';
import { ratePlan, type RatePlan } from '../model/borrowing';
import type { Archive } from './snapshots';
import { cashInOutput, householdRates, type IncomeRates } from '../model/household';
import { FIRST_YEAR, LAST_YEAR } from '../model/horizon';
import { DEFAULT_TOGGLES, makeParams, type Pace, type Toggles } from '../model/params';
import type { ProjectionView, SimulationResult } from '../model/types';
import { countryIndicators, worldIndicators, type Indicator } from '../model/indicators';
import { countryRows, worldPay, jobOutcomes } from '../model/outcomes';

export const PACES: Pace[] = ['slow', 'base', 'fast'];
export const TOGGLE_KEYS = Object.keys(DEFAULT_TOGGLES) as (keyof Toggles)[];
export const LEVERS = {
  payout: { title: 'Surplus paid as UBI', min: 0, max: 100, step: 5, initial: 70 },
  tax: { title: 'Tax rate on machine profits', min: 0, max: 60, step: 5, initial: 30 },
  trigger: { title: 'Work automated before rollout', min: 10, max: 60, step: 5, initial: 20 },
  ceiling: { title: 'Tasks machines can take over', min: 70, max: 99, step: 1, initial: 95 },
  solar: { title: 'Eligible land open to solar farms', min: 0, max: 100, step: 1, initial: 100 },
  upgrade: { title: 'Industrial energy savings per 1% price rise', min: 0, max: 70, step: 5, initial: 40 },
  wind: { title: 'Viable wind sites open to construction', min: 0, max: 100, step: 5, initial: 100 },
  plantLand: { title: 'Land needed for fusion plants', min: 50, max: 300, step: 10, initial: 100 },
  localHeat: { title: 'Local temperature response to heat', min: 0, max: 200, step: 10, initial: 100 },
  reflection: { title: 'Change in reflected sunlight under solar farms', min: 0, max: 200, step: 10, initial: 100 },
  terminals: { title: 'Land needed for receiving stations', min: 0, max: 200, step: 10, initial: 100 },
  leases: { title: 'Solar and wind lease rates', min: 0, max: 300, step: 10, initial: 100 },
  geothermal: { title: 'Deep geothermal sites accessible', min: 0, max: 100, step: 5, initial: 100 },
  services: { title: 'Public service costs linked to income', min: 0, max: 80, step: 5, initial: 20 },
  complement: { title: 'How easily one kind of work replaces another', min: 30, max: 125, step: 5, initial: 50 },
  offers: { title: 'Years of pay signals behind job choices', min: 1, max: 10, step: 1, initial: 3 },
  choice: { title: 'Change in career odds per 1% pay advantage', min: 1.5, max: 4, step: 0.5, initial: 2 },
  training: { title: 'New hires’ skill and pay gaps vs. survey', min: 0, max: 200, step: 10, initial: 100 },
  mobility: { title: 'Base yearly rate of switching jobs', min: 0, max: 30, step: 0.5, initial: 5.5 },
  hours: { title: 'Shorter work week per 1% in extra income', min: 0, max: 40, step: 1, initial: 8 },
  participation: { title: 'Fewer people working or searching per 1% in extra income', min: 0, max: 40, step: 1, initial: 10 },
  diet: { title: 'Food energy per unit of electricity', min: 5, max: 100, step: 5, initial: FOOD_EFFICIENCY * 100 },
  otherLi: { title: 'Lithium demand outside grid storage', min: 0, max: 300, step: 10, initial: 100 },
  cellCost: { title: 'Extra cost for lithium-free storage', min: 0, max: 150, step: 5, initial: 5 },
  labor: { title: 'Construction time that more labor can shorten', min: 0, max: 100, step: 5, initial: 75 },
  build: { title: 'Starting project duration vs. baseline', min: 25, max: 200, step: 5, initial: 100 },
  restart: { title: 'Response of existing mines to prices', min: 0, max: 400, step: 10, initial: 100 },
  outlook: { title: 'Pre-2026 copper and lithium projects', min: 0, max: 100, step: 5, initial: 100 },
  ore: { title: 'Ore cost response to a 1% rise in scale', min: 10, max: 150, step: 5, initial: 60 },
  flows: { title: 'Investment across borders', min: 0, max: 300, step: 10, initial: 100 },
  entrants: { title: 'New listings per 1% growth in assets', min: 0, max: 100, step: 1, initial: defaultShare('investment') },
  discount: { title: 'Change in all-world valuation rate', min: -3, max: 5, step: 0.5, initial: 0 },
};
export type Lever = keyof typeof LEVERS;
export const LEVER_KEYS = Object.keys(LEVERS) as Lever[];
export type Policy = Record<Lever, number>;
export interface Scenario { pace: Pace; toggles: Toggles; policy: Policy; rates: RatePlan; listingBasis: ListingBasis }

export function readScenario(q: URLSearchParams): Scenario {
  const pace = q.get('p');
  const enabled = q.get('t')?.split(',') ?? [];
  const toggles = { ...DEFAULT_TOGGLES };
  for (const k of TOGGLE_KEYS) toggles[k] = enabled.includes(k);
  const method = q.get('entry');
  const listingBasis = isListingBasis(method) ? method : 'investment';
  const policy = {} as Policy;
  for (const k of LEVER_KEYS) {
    const { min, max, step } = LEVERS[k];
    const initial = k === 'entrants' ? defaultShare(listingBasis) : LEVERS[k].initial;
    const raw = q.get(k);
    const v = Number(raw);
    policy[k] = raw && v >= min && v <= max && (v - min) % step === 0 ? v : initial;
  }
  if (listingBasis === 'steady') policy.entrants = defaultShare(listingBasis);
  const rates = ratePlan(Number(q.get('rates')), Number(q.get('shock') ?? 2031));
  return { rates, listingBasis, pace: pace === 'slow' || pace === 'fast' ? pace : 'base', toggles, policy };
}

export function scenarioKey(s: Scenario): string {
  const q = new URLSearchParams({ p: s.pace });
  const enabled = TOGGLE_KEYS.filter((k) => s.toggles[k]);
  if (enabled.length) q.set('t', enabled.join(','));
  if (s.rates.mode === 'historical') {
    q.set('rates', String(s.rates.episode));
    if (s.rates.start !== 2031) q.set('shock', String(s.rates.start));
  }
  if (s.listingBasis !== 'investment') q.set('entry', s.listingBasis);
  for (const k of LEVER_KEYS) {
    const initial = k === 'entrants' ? defaultShare(s.listingBasis) : LEVERS[k].initial;
    if (s.policy[k] !== initial && !(k === 'entrants' && s.listingBasis === 'steady')) q.set(k, String(s.policy[k]));
  }
  return q.toString();
}

export const standard = (pace: Pace): Scenario => readScenario(new URLSearchParams({ p: pace }));

export function scenarioParams(s: Scenario) {
  const p = makeParams(s.pace, s.toggles);
  const plant = foodTechnology(s.policy.diet / 100);
  return {
    ...p, rates: s.rates, tax: { ...p.tax, machines: s.policy.tax / 100 },
    ubiShareOfSurplus: s.policy.payout / 100, ubiTriggerDisplacement: s.policy.trigger / 100,
    serviceIncomeElasticity: s.policy.services / 100,
    offerYears: s.policy.offers, trainingExposure: s.policy.training / 100,
    taskSubstitution: s.policy.complement / 100, jobChoice: s.policy.choice, retrainRate: s.policy.mobility / 100,
    hours: { ...p.hours, elasticity: s.policy.hours / 100, participation: s.policy.participation / 100 },
    solar: { ...p.solar, access: s.policy.solar / 100 }, automatableMax: s.policy.ceiling / 100,
    retrofits: { ...p.retrofits, elasticity: s.policy.upgrade / 100 },
    wind: { ...p.wind, access: s.policy.wind / 100 },
    siting: { ...p.siting, cost: s.policy.leases / 100 },
    fusion: { ...p.fusion, km2PerGw: p.fusion.km2PerGw * s.policy.plantLand / 100 },
    climate: { ...p.climate, localResponse: p.climate.localResponse * s.policy.localHeat / 100,
      albedo: p.climate.albedo * s.policy.reflection / 100 },
    energyImport: { ...p.energyImport, terminalKm2PerGw: p.energyImport.terminalKm2PerGw * s.policy.terminals / 100 },
    geothermal: { ...p.geothermal, access: s.policy.geothermal / 100 },
    lithium: { ...p.lithium, competing: s.policy.otherLi / 100, alternativePremium: s.policy.cellCost / 100 },
    construction: { ...p.construction, laborShare: s.policy.labor / 100, timeScale: s.policy.build / 100 },
    foodKwhPerDollar: plant.kwh,
    processing: { ...p.processing, foodCapital: plant.capital, oreElasticity: s.policy.ore / 100,
      activation: p.processing.activation * s.policy.restart / 100, inherited: s.policy.outlook / 100 },
    externalScale: s.policy.flows / 100,
    equity: { ...p.equity, listingBasis: s.listingBasis, entrantShare: s.policy.entrants / 100, discountShift: s.policy.discount / 100 },
  };
}

export type Playback = { state: 'paused' | 'playing'; year: number };
export type TimeAction = { type: 'seek'; year: number } | { type: 'toggle' | 'tick' | 'stop' };

export function advanceTime(current: Playback, event: TimeAction): Playback {
  switch (event.type) {
    case 'seek':
      return { state: 'paused', year: Number.isInteger(event.year) ? Math.min(LAST_YEAR, Math.max(FIRST_YEAR, event.year)) : current.year };
    case 'toggle':
      return current.state === 'playing'
        ? { ...current, state: 'paused' }
        : { state: 'playing', year: current.year === LAST_YEAR ? FIRST_YEAR : current.year };
    case 'tick':
      if (current.state === 'paused') return current;
      return { state: current.year >= LAST_YEAR - 1 ? 'paused' : 'playing', year: Math.min(current.year + 1, LAST_YEAR) };
    case 'stop':
      return { ...current, state: 'paused' };
  }
}

/** Keep the comparisons small enough to cache several alternative runs. */
interface Markets { dividend: number[]; jobs: number[]; pay: number[];
  median: number[]; p10: number[]; p90: number[]; office: number[]; physical: number[]; etf: number[]; return: number[] }
type Indicators = Record<Indicator, number[]>;
function indicators(values: Record<Indicator, number>[]): Indicators {
  return {
    warming: values.map((v) => v.warming), prices: values.map((v) => v.prices),
    clean: values.map((v) => v.clean), automation: values.map((v) => v.automation),
    utilization: values.map((v) => v.utilization),
  };
}
export interface Overview {
  indicators: Record<string, Indicators>;
  ubi: Record<string, number[]>;
  pop: Record<string, number[]>;
}
export interface Finance extends EntryLedger {
  markets: Record<string, Markets>;
  households: Record<string, IncomeRates[]>;
}
export interface Summary extends Overview, Finance {
  level: 'full';
  robots: ReturnType<typeof robotHistory>;
}
export type Sample = ({ level: 'map' } & Overview) | ({ level: 'finance' } & Overview & Finance) | Summary;
export type DetailLevel = Sample['level'];
export function sufficient(sample: Sample, level: DetailLevel) {
  return level === 'map' || sample.level === 'full' || sample.level === level;
}
export function financialSeries(sample: Sample) {
  if (sample.level === 'map') throw new Error('Financial history is still loading');
  return sample;
}
export function summarize(r: SimulationResult): Summary {
  const ubi: Summary['ubi'] = {}, pop: Summary['pop'] = {}, markets: Summary['markets'] = {};
  const households: Summary['households'] = {}, entry: Summary['entry'] = {};
  const { listingBasis, entrantShare } = r.params.equity;
  const layers: Summary['indicators'] = {};
  const cash = r.years.map((_, i) => cashInOutput(r, i));
  for (const c of r.inputs) {
    const iso = c.iso3, rows = r.countries[iso]!;
    entry[iso] = entryHistory(rows);
    layers[iso] = indicators(rows.map(countryIndicators));
    households[iso] = rows.map((row, i) => householdRates(c, row, cash[i]!));
    ubi[iso] = rows.map((row) => row.ubiPerPerson / 12);
    pop[iso] = rows.map((row) => row.pop);
    markets[iso] = {
      p10: rows.map(x => x.payBands.all.p10), median: rows.map(x => x.payBands.all.median), p90: rows.map(x => x.payBands.all.p90),
      jobs: rows.map((x) => x.jobs.unemployment),
      pay: rows.map((x) => x.salary.mean), office: rows.map((x) => x.salary.office), physical: rows.map((x) => x.salary.physical),
      dividend: rows.map((x) => x.stock.dividend),
      etf: rows.map((x) => x.stock.price), return: rows.map((x) => x.stock.totalReturn / 100),
    };
  }
  const salary = r.years.map((_, t) => worldPay(countryRows(r, null, t)));
  markets.world = {
    p10: r.world.map(x => x.payBands.all.p10), median: r.world.map(x => x.payBands.all.median), p90: r.world.map(x => x.payBands.all.p90),
    jobs: r.years.map((_, t) => jobOutcomes(countryRows(r, null, t)).unemployment),
    pay: salary.map((x) => x.mean), office: salary.map((x) => x.office), physical: salary.map((x) => x.physical),
    dividend: r.world.map((x) => x.stock.dividend),
    etf: r.world.map((x) => x.stock.price), return: r.world.map((x) => x.stock.totalReturn / 100),
  };
  layers.world = indicators(r.world.map((year, t) => worldIndicators(countryRows(r, null, t), year)));
  return { level: 'full', ubi, pop, markets, households, entry, rule: { listingBasis, entrantShare },
    indicators: layers, robots: robotHistory(r) };
}

export type ModelRequest = { scenario: Scenario; full: boolean };
export type SnapshotReply = { type: 'snapshot'; key: string; result: ProjectionView; archive: Archive; summary: Sample };
export type Progress = { type: 'progress'; key: string; year: number };
export type ModelReply =
  | { type: 'result'; key: string; result: SimulationResult }
  | { type: 'summary'; key: string; summary: Sample }
  | { type: 'failed'; key: string; message: string };

export type Run =
  | { phase: 'idle' }
  | { phase: 'running'; key: string; completed?: number }
  | { phase: 'snapshot'; key: string; result: ProjectionView; archive: Archive }
  | { phase: 'paging'; key: string; year: number; from: number; archive: Archive }
  | { phase: 'ready'; key: string; result: SimulationResult }
  | { phase: 'failed'; key: string; message: string };

export function stepRun(current: Run, event: ModelReply | SnapshotReply | Progress | { type: 'request'; key: string } | { type: 'page'; key: string; year: number; from: number }): Run {
  if (event.type === 'request') return { phase: 'running', key: event.key };
  if (current.phase === 'idle' || current.phase === 'ready' || current.phase === 'failed' ||
      event.key !== current.key || event.type === 'summary') return current;
  if (event.type === 'progress') {
    if (current.phase !== 'running' || !Number.isInteger(event.year) || event.year > LAST_YEAR ||
        event.year <= (current.completed ?? FIRST_YEAR - 1)) return current;
    return { ...current, completed: event.year };
  }
  if (event.type === 'page') {
    if (current.phase === 'running') return current;
    if (current.phase === 'paging' && current.year === event.year && current.from === event.from) return current;
    return { phase: 'paging', key: event.key, year: event.year, from: event.from, archive: current.archive };
  }
  if (event.type === 'snapshot') {
    if (current.phase === 'paging' && (!event.result.world[current.year - FIRST_YEAR] ||
        !event.result.world[(current.from < current.year ? current.from : FIRST_YEAR) - FIRST_YEAR])) return current;
    return { phase: 'snapshot', key: event.key, result: event.result, archive: event.archive };
  }
  return event.type === 'result' ? { phase: 'ready', key: event.key, result: event.result }
    : { phase: 'failed', key: event.key, message: event.message };
}

export function visibleResult(run: Run, year: number, from: number) {
  if (run.phase === 'ready') return run.result;
  if (run.phase !== 'snapshot') return undefined;
  const start = from < year ? from : FIRST_YEAR;
  return run.result.world[year - FIRST_YEAR] && run.result.world[start - FIRST_YEAR] ? run.result : undefined;
}
