import type { FundSeries } from './investment';
import { expansionSignal, newListings, type ListingRule } from './listings';
import { STEADY_ENTRY } from '../data/listings';
import type { CountryYear } from './types';

/** Enough information to change only the allocation of equity between
 * current shareholders and incoming firms, leaving issuer accounts fixed. */
export interface EntryHistory {
  growth: number[];
  peak: number[];
  weight: number[];
}

export function entryHistory(rows: Pick<CountryYear, 'issuer' | 'stock'>[]): EntryHistory {
  return {
    growth: rows.map(({ issuer: b }) => expansionSignal(b.investment, b.depreciation, b.operating, b.pending)),
    peak: rows.map(({ stock }) => stock.peakEarnings),
    weight: rows.map(({ stock }) => stock.weight),
  };
}

export interface EntryLedger {
  markets: Record<string, FundSeries>;
  entry: Record<string, EntryHistory>;
  rule: ListingRule;
}

export function sameRule(a: ListingRule, b: ListingRule) {
  return a.listingBasis === b.listingBasis && (a.listingBasis === 'steady' || a.entrantShare === b.entrantShare);
}

/** For fixed accounts the ex-issue price and distribution are both
 * multiplied by the fraction left with existing owners. Market value
 * and weights are independent of this split. Apply the change once,
 * country by country, *before* chaining with the previous weights.
 * This intentionally omits the feedback through overseas investors. */
export function entryPath(book: EntryLedger, iso: string | null, alternate: ListingRule): FundSeries {
  const market = book.markets[iso ?? 'world']!;
  if (sameRule(book.rule, alternate)) return market;
  const basket = (iso ? [iso] : Object.keys(book.entry).filter(k => book.entry[k]!.weight[0]! > 0))
    .map(k => ({ history: book.entry[k]!, fund: book.markets[k]! }));
  const etf = [market.etf[0]!], dividend = [market.dividend[0]!];
  for (let t = 1; t < market.etf.length; t++) {
    let price = 0, distribution = 0;
    for (const { history: h, fund } of basket) {
      const growth = h.growth[t - 1]!, prior = h.peak[t - 1]!, peak = h.peak[t]!;
      const issued = (r: ListingRule) => 1 + newListings(r.listingBasis, r.entrantShare, growth, prior, peak, STEADY_ENTRY);
      const ratio = issued(book.rule) / issued(alternate);
      const weight = iso ? 1 : h.weight[t - 1]!;
      const units = etf[t - 1]! * weight / fund.etf[t - 1]! * ratio;
      price += units * fund.etf[t]!;
      distribution += units * fund.dividend[t]!;
    }
    etf.push(price);
    dividend.push(distribution);
  }
  return { etf, dividend };
}
