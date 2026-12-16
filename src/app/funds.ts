import { holdings, type FundSeries, type Investment, type Position, lumpSum } from '../model/investment';
import { financialSeries, type Sample } from './scenario';

// A summary represents one completed scenario. Retain one calculation
// per country and scenario, even when the visitor tries many deposits.
const cache = new WeakMap<FundSeries, { key: string; positions: Position[] }>();

export function positions(summary: Sample, iso: string | null, plan: Investment) {
  return accountPositions(financialSeries(summary).markets[iso ?? 'world']!, plan);
}

export function accountPositions(market: FundSeries, plan: Investment) {
  const { buy, feeBps, annual } = plan.schedule ?? lumpSum;
  const key = [plan.investment, buy, feeBps, annual].join('/');
  let hit = cache.get(market);
  if (!hit || hit.key !== key) {
    hit = { key, positions: holdings(market, plan) };
    cache.set(market, hit);
  }
  return hit.positions;
}

/** Household income rates quote the distribution on $1 of original
 * capital. Each eligible share is exactly 100 of those opening dollars. */
export function incomeBasis(summary: Sample | undefined, t: number, plan: Investment) {
  if (!plan.schedule || !summary) return plan.investment;
  return 100 * positions(summary, null, plan)[t]!.payoutUnits;
}
