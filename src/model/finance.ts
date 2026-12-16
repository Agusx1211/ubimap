import { financingPayment, type Position } from './claims';
import type { BusinessAccount } from './capital';
import type { CountryInput } from './types';

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
const dot = (xs: number[], ys: number[]) => xs.reduce((s, x, i) => s + x * ys[i]!, 0);

export interface CrossBorder {
  /** Earnings from ownership and income on other claims held in 2026. */
  equityIn: number;
  equityOut: number;
  otherIn: number;
  otherOut: number;
  /** Earnings on net new cross-border financing since the start. */
  fundingIn: number;
  fundingOut: number;
  /** Included in the above receipts, credited to the treasury. */
  sovereign: number;
  received: number;
  paid: number;
}

/** Balance the net positions of surplus and deficit countries. Their
 * adjusted net earnings keep their sign. Gross flows common to the two
 * sides of a balance sheet survive unchanged. This avoids assigning a
 * large windfall to a financial centre just because it has high turnover. */
function matchTotals(incoming: number[], outgoing: number[]) {
  const net = incoming.map((x, i) => x - outgoing[i]!);
  const gross = incoming.map((x, i) => Math.min(x, outgoing[i]!));
  const surplus = sum(net.map((x) => Math.max(0, x)));
  const deficit = sum(net.map((x) => Math.max(0, -x)));
  const amount = Math.sqrt(surplus * deficit);
  return {
    received: gross.map((x, i) => x + (surplus ? Math.max(0, net[i]!) * amount / surplus : 0)),
    paid: gross.map((x, i) => x + (deficit ? Math.max(0, -net[i]!) * amount / deficit : 0)),
  };
}

/** Only treat the amount supported by both sides of the sample as
 * identified equity. Unclassified investment income stays in the total. */
function matchComponent(incoming: number[], outgoing: number[], budget: ReturnType<typeof matchTotals>) {
  const a = incoming.map((x, i) => Math.min(x, budget.received[i]!));
  const b = outgoing.map((x, i) => Math.min(x, budget.paid[i]!));
  const inward = sum(a), outward = sum(b);
  const amount = Math.min(inward, outward);
  return {
    received: a.map((x) => inward ? x * (amount / inward) : 0),
    paid: b.map((x) => outward ? x * (amount / outward) : 0),
  };
}

function payments(
  equityIn: number[], equityOut: number[], other: ReturnType<typeof matchTotals>, publicShare: number[],
  fundingIn?: number[], fundingOut?: number[],
) {
  const accounts: CrossBorder[] = equityIn.map((x, i) => {
    const received = x + other.received[i]!;
    return {
      equityIn: x, equityOut: equityOut[i]!, otherIn: other.received[i]!, otherOut: other.paid[i]!,
      fundingIn: fundingIn?.[i] ?? 0, fundingOut: fundingOut?.[i] ?? 0,
      sovereign: received * publicShare[i]!, received: received + (fundingIn?.[i] ?? 0),
      paid: equityOut[i]! + other.paid[i]! + (fundingOut?.[i] ?? 0),
    };
  });
  return { accounts, income: accounts.map((x) => x.received - x.paid), sovereign: accounts.map((x) => x.sovereign) };
}

/** A fund is already included in the country's overseas assets. Its
 * income is a subset of receipts, even where the private sector owes
 * more abroad than the entire public fund. */
export function openingInvestments(inputs: CountryInput[], fallbackYield: number) {
  const data = inputs.map((c) => {
    const gross = Math.max(c.ownership?.grossAssets ?? 0, c.sovereignFund, c.netForeignAssets);
    const fund = gross > 0 ? c.sovereignFund / gross : 0;
    const fallback = (stock: number) => ({ total: stock * fallbackYield, direct: 0, portfolio: stock * fallbackYield });
    const asset = c.ownership?.received ?? fallback(gross);
    const liability = c.ownership?.paid ?? fallback(gross - c.netForeignAssets);
    return { asset, liability, fund };
  });
  const total = matchTotals(data.map((x) => x.asset.total), data.map((x) => x.liability.total));
  const equity = matchComponent(data.map((x) => x.asset.direct + x.asset.portfolio),
    data.map((x) => x.liability.direct + x.liability.portfolio), total);
  const other = {
    received: total.received.map((x, i) => x - equity.received[i]!),
    paid: total.paid.map((x, i) => x - equity.paid[i]!),
  };
  const publicShare = data.map((x) => x.fund);
  const direct = matchComponent(data.map((x) => x.asset.direct), data.map((x) => x.liability.direct), equity);
  return {
    ...payments(equity.received, equity.paid, other, publicShare),
    direct, equity, other, publicShare,
  };
}
type Opening = ReturnType<typeof openingInvestments>;

