import { STEADY_ENTRY } from '../data/listings';
import type { Quote } from './equities';
import type { CountryYear, SimulationResult } from './types';

const close = (x: number, y: number) => Number.isFinite(x) && Number.isFinite(y) &&
  Math.abs(x - y) <= 1e-7 * Math.max(1, Math.abs(y));

function validQuote(q: Quote, previous?: Quote) {
  const values = [q.price, q.totalReturn, q.dividend, q.cashPaid, q.earningsPerShare, q.issuance, q.listings, q.capitalization];
  if (!values.every(Number.isFinite) || !(q.price > 0 && q.totalReturn > 0 && q.dividend >= 0 &&
    q.cashPaid >= 0 && q.issuance >= 0 && q.listings >= 0 && q.capitalization > 0)) return false;
  return previous
    ? close(q.totalReturn, previous.totalReturn * (q.price + q.dividend) / previous.price) &&
      close(q.cashPaid, previous.cashPaid + q.dividend)
    : q.totalReturn === 100 && q.price === 100 && q.cashPaid === 0;
}

/** Reconcile income, physical capital and the value of ownership separately.
 * Market gains never enter output, wages or the tax base themselves. */
export function checkMarkets(
  result: SimulationResult, rows: CountryYear[], t: number,
  error: (code: string, year: number, message: string, iso?: string) => void,
) {
  const { year, stock } = result.world[t]!;
  const prior = result.world[t - 1]?.stock;
  const deflator = result.countries.USA?.[t]?.priceIndex ?? 1;
  const sum = (get: (x: CountryYear) => number) => rows.reduce((total, x) => total + get(x), 0);
  for (const key of Object.keys(rows[0]!.business) as (keyof CountryYear['business'])[]) {
    if (!close(sum((x) => x.business[key]), sum((x) => x.issuer[key]))) {
      error('affiliate-accounts', year, `parent companies and subsidiaries disagree on ${key}`);
    }
  }
  for (const channel of ['equity', 'other', 'funding'] as const) {
    if (!close(sum((x) => x.crossBorder[`${channel}In`]), sum((x) => x.crossBorder[`${channel}Out`]))) {
      error('foreign-income', year, `${channel} receipts do not match payments`);
    }
  }
  let weights = 0, cap = 0, total = 0, price = 0, dividends = 0, earnings = 0;
  for (const [i, row] of rows.entries()) {
    const iso = result.inputs[i]!.iso3, history = result.countries[iso]!, before = history[t - 1];
    const b = row.business, x = row.stock;
    const f = row.crossBorder;
    if (!Object.values(f).every((v) => Number.isFinite(v) && v >= -1e-6) ||
        !close(f.received, f.equityIn + f.otherIn + f.fundingIn) || !close(f.paid, f.equityOut + f.otherOut + f.fundingOut) ||
        !close(f.received - f.paid, row.foreignIncome) || !close(f.sovereign, row.revenue.sovereignFund) ||
        f.sovereign > f.received * (1 + 1e-8) || (!t && (f.fundingIn > 0 || f.fundingOut > 0))) {
      error('ownership', year, 'investment receipts, fund proceeds or payments do not reconcile', iso);
    }
    const a = row.issuer;
    if (!(a.operating > 0) || a.pending < -1e-5 || a.depreciation < -1e-6 || (!t && !(a.earnings > 0)) ||
        !close(a.earnings, a.gross - a.taxes - a.depreciation) || !close(a.cashFlow, a.gross - a.taxes - a.investment) ||
        (before && !close(a.operating + a.pending, before.issuer.operating + before.issuer.pending +
          before.issuer.investment - before.issuer.depreciation))) {
      error('issuer-book', year, 'parent-company capital, cash flows or earnings do not reconcile', iso);
    }
    if (!Object.values(b).every(Number.isFinite) || b.operating <= 0 || b.pending < -1e-5 || b.depreciation < 0 ||
        !close(b.gross - b.taxes - b.depreciation, b.earnings) || !close(b.cashFlow, b.gross - b.taxes - b.investment) ||
        !close(b.taxes, row.revenue.machines + row.revenue.resourceRent + row.revenue.business)) {
      error('business-income', year, 'business taxes, depreciation, net income or cash flow do not reconcile', iso);
    }
    if (!validQuote(x, before?.stock) || x.weight < 0 || !close(x.capitalization, x.price * x.shares / 100) ||
        !close(x.weight * stock.capitalization, history[0]!.stock.weight * x.capitalization)) {
      error('stock-price', year, 'share price, ownership or dividend return is inconsistent', iso);
    }
    weights += x.weight;
    cap += history[0]!.stock.weight * x.capitalization;
    if (!before) {
      const row = result.inputs[i]!.valuation;
      const pe = row?.pe ?? result.params.equity.pe;
      const dividend = row?.yieldPct ?? 100 * result.params.equity.yield;
      if (x.basis.method !== 'reference' || !close(x.earningsPerShare, 100 / pe) || !close(x.dividend, dividend)) {
        error('stock-origin', year, 'opening yield or earnings do not match the benchmark', iso);
      }
      dividends += x.weight * x.dividend;
      earnings += x.weight * x.earningsPerShare;
      continue;
    }
    const book = before.business, old = before.stock;
    if (!close(b.operating + b.pending, book.operating + book.pending + book.investment - book.depreciation)) {
      error('capital-book', year, 'capital invoices do not match depreciated assets and unfinished projects', iso);
    }
    const outstanding = old.shares * (1 + x.listings);
    const { listingBasis, entrantShare } = result.params.equity;
    const growth = (a.operating + a.pending) / (before.issuer.operating + before.issuer.pending);
    const legacy = listingBasis === 'profits' ? 1 - entrantShare * (1 - old.peakEarnings / x.peakEarnings)
      : listingBasis === 'investment' ? Math.min(1, growth ** -entrantShare) : Math.exp(-STEADY_ENTRY);
    if (!close(outstanding * legacy, old.shares) || !close(x.peakEarnings, Math.max(old.peakEarnings, x.earningsPerShare * outstanding))) {
      error('listing-ownership', year, 'pre-existing claims on new companies disagree with the listing rule', iso);
    }
    const basis = x.basis;
    if (basis.method === 'reference' || !(basis.survival >= 0 && basis.survival <= 1) ||
        !close(x.price, Math.max(basis.replacement, basis.runoff)) || !close(x.price, basis[basis.method])) {
      error('stock-basis', year, 'price must use the higher ex-distribution value', iso);
    } else {
      const first = history[0]!, pe = 100 / first.stock.earningsPerShare;
      const rate = (1 + result.params.equity.discountShift * result.params.equity.pe) / pe *
        Math.exp(result.world[t]!.borrowing.valuation);
      const anchor = first.issuer.earnings * pe;
      const factor = Math.min(1, anchor / (first.issuer.operating + first.issuer.pending));
      // Remove completed book purchases from the close. The remaining
      // value must be one discounted payment plus the shrinking tail.
      const future = basis.runoff * outstanding * anchor * deflator / 100 -
        a.pending * factor - a.investment + x.raised * anchor * deflator / 100;
      const discounted = basis.survival * (Math.max(0, a.gross - a.taxes) + future) / (1 + rate);
      if (!close(future / anchor, discounted / anchor) || basis.survival > 1 - a.depreciation / a.operating + 1e-8) {
        error('stock-runoff', year, 'runoff includes cash or assets more than once', iso);
      }
    }
    if (!close(x.shares, outstanding + old.shares * x.issuance) ||
        !close(x.raised, old.shares * x.issuance * x.price) ||
        !close(outstanding * (x.earningsPerShare - x.dividend), x.retained) ||
        x.raised < 0 || x.shares < old.shares - 1e-9) {
      error('issuance', year, 'new listings, primary issuance and retained profits do not reconcile', iso);
    }
    const units = old.weight / old.price;
    price += units * x.price;
    dividends += units * x.dividend;
    earnings += units * x.earningsPerShare;
    total += old.weight * x.totalReturn / old.totalReturn;
  }
  if (!validQuote(stock, prior) || !close(weights, 1) || !close(cap, stock.capitalization) ||
      !close(stock.dividend, (prior?.price ?? 1) * dividends) ||
      !close(stock.earningsPerShare, (prior?.price ?? 1) * earnings) || (prior &&
      (!close(stock.price, prior.price * price) ||
       !close(stock.totalReturn, prior.totalReturn * total)))) {
    error('stock-index', year, 'all-world fund return disagrees with the prior holdings', undefined);
  }
}
