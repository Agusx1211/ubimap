import atlas from '../../data/benchmarks/solar.json';
import { ISO3_LIST } from './countries';

interface Area {
  mappedKm2: number;
  nearKm2: number;
  remoteKm2: number;
  lineKm: number;
  roofsKm2: number;
  monthly: number[];
  ghi: number;
  localProfile: boolean;
}
const areas: Record<string, Area> = atlas.countries;

export function solarAtlas(iso: string) {
  const x = areas[iso];
  if (!x) throw new RangeError('Missing solar atlas record for ' + iso);
  return x;
}

export function checkSolar() {
  for (const iso of ISO3_LIST) {
    const x = solarAtlas(iso);
    if (!(x.mappedKm2 > 0 && x.nearKm2 >= 0 && x.remoteKm2 >= 0 &&
      x.nearKm2 + x.remoteKm2 <= x.mappedKm2 + 0.002 && x.roofsKm2 > 0 &&
      x.roofsKm2 <= x.mappedKm2 && (x.remoteKm2 > 0 ? x.lineKm >= 25 : x.lineKm === 0) &&
      x.ghi > 0 && x.ghi < 12 && x.monthly.length === 12 && x.monthly.every((v) => v > 0 && v < 24))) {
      throw new RangeError('Invalid solar land or monthly profile for ' + iso);
    }
  }
}
