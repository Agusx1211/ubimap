import { describe, expect, it } from 'vitest';
import { holdings, lumpSum, moneyWeightedReturn, type Investment } from '../src/model/investment';
import { holding } from '../src/model/equities';
import { simulate, makeParams } from '../src/model';
import { amount as format } from '../src/app/panel-parts';
import { positions } from '../src/app/funds';
import { readLocation, locationFor } from '../src/app/navigation';
import { standard, summarize } from '../src/app/scenario';
import { amounts } from '../src/app/trend';
import { scenarioCsv } from '../src/app/export';
import { metricValue } from '../src/app/scale';
import { toyWorld } from './fixture';

const fund = { etf: [100, 120, 110, 150, 100], dividend: [5, 6, 8, 4, 12] };
const plan = { investment: 1200, schedule: { buy: 2027, annual: 220, feeBps: 100 } };
const path = holdings(fund, plan);

describe('purchases, distribution dates and wealth', () => {
  it('does not pay on a purchase or on the annual deposit made after a distribution', () => {
    expect(path.map((x) => x.phase)).toEqual(['waiting', 'purchase', 'holding', 'holding', 'holding']);
    expect(path[0]).toMatchObject({ deposit: 0, principal: 0, priceOnly: 0, reinvested: 0, fees: 0, cashPaid: 0 });
    expect(path[1]).toMatchObject({ deposit: 1200, units: 10, priceOnly: 1200, reinvested: 1200, fees: 0, annualCash: 0 });
    const first = path[2]!;
    expect(first.payoutUnits).toBeCloseTo(9.9);
    expect(first.cashUnits).toBeCloseTo(11.9);
    expect(first.fees).toBeCloseTo(12);
    expect(first.annualCash).toBeCloseTo(9.9 * 8);
    expect(first.capitalGains).toBeCloseTo(-99);
    expect(first.reinvested).toBeCloseTo(9.9 * (110 + 8) + 220);
    expect(first.heldAsCash).toBeCloseTo(first.reinvested);
    expect(path[3]!.reinvested).toBeCloseTo(first.reinvested * 0.99 * 154 / 110 + 220);
    expect(path[3]!.cashPaid).toBeCloseTo(first.annualCash + first.cashUnits * 0.99 * 4);
  });

  it('separates deposits, price changes, income and expenses, including through losses', () => {
    for (const annual of [0, 1000]) for (const feeBps of [0, 25, 1000, 9999]) {
      const inputs = { ...plan, schedule: { buy: 2026, annual, feeBps } };
      const a = holdings(fund, inputs);
      const b = holdings(fund, { ...inputs, schedule: { ...inputs.schedule, annual: 0 } });
      for (const [i, x] of a.entries()) {
        expect(x.reinvested).toBeCloseTo(x.principal + x.capitalGains + x.payouts - x.fees, 8);
        expect(x.heldAsCash).toBeCloseTo(x.priceOnly + x.cashPaid, 8);
        expect(x.multiple).toBeCloseTo(b[i]!.reinvested / plan.investment, 10);
        expect(x.principal).toBe(plan.investment + annual * i);
      }
    }
  });

  it('computes a return on timed contributions and avoids an undefined yield at inception', () => {
    expect(moneyWeightedReturn(path[1]!, plan)).toBeUndefined();
    const x = path[4]!;
    const factor = 1 + moneyWeightedReturn(x, plan)!;
    expect(1200 * factor ** 3 + 220 * (factor ** 2 + factor + 1)).toBeCloseTo(x.reinvested, 8);
    const depositsOnly = { ...plan, investment: 0 };
    const y = holdings(fund, depositsOnly);
    expect(moneyWeightedReturn(y[2]!, depositsOnly)).toBeUndefined();
    expect(moneyWeightedReturn(y[3]!, depositsOnly)).toBeCloseTo(0.99 * 154 / 110 - 1);
    expect(moneyWeightedReturn(holdings(fund, { investment: 0 })[4]!, { investment: 0 })).toBeUndefined();
  });

  it('validates chronology, quotes and amounts, and keeps personal settings in shared links', () => {
    const valid = new Set(['USA']);
    const state = readLocation('#m=return&cash=0&buy=2095&add=9900&fee=7', valid);
    expect(state.schedule).toEqual({ buy: 2095, annual: 9900, feeBps: 7 });
    expect(state.investment).toBe(0);
    expect(readLocation(locationFor(state), valid)).toEqual(state);
    expect(readLocation('#buy=1950&add=-2000&fee=1.5', valid).schedule).toEqual(lumpSum);
    for (const bad of [{ buy: 2101 }, { annual: -1 }, { feeBps: 10_000 }, { feeBps: NaN }]) {
      expect(() => holdings(fund, { ...plan, schedule: { ...lumpSum, ...bad } })).toThrow();
    }
    expect(() => holdings({ ...fund, etf: [0] }, plan)).toThrow();
    expect(() => holdings({ ...fund, dividend: [0, 0, -1, 0, 0] }, plan)).toThrow();
  });
});

describe('one portfolio across the chart, family, map and download', () => {
  const result = simulate(toyWorld(), makeParams('base', {}, { endYear: 2036 }));
  const summary = summarize(result);
  const c = result.inputs[0]!, iso = c.iso3;
  const h = { office: 0, physical: 0, others: 2, dividends: true };
  it('preserves the original 2026 lump sum exactly to all displayed digits', () => {
    for (const market of [iso, null]) {
      const reference = market ? result.countries[market]! : result.world;
      for (const [t, x] of positions(summary, market, { investment: 100_000 }).entries()) {
        const original = holding(reference[t]!.stock, 100_000);
        for (const k of ['priceOnly', 'annualCash', 'reinvested', 'cashPaid', 'heldAsCash'] as const) {
          expect(x[k]).toBeCloseTo(original[k], 7);
          expect(format(x[k])).toBe(format(original[k]));
        }
      }
    }
  });

  it('keeps domestic quotes separate from the all-world dividends paid to a family', () => {
    for (const choice of [plan, { ...plan, investment: 0 }, { ...plan, schedule: { ...plan.schedule, buy: 2035 } }] as Investment[]) {
      const state = { ...choice, household: h };
      const records = scenarioCsv(result, standard('base'), iso, choice.investment, h, choice.schedule).trim().split('\r\n');
      const header = records.shift()!.split(',');
      expect(new Set(header).size).toBe(header.length);
      const world = positions(summary, null, choice), domestic = positions(summary, iso, choice);
      const income = amounts(summary, result.inputs, iso, 'household', state);
      const held = amounts(summary, result.inputs, iso, 'return', state);
      for (const [t, r] of result.countries[iso]!.entries()) {
        const row = records[t]!.split(',');
        const field = (name: string) => Number(row[header.indexOf(name)]);
        expect(held[t]).toBeCloseTo(domestic[t]!.reinvested);
        expect(metricValue('return', r, c, state, result, summary)).toBeCloseTo(domestic[t]!.multiple);
        expect(field('world_reinvested_usd')).toBeCloseTo(world[t]!.reinvested);
        expect(field('country_reinvested_usd')).toBeCloseTo(domestic[t]!.reinvested);
        expect(field('world_annual_distribution_usd')).toBeCloseTo(world[t]!.annualCash);
        const total = (2 * r.ubiPerPerson + world[t]!.annualCash / (c.priceLevel * r.priceIndex)) / 12;
        expect(income[t]).toBeCloseTo(total, 8);
        expect(field('monthly_household_total_2026_ppp')).toBeCloseTo(total, 8);
        expect(metricValue('household', r, c, state, result, summary)).toBeCloseTo(total, 8);
      }
    }
  });
});
