/** Net financing created during the scenario. Opening cross-holdings
 * have a separate, gross ownership network. A country can switch sides
 * only after it has repaid its liabilities or sold its accumulated units. */
export type Position =
  | { phase: 'clear' }
  | { phase: 'holding'; value: number }
  | { phase: 'issuing'; debt: number; service: number; equity: number; share: number };

export interface Terms {
  /** Portion of each new dollar seeking an ordinary equity stake. */
  stock: number;
  /** Real annual rate on this year's new project debt. */
  rate: number;
  /** Closing market value of local residual earnings rights. */
  value: number;
  /** Price return of one unit, including no distributions, in general goods. */
  relative: number;
}

export function position(p: Position) {
  switch (p.phase) {
    case 'clear': return 0;
    case 'holding': return p.value;
    case 'issuing': return -p.debt - p.equity;
  }
}

/** Existing owners are accounted for upstream. Interest is senior
 * within the residual and limited to actual earnings. Forgone interest
 * is not capitalized. Only distributed earnings reach portfolio holders. */
export function financingPayment(p: Position, available: number, payout: number) {
  if (p.phase !== 'issuing' || available <= 0) return 0;
  const coupon = Math.min(available, p.service);
  return coupon + (available - coupon) * p.share * payout;
}

/** Mark existing shares first, then execute purchases and redemptions
 * at the close. A repayment retires the same fraction of each contract.
 * Additional funding beyond the available equity must take debt form. */
export function settlePosition(p: Position, account: number, gain: number, terms: Terms): Position {
  const net = position(p) + gain + account;
  if (net > 0) return { phase: 'holding', value: net };
  if (net === 0) return { phase: 'clear' };
  const existing = p.phase === 'issuing' ? p : undefined;
  const marked = (existing?.equity ?? 0) * terms.relative;
  const remaining = marked + (existing?.debt ?? 0);
  const fraction = remaining ? Math.min(1, -net / remaining) : 0;
  const increase = Math.max(0, -net - remaining);
  const issued = Math.min(terms.stock * increase, Math.max(0, terms.value - marked));
  const service = (existing?.service ?? 0) * fraction + (increase - issued) * terms.rate;
  const equity = Math.min(-net, marked * fraction + issued);
  const share = terms.value > 0 ? Math.min(1, equity / terms.value) : 0;
  return { phase: 'issuing', debt: -net - equity, equity, service, share };
}

/** A domestic rise in the price of an outstanding foreign-held share is
 * an equal gain to the pool of nonresident investors. Lenders hold the
 * same diversified basket. New inflows never receive a past price gain. */
export function closeClaims(previous: Position[], accounts: number[], terms: Terms[]) {
  let lent = 0, gains = 0;
  const revaluation = previous.map((p, i) => {
    if (p.phase === 'holding') lent += p.value;
    if (p.phase !== 'issuing') return 0;
    const gain = p.equity * (terms[i]!.relative - 1);
    gains += gain;
    return -gain;
  });
  const updated = previous.map((p, i) => {
    if (p.phase === 'holding') revaluation[i] = p.value / lent * gains;
    return settlePosition(p, accounts[i]!, revaluation[i]!, terms[i]!);
  });
  return { revaluation, updated };
}

export function financingFlows(p: Position, gain: number, account: number, paid: number) {
  const inflow = Math.max(0, -account);
  const outflow = Math.max(0, account);
  const marked = position(p) + gain;
  const redeemed = Math.min(inflow, Math.max(0, marked));
  const repaid = Math.min(outflow, Math.max(0, -marked));
  const interest = p.phase === 'issuing' ? Math.min(p.service, paid) : 0;
  return {
    redeemed, repaid, raised: inflow - redeemed, lent: outflow - repaid, interest, dividends: paid - interest,
  };
}
