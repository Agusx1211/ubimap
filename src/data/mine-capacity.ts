import table from '../../data/benchmarks/mine-capacity.json';
import estimate from '../../data/benchmarks/mine-response.json';

type Capacity = Record<string, number[]>;
export const mineResponse = estimate;
export const copperOutlook = table.worldCopper;
export const lithiumOutlook = table.worldLithium;

/** Preserve WMD's observed tonnes and use the newer USGS ratio to infer
 * headroom. Both sides of the comparison are in the same year and units.
 * If a region ran above nominal capacity, retain its demonstrated peak. */
export function capacityRatio(iso: string, metal: string) {
  const values: Capacity | undefined = metal === 'Aluminium' ? table.aluminium :
    metal === 'Copper' ? table.copper : undefined;
  if (!values) return { multiple: 1, source: 'peak' as const };
  const [prod, cap] = (values[iso] ?? values.other!) as [number, number];
  return { multiple: Math.max(1, cap / prod), source: values[iso] ? 'national' as const : 'regional' as const };
}

export function checkMineCapacity() {
  for (const x of [table.aluminium, table.copper]) {
    if (!x.other || Object.values(x).some((row) => row.length !== 2 || row.some((k) => !(k > 0) || !Number.isFinite(k)))) {
      throw new RangeError('Check nameplate capacity observations');
    }
  }
  for (const x of [copperOutlook, lithiumOutlook]) {
    if (x.some((q, t) => !(q > 0 && Number.isFinite(q)) || (t > 0 && q < x[t - 1]!))) {
      throw new RangeError('Check net additions in the USGS outlook');
    }
  }
  if (copperOutlook.length !== 6 || lithiumOutlook.length !== 5 ||
      Math.abs(Object.values(table.copper).reduce((s, v) => s + v[1]!, 0) - copperOutlook[0]!) > 0.1 ||
      !(estimate.response >= 0 && estimate.response < 1 && estimate.span === 1 && estimate.test.fitted.count === 98)) {
    throw new RangeError('Verify the mine capacity vintage and historical fit');
  }
  return true;
}

