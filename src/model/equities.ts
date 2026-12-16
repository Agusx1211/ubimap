import { STEADY_ENTRY } from '../data/listings';
import { expansionSignal, newListings } from './listings';
import type { BusinessAccount } from './capital';
import type { Params } from './params';
import type { CountryInput, CountryYear } from './types';

/** An illustrative broad index in constant 2026 US dollars, $100 at inception.
 * Returns are before household taxes, expenses and tracking error. */
export interface Quote {
  price: number;
  /** Value of an opening $100 holding with all subsequent distributions reinvested. */
  totalReturn: number;
  /** Cash per share during this year, and cumulative cash since inception. */
  dividend: number;
  cashPaid: number;
  earningsPerShare: number;
  /** New shares issued at fair value, as a fraction of opening shares. */
  issuance: number;
  /** New companies added at the close, as a fraction of the opening share count. */
  listings: number;
  /** Current market value relative to initial capitalization, including primary issuance. */
  capitalization: number;
}

export type Financing = 'opening' | 'raising_equity' | 'self_funded' | 'returning_cash';

export type PriceBasis =
  | { method: 'reference' }
  | { method: 'replacement' | 'runoff'; replacement: number; runoff: number; survival: number };

export interface CountryQuote extends Quote {
  /** Two ex-dividend estimates per incumbent share. */
  basis: PriceBasis;
  financing: Financing;
  weight: number;
  /** Shares outstanding relative to 2026. */
  shares: number;
  /** Level of real earnings per opening index unit expected to persist. */
  normalized: number;
  peakEarnings: number;
  /** Investor funds raised and earnings retained, per opening unit. */
  raised: number;
  retained: number;
}

type Multiple = Params['equity'];

/** Use a local market's starting earnings and payout, preserving the
 * relative earnings yields when testing a global valuation shock.
 * An additive shock to every country could give a negative rate in
 * markets where the trailing earnings were unusually small. */
export function assumptionsFor(c: CountryInput, world: Multiple): Multiple {
  if (!c.valuation) return world;
  const { pe, yieldPct } = c.valuation;
  return { ...world, pe, yield: yieldPct / 100, discountShift: world.discountShift * world.pe / pe };
}

/** Reprice the same stream of profits at a different discount rate.
 * The log change preserves positive rates and relative country risk. */
export function reprice(p: Multiple, logChange: number): Multiple {
  if (!logChange) return p;
  const openingRate = 1 / p.pe;
  return { ...p, discountShift: (openingRate + p.discountShift) * Math.exp(logChange) - openingRate };
}

/** Use actual cash available after tax, replacement and investment. The
 * market overlay assumes unlevered companies. An external dollar is a
 * subscription, never a free return for someone holding shares yesterday. */
export function financeEquity(earnings: number, netInvestment: number, payout: number) {
  const ordinary = Math.max(0, earnings) * payout;
  const free = earnings - netInvestment;
  const raised = Math.max(0, ordinary - free);
  const dividend = Math.max(ordinary, free);
  const retained = earnings - dividend;
  const financing: Financing = raised > 0 ? 'raising_equity' : dividend > ordinary ? 'returning_cash' : 'self_funded';
  return { dividend, retained, raised, financing };
}

/** A level stream for the first N years, then a return to the trailing
 * profitability of operating capital. Forecasts use only information up
 * to this date. The baseline capitalization rate matches the opening P/E. */
export function enterpriseValue(earnings: number, normal: number, assumptions: Multiple) {
  const rate = 1 / assumptions.pe + assumptions.discountShift;
  const discount = (1 + rate) ** -assumptions.excessYears;
  return (Math.max(0, earnings) * (1 - discount) + Math.max(0, normal) * discount) / rate;
}

/** Alternative to replacing uneconomic equipment forever. At this
 * close the business has already funded the year's orders. Run the
 * surviving stock for cash, with no more renewals after this close.
 * The current year's cash is paid out or retained elsewhere, so the
 * first discounted receipt is next year's, after one year of wear.
 *
 * The initial quote can imply faster loss of revenue than book wear,
 * for instance when customers move to rivals. Infer that extra loss
 * once at the original rate, before any scenario shock. This makes
 * the alternative consistent with the starting market-to-book ratio.
 */
