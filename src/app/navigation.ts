import { swings } from '../data/swings';
import { defaultReplay, parseReplay, type Replay } from '../model/swings';
import { metals } from '../data/metals';
import { navigateDetails, overview, type Target } from './details';
import { lumpSum, type Schedule } from '../model/investment';
import { defaultSpending, parseSpending, type Spending } from '../model/spending';
import { payLevel, single, type Household } from '../model/household';
import { FIRST_YEAR, LAST_YEAR } from '../model/horizon';
import { GOODS, type Good } from '../model/types';
import { METRICS, type Metric, type ScaleMode } from './scale';
import { readScenario, scenarioKey, type Scenario } from './scenario';

export const DEFAULT_INVESTMENT = 100_000;
export const MAX_INVESTMENT = 1_000_000_000;
export function investmentFrom(raw: string | null) {
  const cleaned = raw?.replace(/[$,\s]/g, '') ?? '';
  const amount = Number(cleaned);
  return /^\d+$/.test(cleaned) && amount >= 0 && amount <= MAX_INVESTMENT && Number.isInteger(amount) ? amount : DEFAULT_INVESTMENT;
}

export function scheduleFrom(q: URLSearchParams): Schedule {
  const buy = Number(q.get('buy')), annual = Number(q.get('add')), feeBps = Number(q.get('fee'));
  return {
    buy: Number.isInteger(buy) && buy >= FIRST_YEAR && buy <= LAST_YEAR ? buy : lumpSum.buy,
    annual: Number.isInteger(annual) && annual >= 0 && annual <= MAX_INVESTMENT ? annual : lumpSum.annual,
    feeBps: Number.isInteger(feeBps) && feeBps >= 0 && feeBps < 10_000 ? feeBps : lumpSum.feeBps,
  };
}

export const MAX_GROUP = 12;
export const householdKey = (h: Household) => [h.office, h.physical, h.others].join('.');
export function householdFrom(raw: string | null, dividends: boolean): Household {
  const [office, physical, others] = raw?.split('.').map(Number) ?? [];
  if (office !== undefined && physical !== undefined && others !== undefined && /^\d{1,2}\.\d{1,2}\.\d{1,2}$/.test(raw!) &&
    Math.max(office, physical, others) <= MAX_GROUP && office + physical + others > 0) {
    return { office, physical, others, dividends };
  }
  return { ...single, dividends };
}

export const metalId = (name: string) => name.split(' ')[0]!.toLowerCase();
export function metalFrom(input: string | null) {
  const i = metals.findIndex((name) => metalId(name) === input);
  return i < 0 ? metals.indexOf('Copper') : i;
}

export interface MapState {
  target: Target;
  replay: Replay;
  metal: number;
  household: Household;
  spending: Spending;
  investment: number;
  schedule: Schedule;
  from: number;
  year: number;
  metric: Metric;
  scale: ScaleMode;
  selected: string | null;
  compare: string | null;
  near: boolean;
  trade: Good | 'all';
  scenario: Scenario;
}

export function readLocation(hash: string, countries: ReadonlySet<string>): MapState {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const y = Number(q.get('y'));
  const year = Number.isInteger(y) && y >= FIRST_YEAR && y <= LAST_YEAR ? y : 2036;
  const from = Number(q.get('from'));
  const m = q.get('m') ?? '';
  const c = q.get('c') ?? '', other = q.get('compare') ?? '';
  const selected = countries.has(c) ? c : null;
  const good = GOODS.find((g) => g === q.get('trade'));
  const household = householdFrom(q.get('hh'), q.get('div') === '1');
  const level = payLevel(q.get('earn'));
  if (level !== 'average') household.level = level;
  return {
    target: navigateDetails(overview, { type: 'request', key: q.get('detail') }),
    metal: metalFrom(q.get('metal')),
    replay: parseReplay(q.get('span'), q.get('swing'), swings),
    household,
    spending: parseSpending(q.get('spend'), q.get('stop')),
    from: Number.isInteger(from) && from >= FIRST_YEAR && from < LAST_YEAR ? from : FIRST_YEAR,
    schedule: scheduleFrom(q),
    investment: investmentFrom(q.get('cash')), year, metric: Object.hasOwn(METRICS, m) ? m as Metric : 'ppp',
    scale: q.get('scale') === 'fixed' ? 'fixed' : 'year',
    selected, compare: selected && other !== c && countries.has(other) ? other : null,
    near: year <= 2050 && q.get('range') === '2050', trade: selected && good ? good : 'all',
    scenario: readScenario(q),
  };
}

export function locationFor(state: MapState): string {
  const params = new URLSearchParams({ y: String(state.year) });
  for (const [k, v] of new URLSearchParams(scenarioKey(state.scenario))) params.set(k, v);
  params.set('m', state.metric);
  if (state.target.phase !== 'overview') params.set('detail', state.target.key);
  if (state.replay.span !== defaultReplay.span) params.set('span', String(state.replay.span));
  if (state.replay.episode !== defaultReplay.episode) params.set('swing', String(state.replay.episode));
  if (state.metal !== metals.indexOf('Copper')) params.set('metal', metalId(metals[state.metal]!));
  if (state.scale === 'fixed') params.set('scale', 'fixed');
  if (householdKey(state.household) !== householdKey(single)) params.set('hh', householdKey(state.household));
  if (state.household.level && state.household.level !== 'average') params.set('earn', state.household.level);
  if (state.household.dividends) params.set('div', '1');
  if (state.spending.monthly !== defaultSpending.monthly) params.set('spend', String(state.spending.monthly));
  if (state.spending.stop) params.set('stop', String(state.spending.stop));
  if (state.from !== FIRST_YEAR) params.set('from', String(state.from));
  if (state.investment !== DEFAULT_INVESTMENT) params.set('cash', String(state.investment));
  if (state.schedule.buy !== lumpSum.buy) params.set('buy', String(state.schedule.buy));
  if (state.schedule.annual) params.set('add', String(state.schedule.annual));
  if (state.schedule.feeBps) params.set('fee', String(state.schedule.feeBps));
  if (state.selected) {
    params.set('c', state.selected);
    if (state.compare) params.set('compare', state.compare);
    if (state.trade !== 'all') params.set('trade', state.trade);
  }
  if (state.near && state.year <= 2050) params.set('range', '2050');
  return '#' + params.toString();
}
