import { FIRST_YEAR, LAST_YEAR } from './horizon';

/** The example buys a broad basket at a year-end close. Contributions
 * are constant in 2026 dollars and arrive at each later close. */
export interface Schedule {
  buy: number;
  annual: number;
  feeBps: number;
}
export interface Investment {
  investment: number;
  schedule?: Schedule;
}

export const lumpSum: Readonly<Schedule> = Object.freeze({ buy: FIRST_YEAR, annual: 0, feeBps: 0 });

export interface FundSeries {
  etf: number[];
  dividend: number[];
}

export interface Position {
  phase: 'waiting' | 'purchase' | 'holding';
  year: number;
  /** New deposits and total capital supplied by the investor. */
  deposit: number;
  principal: number;
  /** Cash choice. Distribution units exclude the deposit at this close. */
  payoutUnits: number;
  cashUnits: number;
  priceOnly: number;
  annualCash: number;
  cashPaid: number;
  heldAsCash: number;
  cashFees: number;
  /** Accumulation choice. Changes below sum exactly to closing wealth
   * when deposits and the cost of fees are included once. */
  units: number;
  reinvested: number;
  capitalGains: number;
  payouts: number;
  fees: number;
  /** Net wealth multiple for one dollar deposited on the purchase date. */
  multiple: number;
}

const uninvested = (year: number): Position => ({
  phase: 'waiting', year, principal: 0, deposit: 0, payoutUnits: 0, cashUnits: 0, priceOnly: 0,
  annualCash: 0, cashPaid: 0, heldAsCash: 0, cashFees: 0,
  units: 0, reinvested: 0, capitalGains: 0, payouts: 0, fees: 0, multiple: 1,
});

function advance(
  prior: Position, initial: number, schedule: Schedule, previous: number, price: number, dividend: number,
): Position {
  const year = prior.year + 1;
  switch (prior.phase) {
    case 'waiting':
      if (year < schedule.buy) return uninvested(year);
      if (year !== schedule.buy) throw new RangeError('Purchase is outside the series');
      return { ...uninvested(year), phase: 'purchase', principal: initial, deposit: initial,
        cashUnits: initial / price, priceOnly: initial, heldAsCash: initial, units: initial / price, reinvested: initial };
    case 'purchase':
    case 'holding': {
      // Approximate fund expenses by redeeming units at the previous
      // close. Remaining units get the change in price and this year's
      // distribution. Only then can new money buy shares at the close.
      const fee = schedule.feeBps / 10_000, deposit = schedule.annual;
      const payoutUnits = prior.cashUnits * (1 - fee);
      const annualCash = payoutUnits * dividend;
      const cashUnits = payoutUnits + deposit / price;
      const priceOnly = cashUnits * price;
      const cashPaid = prior.cashPaid + annualCash;
      const rolling = prior.units * (1 - fee);
      const units = rolling + (rolling * dividend + deposit) / price;
      return {
        phase: 'holding', year, deposit, principal: prior.principal + deposit,
        payoutUnits, cashUnits, priceOnly, annualCash, cashPaid, heldAsCash: priceOnly + cashPaid,
        cashFees: prior.cashFees + prior.priceOnly * fee,
        units, reinvested: units * price,
        capitalGains: prior.capitalGains + rolling * (price - previous),
        payouts: prior.payouts + rolling * dividend, fees: prior.fees + prior.reinvested * fee,
        multiple: prior.multiple * (1 - fee) * (price + dividend) / previous,
      };
    }
  }
}

export function holdings(market: FundSeries, plan: Investment): Position[] {
  const { investment, schedule = lumpSum } = plan;
  if (!(Number.isFinite(investment) && investment >= 0 && Number.isFinite(schedule.annual) && schedule.annual >= 0 &&
    Number.isInteger(schedule.buy) && schedule.buy >= FIRST_YEAR && schedule.buy <= LAST_YEAR &&
    Number.isInteger(schedule.feeBps) && schedule.feeBps >= 0 && schedule.feeBps < 10_000)) {
    throw new RangeError('Check purchase date, deposits and fund expenses');
  }
  if (market.etf.length !== market.dividend.length || !market.etf.length ||
    !market.etf.every((x) => Number.isFinite(x) && x > 0) ||
    !market.dividend.every((x) => Number.isFinite(x) && x >= 0)) throw new RangeError('Invalid fund history');
  let prior = uninvested(FIRST_YEAR - 1);
  return market.etf.map((price, i) => {
    prior = advance(prior, investment, schedule, market.etf[i - 1] ?? price, price, market.dividend[i]!);
    return prior;
  });
}

/** Constant annual yield that takes precisely these deposits to this
 * ending balance. With no withdrawals the solution is monotone. */
export function moneyWeightedReturn(close: Position, { investment, schedule = lumpSum }: Investment): number | undefined {
  const n = close.year - schedule.buy;
  if (n <= 0 || !close.principal || (investment === 0 && n === 1)) return undefined;
  if (!schedule.annual) return (close.reinvested / investment) ** (1 / n) - 1;
  const balance = (factor: number) => {
    let v = investment;
    for (let i = 0; i < n; i++) v = v * factor + schedule.annual;
    return v;
  };
  let low = 0, high = 1;
  while (balance(high) < close.reinvested) high *= 2;
  for (let i = 0; i < 64; i++) {
    const mid = (low + high) / 2;
    if (balance(mid) < close.reinvested) low = mid;
    else high = mid;
  }
  return (low + high) / 2 - 1;
}
