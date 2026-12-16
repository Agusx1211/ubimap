import { describe, expect, it } from 'vitest';
import history from '../data/history/us-equities.json';
import ipo from '../data/history/listings.json';
import { checkListings, STEADY_ENTRY, listingEvidence } from '../src/data/listings';
import { listingAudit } from '../src/analysis/listings';
import { readScenario, scenarioKey, scenarioParams, standard, summarize } from '../src/app/scenario';
import { entryComparison, entryCsv, preset } from '../src/app/entry-report';
import { publication } from '../src/app/snapshots';
import { makeParams } from '../src/model/params';
import { simulate } from '../src/model/engine';
import { entryPath } from '../src/model/entry-path';
import { closeMarket, countryQuote, openingQuote, marketWeights, type Close } from '../src/model/equities';
import { LISTING_BASES, type ListingRule } from '../src/model/listings';
import type { CountryYear } from '../src/model/types';
import { toyWorld } from './fixture';

describe('the private value brought into a fund', () => {
  it('uses the preceding investment net of wear, including assets waiting to enter service', () => {
    const p = makeParams().equity;
    expect(p).toMatchObject({ listingBasis: 'investment', entrantShare: 0.25 });
    const b = { operating: 80, pending: 20, earnings: 6, investment: 21, depreciation: 5, gross: 12, taxes: 1, rents: 1, cashFlow: -10 };
    const close = { ...b, operating: 96, earnings: 4, investment: 12 };
    const quote = (rule: ListingRule, earlier = b) => countryQuote(close, earlier, b, openingQuote(p), 1, 1, { ...p, ...rule });
    const paid = quote(p);
    expect(paid.listings).toBeCloseTo(1.16 ** 0.25 - 1, 13);
    expect(quote(p, { ...b, investment: 3 }).listings).toBe(0);
    expect(quote(preset('steady')).listings).toBeCloseTo(Math.expm1(STEADY_ENTRY), 13);
    const legacy = quote(preset('profits'));
    expect(legacy.listings).toBe(0);
    expect(legacy.raised).toBeGreaterThan(0);
    expect(legacy.raised).toBe(paid.raised);
    expect(legacy.capitalization).toBeCloseTo(paid.capitalization, 13);
    expect(legacy.price).toBeCloseTo(paid.price * (1 + paid.listings), 12);
    expect(legacy.dividend).toBeCloseTo(paid.dividend * (1 + paid.listings), 12);
    expect(paid.price * paid.issuance).toBeCloseTo(paid.raised, 12);
  });

  it('rebuilds the estimates and keeps later IPO values out of the training years', () => {
    checkListings();
    const fit = listingAudit(ipo.rows, history.rows);
    expect(fit).toEqual(listingEvidence);
    const alt = listingAudit(ipo.rows.map(x => x.year <= 2004 ? x : { ...x, value: x.value * 1.5 }), history.rows);
    expect(alt.before2000).toEqual(fit.before2000);
    expect(alt.training).toEqual(fit.training);
    expect(alt.full.investment).toBeGreaterThan(fit.full.investment);
    expect(alt.tests).not.toEqual(fit.tests);
    expect(fit.tests.every(x => x.investment < x.original && x.investment < x.steady)).toBe(true);
    expect(fit.tests.map(x => x.count)).toEqual([21, 17, 12]);
    expect(() => listingAudit(ipo.rows.filter(x => x.year !== 2004), history.rows)).toThrow(/annual/);
  });

  it('preserves ownership presets and custom percentages across URL and worker boundaries', () => {
    const read = (q: string) => readScenario(new URLSearchParams(q));
    for (const q of ['entry=steady', 'entry=profits', 'entry=profits&entrants=25', 'entrants=0', 'entrants=31', 'entrants=100']) {
      const s = read(q);
      expect(read(scenarioKey(s))).toEqual(s);
      expect(publication(s)).toBeUndefined();
      expect(scenarioParams(s).equity).toMatchObject({ listingBasis: s.listingBasis, entrantShare: s.policy.entrants / 100 });
    }
    expect(read('entry=profits').policy.entrants).toBe(50);
    expect(read('entry=profits&entrants=101').policy.entrants).toBe(50);
    expect(read('entry=steady&entrants=80')).toEqual(read('entry=steady'));
    expect(read('entry=foreign&entrants=-1')).toEqual(standard('base'));
    expect(scenarioKey(standard('base'))).toBe('p=base');
    const invalid = makeParams();
    Object.assign(invalid.equity, { listingBasis: 'typo' });
    expect(() => simulate(toyWorld(), invalid)).toThrow(/listing/);
  });
});

describe('fixed-accounts comparison', () => {
  const inputs = toyWorld();
  // Include a zero-weight country with its own local quote.
  inputs.forEach((c, i) => { c.equityWeight = [0.6, 0.3, 0.1, 0][i]!; });
  const params = makeParams('base', {}, { endYear: 2042 });
  params.equity = { ...params.equity, entrantShare: 0.37 };
  const full = simulate(inputs, params), book = summarize(full);
  const plan = { investment: 100_000, schedule: { buy: 2030, annual: 4000, feeBps: 25 } };

  it.each(LISTING_BASES)('matches a fresh %s valuation of all original accounts, local and world', (basis) => {
    const rule = preset(basis), weights = marketWeights(full.inputs);
    const histories: CountryYear[][] = full.inputs.map(() => []);
    const paths = [null, ...full.inputs.map(c => c.iso3)].map(iso => entryPath(book, iso, rule));
    let state: Close = { phase: 'inception' };
    for (let t = 0; t < full.years.length; t++) {
      const rows = full.inputs.map(c => full.countries[c.iso3]![t]!);
      const settings = rows.map(() => ({ ...params.equity, ...rule }));
      const { index, closed } = closeMarket(state, rows, weights, 1, settings);
      for (const [j, q] of [index, ...closed.map(x => x.stock)].entries()) {
        expect(paths[j]!.etf[t]! / q.price).toBeCloseTo(1, 11);
        expect(paths[j]!.dividend[t]!).toBeCloseTo(q.dividend, 8);
      }
      closed.forEach((x, i) => histories[i]!.push(x));
      state = { phase: 'trading', histories, prior: index, priorDeflator: 1 };
    }
  });

  it('honors purchase timing, deposits, fees and the exact selected fund in the export', () => {
    const rows = entryComparison(book, null, plan);
    expect(rows).toHaveLength(4);
    expect(rows.filter(x => x.selected)).toHaveLength(1);
    expect(rows.find(x => x.selected)!.fund).toBe(book.markets.world);
    for (const row of rows) {
      expect(row.positions[3]!.reinvested).toBe(0);
      expect(row.positions[4]!.reinvested).toBeCloseTo(100_000);
      expect(row.positions[5]!.fees).toBeCloseTo(250);
      expect(row.positions[5]!.principal).toBe(104_000);
    }
    const csv = entryCsv(book, 'DDD', plan, 'p=base&entrants=37').trim().split('\r\n');
    expect(csv).toHaveLength(1 + book.markets.world!.etf.length * rows.length);
    expect(csv[1]).toContain(',DDD,2026,investment,0.37,1,');
    expect(csv.every(x => x.split(',').length === csv[0]!.split(',').length)).toBe(true);
  });
});

