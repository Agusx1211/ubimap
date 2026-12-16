import measured from '../../data/benchmarks/buildings.json';
import { ISO3_LIST } from './countries';

export type Premises = typeof measured.survey.USA;
const survey: Record<string, Premises> = measured.survey;
export const footprintFit = { trend: measured.trend, elasticity: measured.elasticity, test: measured.test };

export function premises(iso: string) {
  const x = survey[iso];
  if (!x || !(x.areaKm2 > 0 && x.volumeM3 > 0)) throw new RangeError('Check building inventory for ' + iso);
  return x;
}

export function checkBuildings() {
  ISO3_LIST.forEach(premises);
  if (!(measured.elasticity > 0 && measured.elasticity < 1 && measured.trend >= 0 &&
      Number.isFinite(measured.trend))) throw new RangeError('Check footprint response to capital');
}
