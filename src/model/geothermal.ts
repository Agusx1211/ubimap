import type { CountryInput } from './types';
import type { Params } from './params';

export interface Field { remaining: number; floor: number }
export interface Drilling { field: Field; quantity: number }

/** The study reports technical net MW in ordered LCOE bands. Reverse
 * its 8%, 30-year annuity and 2% fixed expenses to recover an indicative
 * overnight investment per annual kWh. At 90% availability this maps
 * each net GW to 7.884 TWh/year. */
export function fields(c: CountryInput, p: Params): Field[] {
  const x = p.geothermal;
  const recovery = 0.08 / (1 - 1.08 ** -30) + 0.02;
  return (c.geothermal ?? []).map(({ gw, euroPerKwh }) => ({
    remaining: gw * x.capacityFactor * 8.76 * x.access,
    floor: euroPerKwh * x.usdPerEuro / recovery,
  }));
}

/** Industry learning changes the equipment cost. Sites with higher
 * geological costs never acquire the economics of a better reservoir. */
export function drillingCost(paidGw: number, p: Params) {
  const x = p.geothermal;
  const doublings = Math.log2(1 + paidGw / x.referenceGw);
  return x.costPerWatt * (1 - x.learningRate) ** doublings / (8.76 * x.capacityFactor);
}

/** Only funded orders reserve fields. This is a finite heat resource.
 * Do not put an exhausted site back on the market when a unit retires. */
export function reserveFields(bids: Drilling[], paid: number) {
  if (paid === 0) return;
  const requested = bids.reduce((s, b) => s + b.quantity, 0);
  if (!(requested > 0 && paid <= requested * (1 + 1e-8))) throw new Error('Unmatched geothermal investment');
  for (const { field, quantity } of bids) {
    const start = quantity * paid / requested;
    if (start > field.remaining + 1e-7) throw new Error('Geothermal site already reserved');
    field.remaining = Math.max(0, field.remaining - start);
  }
}
