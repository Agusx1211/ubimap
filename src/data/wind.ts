import atlas from '../../data/benchmarks/wind.json';
import { ISO3_LIST } from './countries';

export type WindClass = 'wind' | 'offshore';
export const windKinds: WindClass[] = ['wind', 'offshore'];
export interface WindAtlas {
  /** Depth group (zero for land), connection distance band, resource
   * class, GW nameplate, annual TWh before local transmission. */
  sites: number[][];
  wind50: number;
  land?: number[][];
  sea?: number[][];
}

const rows: Record<string, WindAtlas> = atlas.country;
export function windAtlas(iso: string) {
  const x = rows[iso];
  if (!x) throw new RangeError('Missing wind data for ' + iso);
  return x;
}

export function checkWind() {
  const inRange = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
  for (const iso of ISO3_LIST) {
    const { sites, land, sea, wind50 } = windAtlas(iso);
    if (!(wind50 > 0 && wind50 < 30)) throw new Error('Review 50 m wind speed in ' + iso);
    if (!sites.length || sites.some((r) =>
      r.length !== 5 || !inRange(r[0]!, 0, 3) || !inRange(r[1]!, 0, 2) || !inRange(r[2]!, 1, 9) ||
      !(r[3]! > 0 && r[4]! > 0 && r[4]! <= 8.76 * r[3]!))) {
      throw new Error('Review wind potential in ' + iso);
    }
    function check(x: number[][] | undefined, used: boolean) {
      if (!x && !used) return;
      if (!x || x.length !== 12 || !x.every((hours) => hours.length === 24 && hours.every((v) => v > 0 && Number.isFinite(v)))) {
        throw new Error('Review wind timing in ' + iso);
      }
    }
    check(land, sites.some((r) => !r[0]));
    check(sea, sites.some((r) => !!r[0]));
  }
}
