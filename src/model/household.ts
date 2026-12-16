import { personalRate } from './payroll';
import { rankAt, type Fields } from './learning';
import type { CountryInput, CountryYear, ProjectionView, Salary } from './types';
import type { Investment } from './investment';
import { holding } from './equities';

export const payLevels = ['average', 'p10', 'median', 'p90'] as const;
export type PayLevel = typeof payLevels[number];
export function payLevel(text: string | null) {
  return payLevels.find(x => x === text) ?? 'average';
}

/** Each person has one role. Residents without earnings also receive UBI.
 * An individual profile never changes an economy's labor supply or taxes. */
export interface Household {
  office: number;
  physical: number;
  others: number;
  dividends: boolean;
  level?: PayLevel;
}
export interface Plan extends Investment { household: Household }
export const single: Readonly<Household> = Object.freeze({ office: 1, physical: 0, others: 0, dividends: false });
export const members = (h: Household) => h.office + h.physical + h.others;

export interface IncomeRates {
  office: number;
  physical: number;
  ubi: number;
  cashPerDollar: number;
}

/** All entries are annual flows in 2026 local purchasing power expressed
 * in US dollars. Unwind the US deflator before applying the destination's
 * fixed exchange rate and evolving household basket. A payout can either
 * be spent here or reinvested in the ETF comparison, never both. */
export function cashInOutput(result: ProjectionView, t: number) {
  return holding(result.world[t]!.stock, 1).annualCash * (result.countries.USA?.[t]?.priceIndex ?? 1);
}
export function householdRates(c: CountryInput, r: CountryYear, cash: number): IncomeRates {
  return {
    office: r.payroll.net.office, physical: r.payroll.net.physical,
    ubi: r.ubiPerPerson, cashPerDollar: cash / (c.priceLevel * r.priceIndex),
  };
}
/** The same rank in each worker's own field. A median office paycheck
 * need not equal the median for all employees. Interpolate the same
 * population midpoints as the earnings report, without a new simulation. */
function multiplier(curve: number[] | undefined, level: Exclude<PayLevel, 'average'>, tilt = 0) {
  if (!curve || curve.length === 1) return 1;
  const fraction = level === 'median' ? 0.5 : level === 'p10' ? 0.1 : 0.9;
  const pos = Math.max(0, Math.min(curve.length - 1, rankAt(fraction, tilt) * curve.length - 0.5));
  const i = Math.floor(pos);
  return curve[i]! + (curve[Math.ceil(pos)]! - curve[i]!) * (pos - i);
}

export function householdPay(c: CountryInput, salary: Salary, rates: IncomeRates, level: PayLevel = 'average', tilt?: Fields<number>) {
  if (level === 'average') return { ...rates, grossOffice: salary.office, grossPhysical: salary.physical };
  const { taxation, profile } = c.pay;
  const grossOffice = salary.office * multiplier(profile?.office, level, tilt?.office);
  const grossPhysical = salary.physical * multiplier(profile?.physical, level, tilt?.physical);
  const net = (wage: number, k: 'office' | 'physical') => {
    if (!wage) return 0;
    return taxation ? wage * (1 - personalRate(wage / salary.mean, taxation)) : wage * rates[k] / salary[k];
  };
  return { ...rates, grossOffice, grossPhysical, office: net(grossOffice, 'office'), physical: net(grossPhysical, 'physical') };
}

export function monthlyIncome(rates: IncomeRates, { household: h, investment }: Plan, payoutBasis = investment) {
  const people = members(h);
  if (!Number.isInteger(people) || people < 1 || ![h.office, h.physical, h.others].every((x) => Number.isInteger(x) && x >= 0) ||
    !Number.isFinite(investment) || investment < 0 || !Number.isFinite(payoutBasis) || payoutBasis < 0) throw new RangeError('Check household members and investment');
  const pay = (rates.office * h.office + rates.physical * h.physical) / 12;
  const ubi = rates.ubi * people / 12;
  const cash = h.dividends ? rates.cashPerDollar * payoutBasis / 12 : 0;
  const total = pay + ubi + cash;
  return { pay, ubi, cash, total, perPerson: total / people };
}

/** For the world view ask what the same household could spend if it
 * lived in each country. The mean is weighted by that year's residents. */
export function locationRates(result: ProjectionView, iso: string | null, t: number, level?: PayLevel) {
  const cash = cashInOutput(result, t);
  let people = 0, grossOffice = 0, grossPhysical = 0, office = 0, physical = 0, ubi = 0, cashPerDollar = 0;
  for (const c of result.inputs) {
    if (iso && c.iso3 !== iso) continue;
    const r = result.countries[c.iso3]![t]!;
    const rates = householdPay(c, r.salary, householdRates(c, r, cash), level);
    people += r.pop;
    grossOffice += r.pop * rates.grossOffice;
    grossPhysical += r.pop * rates.grossPhysical;
    office += r.pop * rates.office;
    physical += r.pop * rates.physical;
    ubi += r.pop * rates.ubi;
    cashPerDollar += r.pop * rates.cashPerDollar;
  }
  if (!people) throw new RangeError('Unknown household location');
  return {
    office: office / people, physical: physical / people, ubi: ubi / people, cashPerDollar: cashPerDollar / people,
    grossOffice: grossOffice / people, grossPhysical: grossPhysical / people,
  };
}
