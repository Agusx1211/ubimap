import { describe, expect, it } from 'vitest';
import { closeClaims, financingFlows, financingPayment, position, settlePosition, type Position, type Terms } from '../src/model/claims';
import { fundingMix } from '../src/data/external';
import { COUNTRIES } from '../src/data/countries';

const zero: Position = { phase: 'clear' };
const terms = (relative = 1): Terms => ({ stock: 0.4, value: 200 * relative, rate: 0.05, relative });
const initial = () => closeClaims([zero, zero, zero], [-100, 25, 75], [terms(), terms(), terms()]);

describe('investment contracts after the opening year', () => {
  it('distinguishes direct and portfolio equity from all other claims, with explicit sources', () => {
    const rows = COUNTRIES.map((c) => fundingMix(c.iso3));
    expect(rows.filter((x) => x.source === 'IMF')).toHaveLength(84);
    expect(rows.filter((x) => x.source === 'EWN')).toHaveLength(17);
    expect(rows.filter((x) => x.source === 'median')).toHaveLength(1);
    expect(rows.every((x) => x.equity >= 0 && x.equity <= 1)).toBe(true);
    expect(fundingMix('USA').equity).toBeCloseTo((12641.7 + 22113.4) / (14476.4 + 38201.5 + 10186.6), 4);
  });
  it('buys at the close and pays from available proceeds only, servicing debt first', () => {
    const a = initial(), p = a.updated[0]!;
    expect(p).toEqual({ phase: 'issuing', debt: 60, service: 3, equity: 40, share: 0.2 });
    expect(a.revaluation).toEqual([0, 0, 0]);
    expect(financingPayment(zero, 50, 0.5)).toBe(0);
    expect(financingPayment(p, -10, 0.5)).toBe(0);
    expect(financingPayment(p, 2, 0.5)).toBe(2);
    expect(financingPayment(p, 53, 0.5)).toBe(8);
    expect(financingFlows(p, 0, 0, 8)).toMatchObject({ interest: 3, dividends: 5 });
  });
  it('revalues existing units, gives no past return to new buyers and dilutes a stake on new issuance', () => {
    const a = initial();
    const b = closeClaims(a.updated, [-50, 50, 0], [terms(2), terms(10), terms(0.1)]);
    expect(b.revaluation).toEqual([-40, 10, 30]);
    expect(b.updated.map(position)).toEqual([-190, 85, 105]);
    expect(b.updated[0]).toEqual({ phase: 'issuing', debt: 90, service: 4.5, equity: 100, share: 0.25 });
    const c = settlePosition(b.updated[0]!, 0, 0, { ...terms(), value: 800 });
    expect(c).toMatchObject({ equity: 100, share: 0.125 });
  });
  it('shares losses and redemptions while preserving prior coupon terms', () => {
    const a = initial();
    const b = closeClaims(a.updated, [40, -10, -30], [{ ...terms(0.5), rate: 0.15 }, terms(), terms()]);
    expect(b.revaluation).toEqual([20, -5, -15]);
    expect(b.updated.map(position)).toEqual([-40, 10, 30]);
    expect(b.updated[0]).toMatchObject({ equity: 10, debt: 30, service: 1.5, share: 0.1 });
    expect(financingFlows(a.updated[1]!, -5, -10, 0)).toMatchObject({ redeemed: 10, raised: 0 });
  });
  it('net flows can close a position and move a country to the opposite side of the pool', () => {
    const [issuer, lender] = initial().updated;
    expect(settlePosition(issuer!, 100, 0, terms())).toEqual(zero);
    expect(settlePosition(lender!, -25, 0, terms())).toEqual(zero);
    expect(settlePosition(issuer!, 115, 0, terms())).toEqual({ phase: 'holding', value: 15 });
    expect(settlePosition(lender!, -50, 0, terms())).toMatchObject({ debt: 15, equity: 10 });
    expect(financingFlows(issuer!, 0, 115, 0)).toMatchObject({ repaid: 100, lent: 15 });
    expect(financingFlows(lender!, 0, -50, 0)).toMatchObject({ redeemed: 25, raised: 25 });
  });
  it('does not sell the same residual profit twice', () => {
    const p = settlePosition(zero, -100, 0, { ...terms(), value: 20 });
    expect(p).toMatchObject({ phase: 'issuing', debt: 80, equity: 20, share: 1 });
    expect(financingPayment(p, 20, 1)).toBe(20);
  });
});