/** Fit investor weights excluding a country's own payments. Each issuer
 * pays the other countries in proportion to these weights. The fitted
 * inward totals and outward totals agree at the benchmark. */
export function investorWeights(received: number[], paid: number[]) {
  const total = sum(received);
  if (!total) return received.map(() => 0);
  let weights = received.map((x) => x / total);
  if (weights.some((x, i) => x > 1 - paid[i]! / total + 1e-10)) {
    throw new RangeError('Cross-border receipts exceed all nonresident payments');
  }
  for (let k = 0; k < 100; k++) {
    const payments = paid.map((x, i) => x ? x / (1 - weights[i]!) : 0);
    const gross = sum(payments);
    const updated = received.map((x, i) => x ? x / (gross - payments[i]!) : 0);
    const norm = sum(updated);
    const next = updated.map((x) => x / norm);
    if (next.every((x, i) => Math.abs(x - weights[i]!) < 1e-13)) return next;
    weights = next;
  }
  throw new RangeError('Investor allocation failed to balance');
}

/** A parent can itself have foreign owners. For each economy i, payments
 * are s_i (earnings_i + receipts_i), where receipts_i are w_i times
 * the pooled gross payout excluding i itself. Substitution gives one
 * linear equation for the pool, even with reciprocal ownership. */
export function participation(weights: number[], shares: number[]) {
  const entitled = shares.map((s, i) => {
    const w = weights[i]!;
    if (!(s >= 0 && s <= 1) || (w === 1 && s > 0)) throw new RangeError('Invalid ownership claim');
    return s ? s / (1 - w + s * w) : 0;
  });
  const residual = 1 - dot(weights, entitled);
  if (!(residual > 0)) throw new RangeError('Circular ownership leaves no ultimate owners');
  return (earnings: number[]) => {
    const gross = dot(entitled, earnings) / residual;
    const paid = new Array<number>(earnings.length);
    const received = new Array<number>(earnings.length);
    for (let i = 0; i < earnings.length; i++) {
      const w = weights[i]!;
      const charge = entitled[i]! * (earnings[i]! + w * gross);
      received[i] = w * (gross - charge);
      paid[i] = (1 - w) * charge;
    }
    return { paid, received };
  };
}

export function investorBase(opening: Opening, business: BusinessAccount[]) {
  const shares = (paid: number[]) => paid.map((x, i) => {
    const available = Math.max(0, business[i]!.earnings) + opening.accounts[i]!.received;
    return x > 0 ? Math.min(1, x / available) : 0;
  });
  const parents = opening.direct;
  const direct = participation(investorWeights(parents.received, parents.paid), shares(parents.paid));
  const exposure = shares(opening.equity.paid);
  const holders = investorWeights(opening.equity.received, opening.equity.paid);

  /** Assign each part of the subsidiary's operating book, taxes, earnings
   * and new invoices to its parent once. A portfolio investor does not
   * change where the company is listed. Keep the opening geography of
   * parent companies fixed when regional profitability changes. */
  function issuers(local: BusinessAccount[]) {
    const adjusted = local.map((b) => ({ ...b }));
    for (const key of Object.keys(local[0]!) as (keyof BusinessAccount)[]) {
      const { received, paid } = direct(local.map((x) => x[key]));
      for (let i = 0; i < local.length; i++) adjusted[i]![key] += received[i]! - paid[i]!;
    }
    return adjusted;
  }

  /** Equity already held at inception participates in current operating
   * profits, diluted by subsequent issues. Other opening investment income
   * remains at its benchmark flow. Only lending after 2026 creates new
   * principal. Those additional claims pay interest on new project
   * debt and distributed earnings on equity bought at market prices. */
  function annual(newPositions: Position[], payout: number[], sharesOutstanding: number[]) {
    const ownership = participation(holders, exposure.map((x, i) => x / sharesOutstanding[i]!));
    const lent = newPositions.map((x) => x.phase === 'holding' ? x.value : 0);
    const funding = sum(lent);
    return (earnings: number[]) => {
      const profits = earnings.map((x, i) => Math.max(0, x) + opening.other.received[i]!);
      const equity = ownership(profits);
      const fundingOut = newPositions.map((x, i) => {
        if (x.phase !== 'issuing' || !funding) return 0;
        const residual = Math.max(0, profits[i]! + equity.received[i]! - equity.paid[i]! - opening.other.paid[i]!);
        return financingPayment(x, residual, payout[i]!);
      });
      const rate = funding ? sum(fundingOut) / funding : 0;
      return payments(equity.received, equity.paid, opening.other, opening.publicShare, lent.map((x) => x * rate), fundingOut);
    };
  }
  return { issuers, annual };
}

