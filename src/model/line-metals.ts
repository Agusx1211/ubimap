import { metals, usdPerTonne } from '../data/metals';
import { assets, type Quantities } from './construction';

/** A line is commissioned with the remote plant, but needs conductors,
 * towers and terminal equipment of its own. None can be substituted for
 * another through the generic machine-design curve at the same losses. */
export const conductors = ['lineIron', 'lineAluminium', 'lineCopper', 'lineLead'] as const;
export type Wiring = Record<typeof conductors[number], number>;
export const scalableKinds = [...assets, 'rooftop'] as const;
export const materialKinds = [...scalableKinds, ...conductors] as const;
export type EquipmentBill = Quantities & Wiring & { rooftop: number };
export type Ingredients = Quantities & Partial<Wiring> & { rooftop?: number };
const element = [0, 1, 2, 4] as const;
export const conductorMix = element.map(k => metals.map((_, j) => Number(k === j)));
const [iron, aluminium, copper, lead] = element.map(j => usdPerTonne[j]! / 1000) as [number, number, number, number];

// NLR Tables 1, 3 and 5. One 4 GW overhead bipolar circuit, and two
// VSC terminals (1.1 MVA per MW at each end). Overhead conductor mass
// is in pounds per mile. Tower weights are US short tons per structure.
const lbPerMile = 0.45359237 / 1.609344;
const towers = 3.5 * 13.5 + 0.5 * 19.9 + 0.25 * 23 + 0.25 * 29.7;
const steel = (10800 + 2000 * towers) * lbPerMile / 4000;
const wire = 55650 * lbPerMile / 4000;
const transformers = 2 * 1.1 * 600;

export interface Rating {
  /** Power at the sending end and the corresponding circuit lengths. */
  mw: number; overlandMwKm: number; subseaMwKm: number;
}

/** Fixed 2026 USD of each metal. Two 525 kV cables per 2 GW subsea
 * circuit imply the same numerical kg per MW-km as kg per metre of
 * one cable (Table B1, RWTH Aachen). Steel includes electrical steel. */
export function lineWiring({ mw, overlandMwKm: land, subseaMwKm: sea }: Rating): Wiring {
  return {
    lineIron: (mw * transformers * 0.60 + land * steel + sea * 19.88) * iron,
    lineAluminium: land * wire * aluminium,
    lineCopper: (mw * transformers * 0.30 + sea * 22.02) * copper,
    lineLead: sea * 12.25 * lead,
  };
}

export function lineInvoice(q: Partial<Wiring>, premiums: Partial<Wiring>) {
  return (q.lineIron ?? 0) * (premiums.lineIron ?? 0) + (q.lineAluminium ?? 0) * (premiums.lineAluminium ?? 0) +
    (q.lineCopper ?? 0) * (premiums.lineCopper ?? 0) + (q.lineLead ?? 0) * (premiums.lineLead ?? 0);
}

export function lineTonnes(rating: Rating) {
  const x = lineWiring(rating);
  return { steel: x.lineIron / (1000 * iron), aluminium: x.lineAluminium / (1000 * aluminium),
    copper: x.lineCopper / (1000 * copper), lead: x.lineLead / (1000 * lead) };
}

export const emptyRating = (): Rating => ({ mw: 0, overlandMwKm: 0, subseaMwKm: 0 });
export function scaledRating(rating: Rating, scale: number) {
  return { mw: rating.mw * scale, overlandMwKm: rating.overlandMwKm * scale, subseaMwKm: rating.subseaMwKm * scale };
}

export function addRating(total: Rating, rate: Rating, amount: number) {
  total.mw += rate.mw * amount;
  total.overlandMwKm += rate.overlandMwKm * amount;
  total.subseaMwKm += rate.subseaMwKm * amount;
}
