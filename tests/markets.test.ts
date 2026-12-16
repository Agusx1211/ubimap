import { describe, expect, it } from 'vitest';
import { makeParams } from '../src/model/params';
import { assumptionsFor, countryQuote, enterpriseValue, financeEquity, holding, openingQuote, worldQuote } from '../src/model/equities';
import { investorBase, investorWeights, openingInvestments, participation } from '../src/model/finance';
import { employeeEarnings, officeWeight, taskUnits } from '../src/model/earnings';
import { allocateIncome, settleBudget } from '../src/model/budget';
import { type BusinessAccount } from '../src/model/capital';
import { ownershipBenchmark } from '../src/data/ownership';
import { valuation, checkValuations, globalValuation, valuationCount } from '../src/data/multiples';
import { COUNTRIES } from '../src/data/countries';
import { equityWeight } from '../src/data/benchmarks';
import { simulate } from '../src/model/engine';
import { country, sumOf, toyWorld } from './fixture';

const p = { ...makeParams().equity, pe: 20, yield: 0.02, listingBasis: 'profits' as const, entrantShare: 0.5 };
const b: BusinessAccount = { operating: 80, pending: 5, earnings: 5, investment: 8, depreciation: 5,
  gross: 11, taxes: 1, rents: 1, cashFlow: 2 };
const start = openingQuote(p);
const price = (over: Partial<BusinessAccount>, cfg = p) => countryQuote({ ...b, ...over }, b, b, start, 1, 1, cfg);

describe('opening market profiles', () => {
  it('reconstructs the aggregate from local country earnings and starting holdings', () => {
    checkValuations(new Set(COUNTRIES.map((c) => c.iso3)));
    expect(valuationCount).toBe(62);
    expect(valuation('USA')).toMatchObject({ pe: 23.13, yieldPct: 1.16 });
    const reports = COUNTRIES.map(({ iso3 }) => ({ w: equityWeight(iso3), v: valuation(iso3) }));
    expect(sumOf(reports.map(({ w, v }) => v ? w : 0))).toBeGreaterThan(0.99999);
    const pe = 1 / sumOf(reports.map(({ w, v }) => w / (v ?? globalValuation).pe));
    expect(pe).toBeCloseTo(globalValuation.pe, 2);
    const yieldPct = sumOf(reports.map(({ w, v }) => w * (v ?? globalValuation).yieldPct));
    expect(Math.abs(yieldPct - globalValuation.yieldPct)).toBeLessThan(0.01);
  });

  it('chains different starting multiples, keeping the global shock positive in low-yield markets', () => {
    const params = makeParams('base', {}, { endYear: 2028 });
    params.equity.discountShift = -0.03;
    const inputs = toyWorld();
    inputs[0]!.valuation = valuation('NZL');
    inputs[1]!.valuation = valuation('USA');
    const r = simulate(inputs, params);
    expect(r.issues.filter((i) => i.level === 'error')).toEqual([]);
    const ref = r.world[0]!.stock;
    expect(ref.earningsPerShare).toBeCloseTo(25 * (1 / 75.09 + 1 / 23.13 + 2 / params.equity.pe));
    expect(ref.dividend).toBeCloseTo((2.01 + 1.16 + 200 * params.equity.yield) / 4);
    expect(assumptionsFor(inputs[2]!, params.equity)).toBe(params.equity);
    const nz = assumptionsFor(inputs[0]!, params.equity);
    expect(1 / nz.pe + nz.discountShift).toBeGreaterThan(0);
    const q = countryQuote(b, b, b, openingQuote(nz), 1, 1, nz);
    expect(q.dividend).toBeCloseTo(q.earningsPerShare);
    expect(q.retained).toBeCloseTo(0);
    for (const w of r.world) expect(w.stock.price).toBeGreaterThan(0);
  });
});

