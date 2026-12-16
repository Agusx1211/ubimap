import { clearingPrice } from './tech';

export const MIN_GENERAL_BUDGET_SHARE = 0.15;

/** Clear a food or travel market at the current income distribution.
 * The unconstrained demand curve has a closed form. A household that
 * would spend its entire discretionary budget uses rationed shares.
 * Already-produced synthetic food adds units without using farm land. */
export function householdPrice(consumption: number[], shelterShare: number, weights: number[], other: number[], otherPower: number, substitution: number,
  supplyElasticity: number, capacity: number, secondaryOutput = 0) {
  const demand = weights.reduce((sum, x, i) => sum + x * consumption[i]!, 0);
  const cap = 1 - shelterShare - MIN_GENERAL_BUDGET_SHARE;
  const candidate = Math.pow(demand / capacity, 1 / (substitution + supplyElasticity));
  const power = Math.pow(candidate, 1 - substitution);
  if (secondaryOutput === 0 && weights.every((x, i) => x * power + other[i]! * otherPower <= cap)) return candidate;
  return clearingPrice((p) => {
    const pricePower = Math.pow(p, 1 - substitution);
    let wanted = 0;
    for (let i = 0; i < weights.length; i++) {
      const own = weights[i]! * pricePower;
      const both = own + other[i]! * otherPower;
      wanted += consumption[i]! * own * (both > cap ? cap / both : 1);
    }
    return wanted - capacity * Math.pow(p, 1 + supplyElasticity) - secondaryOutput * p;
  }, candidate);
}
