import type { Params } from './params';

/** An income effect at the extensive (participation) or intensive
 * (hours while employed) margin. The same full-schedule earnings
 * denominator prevents a shorter week from amplifying the transfer. */
export function participation(fullPay: number, cash: number, elasticity: number) {
  if (cash <= 0 || !elasticity) return 1;
  return fullPay > 0 ? Math.exp(-elasticity * Math.log1p(cash / fullPay)) : 0;
}

export function nextHours(hours: number, earned: number, cash: number, p: Params) {
  const { elasticity, adjustment } = p.hours;
  const target = participation(earned / hours, cash, elasticity);
  return hours + adjustment * (target - hours);
}

/** Population drives home use. Only the work-related part follows paid hours. */
export function householdEnergy(
  base: number, populationScale: number, workforceScale: number, hours: number, realIncomeScale: number,
  intensity: number, cooling: number, p: Params,
) {
  const commuting = base * intensity * p.workEnergyShare * workforceScale;
  const living = base * intensity * (1 - p.workEnergyShare) * populationScale * cooling *
    Math.max(0.2, realIncomeScale) ** p.homeEnergyIncomeElasticity;
  return { homes: living + commuting * hours, saved: commuting * (1 - hours) };
}