describe('pricing an existing holding', () => {
  it('starts on the purchase date after the reference distribution', () => {
    expect(start.dividend).toBe(2);
    expect(holding(start, 100_000)).toEqual({ priceOnly: 100_000, reinvested: 100_000, heldAsCash: 100_000, cashPaid: 0, annualCash: 0 });
    for (const bad of [NaN, -100, Infinity]) expect(() => holding(start, bad)).toThrow();
    expect(holding(price({}), 0).reinvested).toBe(0);
  });

  it('uses the entire payout and reinvests it once at the close', () => {
    const row = { ...b, investment: b.depreciation };
    const a = price(row);
    expect(a.financing).toBe('returning_cash');
    expect(a.price).toBeCloseTo(100);
    expect(a.dividend).toBeCloseTo(5);
    const next = countryQuote(row, row, b, a, 1, 1, p);
    const h = holding(next, 100_000);
    expect(h.annualCash).toBeCloseTo(5_000);
    expect(h.heldAsCash).toBeCloseTo(110_000);
    expect(h.reinvested).toBeCloseTo(110_250);
  });

  it('allocates the difference between cash flow and distributions to new investors', () => {
    const normal = price({});
    expect(normal.financing).toBe('self_funded');
    const extra = price({ investment: 23 });
    expect(extra.financing).toBe('raising_equity');
    expect(extra.price).toBeCloseTo(normal.price);
    expect(extra.totalReturn).toBeCloseTo(normal.totalReturn);
    expect(extra.issuance * extra.price).toBeCloseTo(15);
    expect(100 * (extra.capitalization - normal.capitalization)).toBeCloseTo(15);
    expect(extra.capitalization * 100).toBeCloseTo(enterpriseValue(5, 5, p) + 23 - b.depreciation);
    const release = price({ investment: 0 });
    expect(release.retained).toBeCloseTo(-b.depreciation);
    expect(release.price).toBeCloseTo(95);
    expect(release.totalReturn).toBeCloseTo(normal.totalReturn);
  });

  it('neither gives away an IPO nor books its growth twice after a decline', () => {
    const growing = { ...b, earnings: 10, investment: 11 };
    const legacy = price(growing, { ...p, entrantShare: 0 });
    const newFirms = price(growing);
    expect(newFirms.listings).toBeCloseTo(1 / 3);
    expect(newFirms.capitalization).toBeCloseTo(legacy.capitalization);
    expect(newFirms.totalReturn).toBeCloseTo(legacy.totalReturn * 0.75);
    const drop = countryQuote(b, growing, b, newFirms, 1, 1, p);
    expect(drop.listings).toBe(0);
    expect(countryQuote(growing, b, b, drop, 1, 1, p).listings).toBe(0);
  });

  it('prices a shrinking business from surviving cash flows even when depreciation exceeds earnings capacity', () => {
    const year = { ...b, operating: 800, pending: 0, gross: 36, taxes: 3, depreciation: 40, earnings: -7, investment: 12, cashFlow: 21 };
    const prior = { ...openingQuote(p), normalized: 0.1 };
    const valued = countryQuote(year, year, b, prior, 1, 1, p);
    const basis = valued.basis;
    expect(basis.method).toBe('runoff');
    if (basis.method === 'reference') throw new Error('Expected repricing');
    expect(basis.replacement).toBeLessThan(0);
    expect(basis.survival).toBeCloseTo(0.95);
    // The cash available today is distributed once. Cash from next
    // year onward declines geometrically with the installed capital.
    let pv = 0;
    for (let t = 1; t <= 500; t++) pv += 33 * (0.95 / 1.05) ** t;
    expect(valued.dividend).toBe(21);
    expect(valued.price).toBeCloseTo(pv + 12, 8);
    expect(valued.totalReturn).toBeCloseTo(pv + 33, 8);
    const expand = countryQuote({ ...year, investment: 50, cashFlow: -17 }, year, b, prior, 1, 1, p);
    expect(expand.raised).toBe(17);
    expect(expand.totalReturn).toBeCloseTo(valued.totalReturn, 8);
    expect(expand.capitalization * 100).toBeCloseTo(pv + 50, 8);
  });

  it('does not reprice a low market-to-book company at inception merely because runoff is possible', () => {
    const opening = { ...b, operating: 500, pending: 100, depreciation: 25, gross: 31, investment: 25, cashFlow: 5 };
    const equal = countryQuote(opening, opening, opening, start, 1, 1, p);
    expect(equal.price).toBeCloseTo(100, 8);
    expect(equal.dividend).toBeCloseTo(5, 8);
    const shock = countryQuote(opening, opening, opening, start, 1, 1, { ...p, discountShift: 0.03 });
    expect(shock.price).toBeLessThan(equal.price);
    expect(shock.dividend).toBeCloseTo(equal.dividend);
  });

  it('charges losses to existing holders and responds to risk without changing cash flows', () => {
    const higherRisk = price({}, { ...p, discountShift: 0.02 });
    expect(higherRisk.price).toBeLessThan(price({}).price);
    expect(higherRisk.dividend).toBe(price({}).dividend);
    const losing = price({ earnings: -3, investment: 5 });
    expect(losing.raised).toBeCloseTo(3);
    expect(losing.dividend).toBe(0);
    expect(losing.price).toBeLessThan(100);
    expect(enterpriseValue(1, 10, p)).toBeGreaterThan(enterpriseValue(1, 2, p));
    expect(() => countryQuote(b, b, { ...b, earnings: 0 }, start, 1, 1, p)).toThrow(/opening earnings/);
  });

  it('deflates profits and book values before crediting real growth', () => {
    const doubled = Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v * 2])) as unknown as BusinessAccount;
    const x = countryQuote(doubled, b, b, start, 2, 1, p);
    expect(x.price).toBeCloseTo(price({}).price);
    expect(x.listings).toBeCloseTo(0);
    expect(x.totalReturn).toBeCloseTo(price({}).totalReturn);
  });

  it('keeps projects under construction as assets through a profit slump and a risk shock', () => {
    const first = { ...b, operating: 160, pending: 42, earnings: 5 };
    const previous = { ...openingQuote(p), normalized: 1.9 };
    const year = { ...first, pending: 3, earnings: -0.5, investment: 4.5 };
    const x = countryQuote(year, first, first, previous, 1, 1, { ...p, discountShift: 0.05 });
    const empty = countryQuote({ ...year, pending: 0 }, first, first, previous, 1, 1, { ...p, discountShift: 0.05 });
    expect(x.price).toBeGreaterThan(0);
    expect(empty.price).toBeGreaterThan(0);
    expect(x.price - empty.price).toBeCloseTo(3 * 100 / 202);
    expect(x.cashPaid).toBe(0);
  });

  it('uses yesterday’s holdings for returns and closing capitalizations for new weights', () => {
    const before = [{ ...start, weight: 0.9 }, { ...start, weight: 0.1 }];
    const now = [{ ...start, price: 90, capitalization: 0.9, dividend: 5 }, { ...start, price: 200, capitalization: 8, dividend: 1 }];
    const q = worldQuote(start, before, now, [0.9, 0.1]);
    expect(q.price).toBeCloseTo(101);
    expect(q.dividend).toBeCloseTo(4.6);
    expect(q.totalReturn).toBeCloseTo(105.6);
    expect(q.capitalization).toBeCloseTo(1.61);
  });

  it('balances firm financing across loss, replacement and investment regimes', () => {
    for (const earnings of [-7, 0, 7]) for (const net of [-10, -1, 0, 4, 10]) {
      const flow = financeEquity(earnings, net, 0.35);
      expect(flow.retained + flow.raised).toBeCloseTo(net);
      expect(flow.dividend).toBeGreaterThanOrEqual(0);
      expect(flow.raised).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('foreign holdings and multinational firms', () => {
  it('uses gross investment receipts and reports missing countries explicitly', () => {
    const usa = ownershipBenchmark('USA')!;
    expect(usa.year).toBe(2025);
    expect(usa.received.total - usa.paid.total).toBe(-24_884_000_000);
    expect(ownershipBenchmark('SGP')!.year).toBeUndefined();
    expect(ownershipBenchmark('SGP')!.received.total).toBeGreaterThan(0);
    expect(ownershipBenchmark('CUB')).toBeUndefined();
    expect(ownershipBenchmark('ISL')!.paid.direct).toBe(0);
  });

  it('balances every payment with a nonresident receipt, including reciprocal stakes', () => {
    const paid = [10, 25, 30, 35], received = [40, 35, 25, 0], earnings = [100, 120, 110, 75];
    const weights = investorWeights(received, paid);
    const shares = paid.map((x, i) => x / (earnings[i]! + received[i]!));
    const result = participation(weights, shares)(earnings);
    for (const [i, x] of result.paid.entries()) {
      expect(x).toBeCloseTo(paid[i]!, 9);
      expect(result.received[i]).toBeCloseTo(received[i]!, 9);
    }
    const change = participation(weights, shares)([300, 120, 110, 75]);
    expect(change.received[1]!).toBeGreaterThan(received[1]!);
    expect(sumOf(change.paid)).toBeCloseTo(sumOf(change.received), 9);
    expect(() => investorWeights([9, 1], [6, 4])).toThrow(/nonresident/);
    expect(() => participation([0.5, 0.5], [1, 1])).toThrow(/Circular/);
  });

  it('keeps public proceeds inside the gross receipts and charges only incremental claims to new financing', () => {
    const inputs = toyWorld(), initial = openingInvestments(inputs, 0.03);
    const treasury = initial.accounts[1]!;
    expect(treasury.sovereign).toBeCloseTo(9e9);
    expect(treasury.received).toBe(treasury.sovereign);
    expect(treasury.paid).toBeCloseTo(3e9);
    const owners = investorBase(initial, inputs.map(() => ({ ...b, earnings: 3e10 })));
    const zero = inputs.map(() => ({ phase: 'clear' as const }));
    const payout = [0.5, 0.5, 0.5, 0.5], equity = [1, 1, 1, 1];
    const profits = inputs.map(() => 3e10);
    const opening = owners.annual(zero, payout, equity)(profits);
    for (const [i, x] of opening.income.entries()) expect(x / 1e9).toBeCloseTo(initial.income[i]! / 1e9, 9);
    const next = owners.annual([{ phase: 'issuing', debt: 10e9, service: 5e8, equity: 10e9, share: 0.1 },
      { phase: 'clear' }, { phase: 'holding', value: 20e9 }, { phase: 'clear' }], payout, equity)(profits);
    expect(next.accounts[0]!.fundingOut).toBeGreaterThan(0);
    expect(next.accounts[2]!.fundingIn).toBeCloseTo(next.accounts[0]!.fundingOut);
    expect(Math.abs(sumOf(next.income))).toBeLessThan(1e-4);
  });

  it('moves affiliates to parent markets without creating global profits or investment', () => {
    const companies = ['USA', 'CAN', 'NOR', 'GBR', 'DEU', 'IRL', 'CHE', 'JPN'].map((iso) =>
      country(iso, { ownership: ownershipBenchmark(iso) }));
    const opening = openingInvestments(companies, 0.03);
    const local = companies.map((_, i) => ({ ...b, earnings: (i + 1) * 1e12, investment: 12 + i }));
    const parents = investorBase(opening, local).issuers(local);
    expect(parents[0]!.earnings).not.toBe(local[0]!.earnings);
    for (const key of ['earnings', 'operating', 'investment'] as const) {
      expect(sumOf(parents.map((x) => x[key])) / sumOf(local.map((x) => x[key]))).toBeCloseTo(1, 12);
    }
  });
});

describe('workers, wages and transfers', () => {
  it('matches the opening worker counts, earnings premium and mean employee pay independently', () => {
    const c = country('AAA', { pay: { mean: 40_000, premium: 2, employeeOfficeFraction: 0.6 } });
    expect(officeWeight(c)).toBeCloseTo(0.8 / 1.4);
    const pay = employeeEarnings(c, 0.4, 20, 10, 10, 1);
    expect(pay.office).toBe(50_000);
    expect(pay.physical).toBe(25_000);
    expect(pay.mean).toBe(40_000);
    const deflated = employeeEarnings(c, 0.4, 20, 10, 10, 2);
    expect(deflated.mean).toBe(20_000);
    expect(employeeEarnings(c, 0.2, 20, 10, 10, 1).mean).toBeLessThan(pay.mean);
  });

  it('does not clone local productivity when identical robots are deployed', () => {
    const workers = [country('AAA'), country('BBB')];
    const u = taskUnits(workers, [2e12, 1e12], 0.35);
    expect(u.office[0]!.perPerson).toBeGreaterThan(u.office[1]!.perPerson * 2);
    expect(sumOf([...u.office, ...u.physical].map((x) => x.initial))).toBeCloseTo(2 * workers[0]!.laborForce);
  });

  it('distinguishes balanced, borrowing, shortfall and surplus budgets', () => {
    expect(settleBudget(40, 2, 10, 10, 0, 0).account.state).toBe('balanced');
    expect(settleBudget(40, 2, 10, 7, 3, 0).account.state).toBe('borrowing');
    const cut = settleBudget(40, 2, 10, 6, 2, 0);
    expect(cut.shortfall).toBe(2);
    expect(cut.account.state).toBe('shortfall');
    const surplus = settleBudget(40, 2, 10, 20, 0, 7);
    expect(surplus.account.state).toBe('surplus');
    expect(surplus.account.repaid).toBe(3);
  });

  it('solves housing, taxes and borrowing for the current year', () => {
    for (const revenue of [5, 9.5, 20]) {
      const x = { revenue, income: 100, obligations: 12, housingShare: 0.2, ordinaryTax: 0.1, savingRate: 0.25,
        transfer: 1, payoutRate: 0.8, borrowingLimit: 3, placed: 0.9 };
      const { consumption, borrowed } = allocateIncome(x);
      const y = x.income + x.housingShare * consumption;
      const balance = x.revenue + x.ordinaryTax * x.housingShare * consumption - x.obligations;
      expect(borrowed).toBeCloseTo(Math.max(0, Math.min(-balance, x.borrowingLimit)));
      const savings = x.savingRate * (y - x.payoutRate * Math.max(0, balance)) - borrowed;
      expect(consumption).toBeCloseTo(y + x.transfer - x.placed * savings);
    }
  });
});