export function runoffValue(current: BusinessAccount, opening: BusinessAccount, operatingShare: number, p: Multiple) {
  const openingRate = 1 / p.pe;
  const openingWear = opening.depreciation / opening.operating;
  const openingCash = opening.earnings + opening.depreciation;
  const remaining = Math.max(0, p.pe * opening.earnings * operatingShare - opening.depreciation);
  // Solve remaining = openingCash * h / (1 + openingRate - h).
  const implied = remaining * (1 + openingRate) / (remaining + openingCash);
  const persistence = openingWear >= 1 ? 1 : Math.min(1, implied / (1 - openingWear));
  const survival = (1 - current.depreciation / current.operating) * persistence;
  if (!(survival >= 0 && survival <= 1)) throw new RangeError('Check wear on operating assets');
  const cash = current.earnings + current.depreciation;
  const tail = Math.max(0, cash) * survival / (1 + openingRate + p.discountShift - survival);
  return { survival, tail };
}

/** At the opening quote, the trailing yield is a reference. Cash starts
 * accruing the following year, after the investor purchases the holding. */
export function openingQuote(assumptions: Multiple): CountryQuote {
  return {
    financing: 'opening', basis: { method: 'reference' }, price: 100, totalReturn: 100, dividend: 100 * assumptions.yield, cashPaid: 0,
    shares: 1, weight: 0, capitalization: 1, issuance: 0, listings: 0,
    peakEarnings: 100 / assumptions.pe, normalized: 100 / assumptions.pe,
    earningsPerShare: 100 / assumptions.pe, raised: 0, retained: 0,
  };
}

export function countryQuote(
  current: BusinessAccount, previous: BusinessAccount, opening: BusinessAccount,
  last: CountryQuote, usdDeflator: number, priorDeflator: number, p: Multiple,
): CountryQuote {
  // Issuer earnings and investment are in the same currency. Holding the
  // exchange rate at its starting level cancels that conversion in the ratio.
  if (!(opening.earnings > 0 && previous.operating > 0 && opening.operating > 0 &&
      usdDeflator > 0 && priorDeflator > 0)) throw new RangeError('Check opening earnings, operating assets and price levels');
  const scale = 100 / (p.pe * opening.earnings * usdDeflator);
  const earnings = current.earnings * scale;
  const expansion = (current.investment - current.depreciation) * scale;
  // Trailing dividends can exceed a depressed year's earnings. Preserve the
  // observed opening yield, but do not extrapolate borrowing for dividends.
  const { raised, retained, dividend, financing } = financeEquity(earnings, expansion, Math.min(1, p.pe * p.yield));
  // Adjust the running earnings estimate for changes in installed assets
  // before blending this year's observation. No profits on a paid order
  // before delivery. Unfinished projects enter value at their invoice cost.
  const bookRatio = current.operating / previous.operating * priorDeflator / usdDeflator;
  const forecast = last.normalized * bookRatio;
  const normalWeight = 1 - Math.exp(-1 / p.smoothingYears);
  const normalized = forecast + normalWeight * (Math.max(0, earnings) - forecast);
  // The benchmark multiple includes unfinished projects. Allocate that
  // opening value once between operating profits and work in progress.
  // Carry the latter at cost, discounted to the opening market/book ratio
  // where it is below one. A small pipeline is still an asset.
  const openingValue = p.pe * opening.earnings;
  const projectFactor = Math.min(1, openingValue / (opening.operating + opening.pending));
  const operatingShare = 1 - projectFactor * opening.pending / openingValue;
  const workInProgress = current.pending * projectFactor * scale;
  const fair = enterpriseValue(earnings, normalized, p) * operatingShare;
  // Pay for new shares at the ex-distribution price. If assets are
  // run down, the released cash leaves the company. Including negative
  // retention avoids giving that cash to the investor twice. Once the
  // financing arrives, total value is fair + workInProgress + expansion.
  const replacement = fair + workInProgress + retained;
  const { survival, tail } = runoffValue(current, opening, operatingShare, p);
  // Depreciation is an accounting expense. In runoff the shrinking
  // future cash stream already includes wear. Carry forward only
  // undistributed gross cash and the existing construction pipeline.
  const runoff = (tail + current.depreciation) * scale + workInProgress + retained;
  const beforeIssue = Math.max(replacement, runoff);
  if (!(beforeIssue > 0 && Number.isFinite(beforeIssue))) throw new RangeError('Check distributable cash and surviving assets');
  // New companies arrive at market value. Their existing owners get
  // the shares, including their portion of this year's distribution.
  // The new share count excludes subscriptions for current investment.
  const peakEarnings = Math.max(last.peakEarnings, earnings);
  const signal = expansionSignal(previous.investment, previous.depreciation, previous.operating, previous.pending);
  const listings = newListings(p.listingBasis, p.entrantShare, signal, last.peakEarnings, peakEarnings, STEADY_ENTRY);
  const legacy = 1 / (1 + listings);
  const price = beforeIssue * legacy / last.shares;
  const issuance = raised / (beforeIssue * legacy);
  const shares = last.shares * (1 + issuance + listings);
  const distribution = dividend * legacy / last.shares;
  return {
    financing, price, earningsPerShare: earnings * legacy / last.shares,
    basis: { method: replacement >= runoff ? 'replacement' : 'runoff', survival,
      replacement: replacement * legacy / last.shares, runoff: runoff * legacy / last.shares },
    dividend: distribution, issuance, listings, shares, peakEarnings,
    capitalization: price * shares / 100, totalReturn: last.totalReturn * (price + distribution) / last.price,
    cashPaid: last.cashPaid + distribution, weight: 0, normalized, raised, retained,
  };
}

