import type { FundSeries, Investment } from '../model/investment';
import { LISTING_BASES, defaultShare, type ListingRule, type ListingBasis } from '../model/listings';
import { entryPath, sameRule, type EntryLedger } from '../model/entry-path';
import { accountPositions } from './funds';

interface Path { rule: ListingRule; fund: FundSeries; selected: boolean }
const history = new WeakMap<EntryLedger, Map<string, Path[]>>();

export function preset(basis: ListingBasis): ListingRule {
  return { listingBasis: basis, entrantShare: defaultShare(basis) / 100 };
}

export function entryComparison(book: EntryLedger, iso: string | null, plan: Investment) {
  let cache = history.get(book);
  if (!cache) history.set(book, cache = new Map());
  const id = iso ?? 'world';
  let paths = cache.get(id);
  if (!paths) {
    const choices = LISTING_BASES.map(preset);
    if (!choices.some((r) => sameRule(r, book.rule))) choices.unshift(book.rule);
    paths = choices.map((rule) => ({
      rule, selected: sameRule(rule, book.rule), fund: entryPath(book, iso, rule),
    }));
    cache.set(id, paths);
  }
  return paths.map((x) => ({ ...x, positions: accountPositions(x.fund, plan) }));
}

export function entryCsv(book: EntryLedger, iso: string | null, plan: Investment, key: string) {
  const columns = ['scenario', 'market', 'year', 'listing_rule', 'sensitivity', 'selected', 'share_price_usd',
    'dividend_per_share_usd', 'deposit_usd', 'principal_usd', 'price_only_usd', 'cash_paid_usd', 'reinvested_usd', 'fees_reinvested_usd'];
  const paths = entryComparison(book, iso, plan);
  // Scenario keys come from URLSearchParams, so commas and quotes are escaped.
  return [columns.join(','), ...paths.flatMap(({ rule, selected, fund, positions }) => positions.map((p, i) => [
    key, iso ?? 'world', p.year, rule.listingBasis, rule.listingBasis === 'steady' ? '' : rule.entrantShare,
    Number(selected), fund.etf[i], fund.dividend[i], p.deposit, p.principal, p.priceOnly, p.cashPaid, p.reinvested, p.fees,
  ].join(',')))].join('\r\n') + '\r\n';
}
