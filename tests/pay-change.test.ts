import { describe, expect, it } from 'vitest';
import { checkInvariants, makeParams, simulate, type CountryYear } from '../src/model';
import { countryRows, worldPay } from '../src/model/outcomes';
import { payChange } from '../src/model/pay-change';
import { errors, sumOf, toyWorld } from './fixture';

const p = makeParams('base', { earlyRobots: true }, { endYear: 2070 });
const result = simulate(toyWorld(), p);
const sample = (t: number) => countryRows(result, null, t);

describe('accounting for salary changes', () => {
  it('reconciles levels and gross changes for individual occupations, countries and world aggregates', () => {
    expect(errors(result)).toEqual([]);
    for (const [i, j] of [[0, 1], [1, 21], [0, 44], [44, 21]] as const) {
      for (const selected of [null, ...result.inputs.map((c) => c.iso3)]) {
        const a = countryRows(result, selected, i), b = countryRows(result, selected, j);
        for (const kind of ['office', 'physical', 'mean'] as const) {
          const { before, after, change } = payChange(a, b, kind);
          expect(before).toBeCloseTo(worldPay(a)[kind], 5);
          expect(after).toBeCloseTo(worldPay(b)[kind], 5);
          const total = sumOf(Object.values(change));
          expect(Math.abs(total - (after - before)) / Math.max(before, after)).toBeLessThan(1e-8);
          if (selected && kind !== 'mean') expect(change.mix).toBe(0);
        }
      }
    }
  });

  it('is symmetric when the dates are reversed and vanishes at identical dates', () => {
    const a = sample(10), b = sample(39);
    const forward = payChange(a, b, 'office').change;
    const backward = payChange(b, a, 'office').change;
    const same = payChange(a, a, 'physical').change;
    for (const k of Object.keys(same) as (keyof typeof same)[]) {
      expect(forward[k]).toBeCloseTo(-backward[k], 6);
      expect(same[k]).toBe(0);
    }
    expect(() => payChange(a.slice(1), b, 'mean')).toThrow();
  });

  it('attributes a price change by itself entirely to purchasing power', () => {
    const before = sample(0);
    const after: CountryYear[] = before.map((r) => ({ ...r, priceIndex: r.priceIndex * 1.1,
      salary: { office: r.salary.office / 1.1, physical: r.salary.physical / 1.1, mean: r.salary.mean / 1.1 },
    }));
    const x = payChange(before, after, 'mean');
    expect(x.change.purchasingPower).toBeCloseTo(x.after - x.before, 6);
    expect(x.change.mix).toBe(0);
    expect(x.change.automation).toBe(0);
  });

  it('identifies an inconsistent task payout even when reported national income is unchanged', () => {
    const wrong = structuredClone(result);
    wrong.countries.AAA![5]!.officeTaskShare /= 2;
    expect(checkInvariants(wrong).some((i) => i.code === 'task-pay')).toBe(true);
  });
});