/** Chain price and distributions using the *previous* basket weights.
 * Issuance changes the following period's weights and the index divisor.
 * It cannot itself raise this period's price or total return. */
export function worldQuote(
  previous: Quote, before: CountryQuote[], current: CountryQuote[], baseWeights: number[],
): Quote {
  let price = 0, dividend = 0, earningsPerShare = 0, capitalization = 0;
  let newMoney = 0, newFirms = 0;
  for (const [i, quote] of current.entries()) {
    const old = before[i]!;
    const units = previous.price * old.weight / old.price;
    price += units * quote.price;
    dividend += units * quote.dividend;
    earningsPerShare += units * quote.earningsPerShare;
    newMoney += units * quote.price * quote.issuance;
    newFirms += units * quote.price * quote.listings;
    capitalization += baseWeights[i]! * quote.capitalization;
  }
  return {
    price, dividend, earningsPerShare, capitalization, issuance: newMoney / price, listings: newFirms / price,
    totalReturn: previous.totalReturn * (price + dividend) / previous.price, cashPaid: previous.cashPaid + dividend,
  };
}

/** Compute all eligible weights at the same close. Toy economies without
 * matched benchmark names use opening market GDP for the test basket. */
export function marketWeights(inputs: CountryInput[]) {
  const hasBasket = inputs.some((c) => c.equityWeight > 0);
  const raw = inputs.map((c) => hasBasket ? c.equityWeight : c.gdp * c.priceLevel);
  const total = raw.reduce((s, x) => s + x, 0);
  return raw.map((v) => v / total);
}

export type Close = { phase: 'inception' } |
  { phase: 'trading'; prior: Quote; priorDeflator: number; histories: CountryYear[][] };

export function closeMarket(
  opening: Close, rows: Omit<CountryYear, 'stock'>[], weights: number[], deflator: number, settings: Multiple[],
) {
  const before: CountryQuote[] = [];
  const quotes = rows.map((r, i) => {
    const p = settings[i]!;
    if (opening.phase === 'inception') return openingQuote(p);
    const history = opening.histories[i]!;
    const prev = history.at(-1)!;
    before.push(prev.stock);
    return countryQuote(r.issuer, prev.issuer, history[0]!.issuer, prev.stock, deflator, opening.priorDeflator, p);
  });
  // Independently aggregate the actual constituents. A P/E is the
  // inverse of the weighted earnings yield. The trailing distribution
  // at purchase is a reference and does not accrue to a new buyer.
  const index: Quote = opening.phase === 'inception' ? {
    price: 100, totalReturn: 100, capitalization: 1, cashPaid: 0, issuance: 0, listings: 0,
    dividend: quotes.reduce((s, q, i) => s + weights[i]! * q.dividend, 0),
    earningsPerShare: quotes.reduce((s, q, i) => s + weights[i]! * q.earningsPerShare, 0),
  } : worldQuote(opening.prior, before, quotes, weights);
  const closed = rows.map((r, i) => {
    const stock = quotes[i]!;
    stock.weight = weights[i]! * stock.capitalization / index.capitalization;
    return { ...r, stock };
  });
  return { index, closed };
}

export function holding(quote: Quote, initial: number) {
  if (!(initial >= 0 && Number.isFinite(initial))) throw new RangeError('Investment must be finite and nonnegative');
  const units = initial / 100;
  return {
    priceOnly: quote.price * units, reinvested: quote.totalReturn * units,
    annualCash: Math.min(quote.cashPaid, quote.dividend) * units, cashPaid: quote.cashPaid * units,
    heldAsCash: (quote.price + quote.cashPaid) * units,
  };
}

