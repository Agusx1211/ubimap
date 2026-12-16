import data from '../../data/benchmarks/geothermal.json';
import { ISO3_LIST } from './countries';

export interface GeothermalBand { gw: number; euroPerKwh: number }

const curves: Record<string, number[][]> = data.country;
export function geothermalSites(iso3: string): GeothermalBand[] {
  return (curves[iso3] ?? []).map(([gw, euroPerKwh]) => ({ gw: gw!, euroPerKwh: euroPerKwh! }));
}

export function checkGeothermal() {
  let total = 0;
  for (const iso of ISO3_LIST) {
    if (!curves[iso]) throw new Error('Missing geothermal record for ' + iso);
    let last = 0;
    for (const { gw, euroPerKwh } of geothermalSites(iso)) {
      if (!(gw > 0 && euroPerKwh > last)) throw new Error('Invalid geothermal curve for ' + iso);
      last = euroPerKwh;
      total += gw;
    }
  }
  if (Math.abs(total - data.sampleGw) > 1e-4 || total > data.worldGw) throw new Error('Geothermal totals disagree');
}
