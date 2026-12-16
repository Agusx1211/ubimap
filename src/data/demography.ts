import projections from '../../data/projections/wpp2024.json';
import { COUNTRIES } from './countries';

import { FIRST_YEAR, LAST_YEAR } from "../model/horizon";
export type PopulationPoint = readonly [total: number, age15to64: number, age65plus: number, deaths: number];

export function validatePath(iso: string, rows: readonly number[][] | undefined): readonly PopulationPoint[] {
  if (!rows || rows.length !== LAST_YEAR - FIRST_YEAR + 1) {
    throw new Error(`${iso}: missing annual UN population series for ${FIRST_YEAR}–${LAST_YEAR}`);
  }
  rows.forEach((point, i) => {
    const [pop, working, older, deaths] = point as unknown as PopulationPoint;
    if (point.length !== 4 || !point.every((x) => Number.isSafeInteger(x) && x > 0) || working + older >= pop || deaths >= pop) {
      throw new Error(`${iso}: inconsistent population or age groups in ${FIRST_YEAR + i}`);
    }
  });
  return rows as unknown as readonly PopulationPoint[];
}

export function countryPath(iso: string) {
  return validatePath(iso, (projections as Record<string, number[][]>)[iso]);
}

export function checkDemography(): void {
  for (const { iso3 } of COUNTRIES) countryPath(iso3);
}
