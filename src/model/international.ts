import type { Position } from './claims';
import type { CountryYear } from './types';

export interface Prospect {
  /** External volume at a normal return, as a fraction of domestic output. */
  depth: number;
  /** Positive claims from past net lending in this simulation. */
  assets: number;
  /** Earnings available to new investors divided by committed capital. */
  yield: number;
  /** Opportunity cost, including the host risk premium. */
  hurdle: number;
}

export interface Placement extends Prospect {
  /** Opening new positions at market and this year's gain before flows. */
  position: Position;
  revaluation: number;
  /** Worldwide scarcity of investable funds in multiples of the hurdle. */
  scarcity: number;
  /** Nominal budget used to rank equipment before current invoices. */
  budget: number;
  /** Cost of this year's eligible contracts at settled prices. */
  requested: number;
  /** Gross inflow sought before allowing for competing destinations. */
  sought: number;
}

export function residualReturn(row: Pick<CountryYear, 'business' | 'foreignIncome' | 'crossBorder'>) {
  // Existing owners and prior new funding share in the earnings. A
  // surplus country's receipts on its pooled lending are not evidence
  // about the profitability of another factory at home.
  const available = Math.max(0, row.business.earnings + row.foreignIncome - row.crossBorder.fundingIn);
  const book = row.business.operating + row.business.pending;
  return { available, book };
}

/** A common investment boom raises the outside option. Country risk and
 * the scenario's change in borrowing costs still apply in a boom. */
export function prospects(
  previous: (CountryYear | undefined)[], incremental: number[], annual: number[], normal: number,
  depth: number[],
): Prospect[] {
  const returns = previous.map((r) => r ? residualReturn(r) : { available: 0, book: 0 });
  let pool = 0, capital = 0;
  for (const r of returns) { pool += r.available; capital += r.book; }
  const excess = capital > 0 ? Math.max(0, pool / capital - normal) : 0;
  return returns.map(({ available, book }, i) => ({
    depth: depth[i]!, assets: Math.max(0, incremental[i]!), hurdle: annual[i]! + excess,
    yield: book > 0 ? available / book : annual[i]!,
  }));
}

/** Positive domestic advantage attracts financing and can draw back
 * earlier net savings abroad. Claims acquired at inception are kept in
 * the separately estimated ownership matrix. An additional dollar of
 * domestic yield cannot redeem a claim a second time. */
export function externalOffer(p: Prospect, output: number, scarcity = 0) {
  const gain = Math.max(0, p.yield / p.hurdle - scarcity);
  return gain * p.depth * output + Math.min(1, gain) * p.assets;
}

/** Funding available for domestic projects at a given degree of world
 * competition. Surplus saving can still leave if there are no takers. */
export function projectBudget(p: Prospect, output: number, saving: number, scarcity: number) {
  const edge = p.yield / p.hurdle - scarcity;
  const scale = p.depth * output;
  if (edge >= 0) return saving + edge * scale + Math.min(1, edge) * p.assets;
  return saving > 0 ? saving / (1 - edge * scale / saving) : 0;
}

/** A bid can use only previously observed government commitments and
 * the previous clearing level. National UBI excludes transfers received
 * and includes transfers paid to a pooled budget. */
export function fundingEstimate(
  p: Prospect, income: number, savingRate: number, previous?: CountryYear,
) {
  if (!previous) return income * savingRate + externalOffer(p, income);
  const localPayout = previous.ubiPool - previous.transfers;
  const reserved = (previous.budget.borrowed + savingRate * localPayout) / previous.gni;
  const saving = income * Math.max(0, savingRate - reserved);
  return projectBudget(p, Math.max(0, income - previous.foreignIncome), saving, previous.financing.scarcity);
}

/** All uses of capital compete for the same saving. With an unattractive
 * domestic return, even a country which could build at home may invest
 * abroad. The marginal cost of diverting the last domestic dollar rises
 * as a larger fraction of available saving is committed elsewhere.
 * Excess savings with no takers return to households via placedTarget. */
export function matchSaving(
  options: Prospect[], output: number[], cost: number[], saving: number[],
) {
  const investment = new Array<number>(options.length);
  const sought = new Array<number>(options.length);
  let high = 0;
  for (let i = 0; i < options.length; i++) {
    const p = options[i]!;
    high = Math.max(high, p.yield / p.hurdle);
    sought[i] = Math.min(Math.max(0, cost[i]! - saving[i]!), externalOffer(p, output[i]!));
  }
  function balance(scarcity: number) {
    let net = 0;
    for (let i = 0; i < options.length; i++) {
      const s = saving[i]!;
      const placed = Math.min(cost[i]!, projectBudget(options[i]!, output[i]!, s, scarcity));
      net += placed - s;
      investment[i] = placed;
    }
    return net;
  }

  let low = 0, scarcity = 0;
  if (balance(0) > 0) {
    // At the highest relative return no country is a net borrower.
    // The total bid is continuous, nonincreasing and may have ties.
    for (let k = 0; k < 48; k++) {
      const mid = (low + high) / 2;
      if (balance(mid) > 0) low = mid;
      else high = mid;
    }
    balance(high);
    scarcity = high;
  }
  return { scarcity, investment, sought };
}
