import profiles from '../../data/benchmarks/dispersion.json';
import { COUNTRIES } from './countries';
import { allocateProfile, fromDeciles, fromOccupations, fromSurvey, slices,
  type Deciles, type PaySurvey } from '../model/pay-profile';

const surveys: Record<string, PaySurvey> = profiles.surveys;
const deciles: Record<string, Deciles> = profiles.deciles;
export const spreadTest = profiles.test;
export const spreadCoverage = profiles.recent;

export function earningsSurvey(iso: string) {
  return { observed: surveys[iso], decile: deciles[iso] };
}

export function payProfile(iso: string, officeFraction: number, premium: number) {
  const { observed, decile } = earningsSurvey(iso);
  if (observed?.groups) return fromOccupations(observed.groups);
  if (observed) return allocateProfile(fromSurvey(observed.ratio, observed.gini), officeFraction, premium);
  if (decile) return allocateProfile(fromDeciles(decile), officeFraction, premium);
  return { office: profiles.fallback.office.slice(), physical: profiles.fallback.physical.slice() };
}

export function checkDispersion() {
  const countries = new Set(COUNTRIES.map(c => c.iso3));
  for (const [iso, r] of Object.entries(surveys)) {
    if (!countries.has(iso) || r.iso !== iso || !(r.year >= 2014 && r.year <= 2025 && r.gini > 0 && r.gini < 1 &&
      r.ratio > 0 && r.ratio < 2)) throw new Error(iso + ' invalid earnings survey');
    if (!r.groups) continue;
    const people = r.groups.reduce((s, row) => s + row[0]!, 0);
    const pay = r.groups.reduce((s, row) => s + row[0]! * row[1]!, 0);
    if (!r.counts || r.groups.length !== 9 || !r.groups.every(row => row.length === 4 &&
      row.every(v => Number.isFinite(v) && v > 0) && row[3]! < 1) || Math.abs(people - 1) > 1e-8 || Math.abs(pay - 1) > 1e-8) {
      throw new Error(iso + ' invalid occupation groups');
    }
  }
  for (const [iso, r] of Object.entries(deciles)) {
    if (!countries.has(iso) || surveys[iso] || r.lower <= 1 || r.upper <= 1 || r.upper >= 5) throw new Error('Invalid deciles for ' + iso);
  }
  for (const q of Object.values(profiles.fallback)) {
    if (q.length !== slices || Math.abs(q.reduce((s, x) => s + x, 0) / q.length - 1) > 1e-9) throw new Error('Check pay assumptions');
  }
}

