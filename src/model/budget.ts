import type { CountryInput } from './types';
import type { Params } from './params';

export interface FinancingLimit {
  /** Interest on the outstanding stock, plus a cap on newly issued domestic bonds. */
  interest: number;
  limit: number;
}

export type BudgetState = 'balanced' | 'surplus' | 'borrowing' | 'shortfall';

export interface PublicAccount {
  state: BudgetState;
  debt: number;
  interest: number;
  borrowed: number;
  repaid: number;
}

/**
 * The spending envelope already includes interest. Isolate the positive net
 * charge to avoid adding it twice. Countries with net interest income report
 * that as public revenue. Only new issuance is modeled as domestic financing.
 */
export function financingLimit(c: CountryInput, debt: number, lastGdp: number, elapsed: number, p: Params, couponShift = 0): FinancingLimit {
  const policy = p.publicFinance;
  const openingShare = c.publicDebtShare;
  const initialRate = openingShare > 0 ? c.interestShare / openingShare : 0;
  const longRunRate = policy.realRate + (1 - c.fiscalCapacity) * policy.riskSpread;
  const coupon = longRunRate + (initialRate - longRunRate) * Math.pow(0.5, elapsed / policy.refinancingHalfLife);
  const ceiling = Math.max(openingShare, policy.stockCap * c.fiscalCapacity) * lastGdp;
  return {
    interest: debt * Math.max(0, coupon + couponShift),
    limit: Math.max(0, Math.min(ceiling - debt, policy.flowCap * Math.sqrt(c.fiscalCapacity) * lastGdp)),
  };
}

export interface Allocation {
  /** Income, excluding housing. Housing income is a fixed fraction of spending. */
  income: number;
  revenue: number;
  housingShare: number;
  ordinaryTax: number;
  /** Required spending on public programs and interest before UBI. */
  obligations: number;
  borrowingLimit: number;
  savingRate: number;
  placed: number;
  payoutRate: number;
  /** External transfer under a common regional payment. */
  transfer: number;
}

/**
 * C = Y + transfer − placed × [s × (Y − domestic UBI) − borrowing].
 * Y and tax revenue both contain a multiple of C through housing. Solve the
 * three linear regions (surplus, borrowing and rationing) exactly. Domestic
 * borrowing crowds out investment and can never be used to increase UBI.
 */
export function allocateIncome(x: Allocation) {
  const rate = x.savingRate * x.placed;
  const rentTax = x.ordinaryTax * x.housingShare;
  const gap = x.obligations - x.revenue;
  const numerator = (1 - rate) * x.income + x.transfer;
  const denominator = 1 - (1 - rate) * x.housingShare;
  const neutral = numerator / denominator;
  if (gap <= rentTax * neutral) {
    const propensity = rate * x.payoutRate;
    const consumption = (numerator - propensity * gap) / (denominator - propensity * rentTax);
    return { consumption, borrowed: 0 };
  }
  const financed = (numerator + x.placed * gap) / (denominator + x.placed * rentTax);
  const ifNoSavings = (x.income + x.transfer) / (1 - x.housingShare);
  const maxSavings = x.savingRate * (x.income + x.housingShare * ifNoSavings);
  const borrowed = Math.max(0, Math.min(gap - rentTax * financed, x.borrowingLimit, maxSavings));
  return { consumption: (numerator + x.placed * borrowed) / denominator, borrowed };
}

/** Pay down debt only with residual cash after the domestic UBI contribution. */
export function settleBudget(debt: number, interest: number, obligations: number, revenue: number, borrowed: number, contribution: number) {
  const balance = revenue - obligations;
  const shortfall = Math.max(0, -balance - borrowed);
  const repaid = Math.max(0, Math.min(debt, balance - contribution));
  const tolerance = 1e-10 * Math.max(1, revenue, obligations);
  const state: BudgetState = shortfall > tolerance ? 'shortfall' : borrowed > tolerance ? 'borrowing' :
    balance > tolerance ? 'surplus' : 'balanced';
  const account: PublicAccount = { state, debt, interest, borrowed, repaid };
  return { account, shortfall };
}
