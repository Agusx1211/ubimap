/**
 * Data validation: turns raw indicator files + patches into a checked dataset,
 * or a list of reasons why not. Pure (no I/O) so it is testable and reusable.
 */
import { COUNTRIES } from './countries';
import { INDICATORS, INDICATOR_BY_ID, type IndicatorDef } from './registry';

export interface DataPoint {
  /** value, in the registry unit */
  v: number;
  /** reference year of the value */
  y: number;
  /** URL for this specific value when it differs from the file source */
  src?: string;
  note?: string;
  /** true when the value is an estimate or imputation rather than a published figure */
  est?: boolean;
}

export interface IndicatorFile {
  id: string;
  unit: string;
  source: { name: string; url: string; retrieved: string };
  values: Record<string, DataPoint>;
}

export interface PatchFile {
  author: string;
  values: Record<string, Record<string, DataPoint>>;
}

export interface Issue {
  level: 'error' | 'warn';
  code:
    | 'unknown-indicator'
    | 'bad-file'
    | 'unit-mismatch'
    | 'bad-value'
    | 'out-of-range'
    | 'missing'
    | 'imputed'
    | 'stale'
    | 'unknown-country'
    | 'no-source'
    | 'inconsistent'
    | 'world-total';
  indicator?: string;
  iso3?: string;
  message: string;
}

export interface Provenance {
  y: number;
  src: string;
  est: boolean;
  patchedBy?: string;
  /** true when the value is the registry fallback for a sparse indicator */
  fallback?: boolean;
  /** true when no figure was found and the registry's stated assumption was used */
  imputed?: boolean;
}

export interface Dataset {
  generated: string;
  /** iso3 → indicator id → value. Only countries with complete data. */
  countries: Record<string, Record<string, number>>;
  provenance: Record<string, Record<string, Provenance>>;
  /** iso3 → why the country could not be modeled */
  excluded: Record<string, string[]>;
}

export interface ValidationResult {
  issues: Issue[];
  dataset: Dataset;
}

const isFiniteNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

function checkPoint(def: IndicatorDef, iso3: string, p: unknown, issues: Issue[]): p is DataPoint {
  const point = p as Partial<DataPoint> | null;
  if (!point || !isFiniteNumber(point.v) || !Number.isInteger(point.y)) {
    issues.push({ level: 'error', code: 'bad-value', indicator: def.id, iso3, message: `value must be {v: number, y: integer year}, got ${JSON.stringify(p)}` });
    return false;
  }
  if (point.v < def.min || point.v > def.max) {
    issues.push({ level: 'error', code: 'out-of-range', indicator: def.id, iso3, message: `${point.v} ${def.unit} is outside the plausible range [${def.min}, ${def.max}] — wrong unit or wrong figure?` });
    return false;
  }
  const y = point.y as number;
  if (y < 1990 || y > 2026) {
    issues.push({ level: 'error', code: 'bad-value', indicator: def.id, iso3, message: `reference year ${y} is not between 1990 and 2026` });
    return false;
  }
  if (y < def.minYear) {
    issues.push({ level: 'warn', code: 'stale', indicator: def.id, iso3, message: `value is from ${y}, older than ${def.minYear}` });
  }
  return true;
}

/** Cross-indicator checks for one country. Each needs only a few indicators, so partial data still gets checked. */
function crossChecks(iso3: string, d: Record<string, number>, issues: Issue[]): void {
  const has = (...ids: string[]) => ids.every((id) => d[id] !== undefined);
  const g = (id: string) => d[id] as number;
  const bad = (level: Issue['level'], message: string, indicator?: string) =>
    issues.push({ level, code: 'inconsistent', iso3, indicator, message });

  if (has('gdp_ppp', 'population')) {
    const pc = g('gdp_ppp') / g('population');
    if (pc < 400 || pc > 250_000) bad('error', `GDP per person (PPP) of $${pc.toFixed(0)} is implausible`, 'gdp_ppp');
  }
  if (has('gdp_usd', 'gdp_ppp')) {
    const level = g('gdp_usd') / g('gdp_ppp');
    if (level < 0.1 || level > 1.7) bad('error', `price level (GDP USD / GDP PPP) of ${level.toFixed(2)} is implausible`, 'gdp_usd');
  }
  if (has('agri_va_pct', 'services_va_pct', 'manuf_va_pct')) {
    const sum = g('agri_va_pct') + g('services_va_pct') + g('manuf_va_pct');
    if (sum > 106) bad('error', `agriculture + manufacturing + services = ${sum.toFixed(1)}% of GDP`, 'services_va_pct');
    if (sum < 45) bad('warn', `agriculture + manufacturing + services is only ${sum.toFixed(1)}% of GDP`, 'services_va_pct');
  }
  if (has('oil_rents_pct', 'gas_rents_pct', 'coal_rents_pct', 'mineral_rents_pct')) {
    const sum = g('oil_rents_pct') + g('gas_rents_pct') + g('coal_rents_pct') + g('mineral_rents_pct');
    if (sum > 75) bad('error', `resource rents sum to ${sum.toFixed(1)}% of GDP`, 'oil_rents_pct');
  }
  if (has('tourism_receipts_usd', 'gdp_usd')) {
    const share = g('tourism_receipts_usd') / g('gdp_usd');
    if (share > 0.6) bad('error', `tourism receipts are ${(share * 100).toFixed(0)}% of GDP`, 'tourism_receipts_usd');
  }
  if (has('electricity_generation_twh', 'population')) {
    const kwh = (g('electricity_generation_twh') * 1e9) / g('population');
    if (kwh < 10 || kwh > 70_000) bad('error', `electricity generation of ${kwh.toFixed(0)} kWh per person is implausible`, 'electricity_generation_twh');
  }
  if (has('labor_force', 'population')) {
    const share = g('labor_force') / g('population');
    if (share < 0.15 || share > 0.8) bad('error', `labour force is ${(share * 100).toFixed(0)}% of the population`, 'labor_force');
  }
  if (has('primary_energy_twh', 'electricity_generation_twh')) {
    // Generation can exceed primary energy only for big electricity exporters; 1.6× is already extreme.
    if (g('primary_energy_twh') * 1.6 < g('electricity_generation_twh')) bad('error', 'electricity generation is far above all primary energy used', 'primary_energy_twh');
  }
  if (has('primary_energy_twh', 'population')) {
    const kwh = (g('primary_energy_twh') * 1e9) / g('population');
    if (kwh < 100 || kwh > 300_000) bad('error', `primary energy of ${kwh.toFixed(0)} kWh per person is implausible`, 'primary_energy_twh');
  }
  if (has('electricity_generation_twh', 'low_carbon_electricity_twh')) {
    if (g('low_carbon_electricity_twh') > g('electricity_generation_twh') * 1.03 + 0.05) {
      bad('error', 'low-carbon electricity exceeds total generation', 'low_carbon_electricity_twh');
    }
  }
  if (has('swf_assets_usd', 'gdp_usd') && g('swf_assets_usd') > 25 * g('gdp_usd')) {
    bad('error', 'sovereign fund assets exceed 25× GDP', 'swf_assets_usd');
  }
  if (has('niip_usd', 'gdp_usd') && Math.abs(g('niip_usd')) > 15 * g('gdp_usd')) {
    bad('error', 'net international investment position exceeds 15× GDP', 'niip_usd');
  }
  if (has('population', 'land_area_km2')) {
    const density = g('population') / g('land_area_km2');
    if (density < 1 || density > 12_000) bad('error', `population density of ${density.toFixed(1)}/km² is implausible`, 'land_area_km2');
  }
  if (has('arable_land_pct', 'forest_area_pct') && g('arable_land_pct') + g('forest_area_pct') > 100.5) {
    bad('error', 'arable land + forest exceeds the land area', 'forest_area_pct');
  }
  if (has('birth_rate', 'death_rate', 'net_migration', 'population')) {
    const growth = (g('birth_rate') - g('death_rate')) / 1000 + g('net_migration') / g('population');
    if (growth < -0.04 || growth > 0.06) bad('warn', `implied population growth of ${(growth * 100).toFixed(1)}%/yr`, 'net_migration');
  }
  if (has('eez_area_km2', 'land_area_km2') && g('eez_area_km2') > 0 && g('eez_area_km2') < 50) {
    bad('warn', 'EEZ area is suspiciously small for a coastal state', 'eez_area_km2');
  }
}

export function validateData(
  files: IndicatorFile[],
  patches: PatchFile[],
  now: Date = new Date(),
): ValidationResult {
  const issues: Issue[] = [];
  const modeled = new Set(COUNTRIES.map((c) => c.iso3));
  const values: Record<string, Record<string, number>> = {};
  const provenance: Record<string, Record<string, Provenance>> = {};
  for (const iso3 of modeled) {
    values[iso3] = {};
    provenance[iso3] = {};
  }

  // File values are checked only after patches are laid over them, so a patch
  // can replace a bad or stale bulk value without the bulk value still failing.
  const filePoints: Array<{ def: IndicatorDef; iso3: string; point: unknown; fileSrc: string }> = [];
  const seen = new Set<string>();
  for (const file of files) {
    const def = INDICATOR_BY_ID.get(file?.id);
    if (!def) {
      issues.push({ level: 'error', code: 'unknown-indicator', indicator: String(file?.id), message: `"${file?.id}" is not in the indicator registry` });
      continue;
    }
    if (seen.has(def.id)) {
      issues.push({ level: 'error', code: 'bad-file', indicator: def.id, message: 'more than one file defines this indicator' });
      continue;
    }
    seen.add(def.id);
    if (file.unit !== def.unit) {
      issues.push({ level: 'error', code: 'unit-mismatch', indicator: def.id, message: `file unit "${file.unit}" must be exactly "${def.unit}"` });
      continue;
    }
    if (!file.source?.name || !/^https?:\/\//.test(file.source?.url ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(file.source?.retrieved ?? '')) {
      issues.push({ level: 'error', code: 'no-source', indicator: def.id, message: 'source needs {name, url (http…), retrieved (YYYY-MM-DD)}' });
      continue;
    }
    if (!file.values || typeof file.values !== 'object') {
      issues.push({ level: 'error', code: 'bad-file', indicator: def.id, message: 'missing "values" object' });
      continue;
    }
    for (const [iso3, point] of Object.entries(file.values)) {
      if (!modeled.has(iso3)) {
        issues.push({ level: 'warn', code: 'unknown-country', indicator: def.id, iso3, message: `${iso3} is not in the modeled country set; ignored` });
        continue;
      }
      filePoints.push({ def, iso3, point, fileSrc: file.source.url });
    }
  }

  for (const patch of patches) {
    if (!patch?.author || !patch.values || typeof patch.values !== 'object') {
      issues.push({ level: 'error', code: 'bad-file', message: `patch file needs {author, values}; got author=${JSON.stringify(patch?.author)}` });
      continue;
    }
    for (const [id, byCountry] of Object.entries(patch.values)) {
      const def = INDICATOR_BY_ID.get(id);
      if (!def) {
        issues.push({ level: 'error', code: 'unknown-indicator', indicator: id, message: `patch by ${patch.author}: "${id}" is not in the indicator registry` });
        continue;
      }
      for (const [iso3, point] of Object.entries(byCountry ?? {})) {
        if (!modeled.has(iso3)) {
          issues.push({ level: 'warn', code: 'unknown-country', indicator: id, iso3, message: `patch by ${patch.author}: ${iso3} is not modeled; ignored` });
          continue;
        }
        if (!checkPoint(def, iso3, point, issues)) continue;
        if (!/^https?:\/\//.test(point.src ?? '')) {
          issues.push({ level: 'error', code: 'no-source', indicator: id, iso3, message: `patch by ${patch.author}: every patched value needs its own "src" URL` });
          continue;
        }
        values[iso3]![id] = point.v;
        provenance[iso3]![id] = { y: point.y, src: point.src as string, est: point.est === true, patchedBy: patch.author };
      }
    }
  }

  for (const { def, iso3, point, fileSrc } of filePoints) {
    if (values[iso3]![def.id] !== undefined) continue; // patched
    if (!checkPoint(def, iso3, point, issues)) continue;
    values[iso3]![def.id] = point.v;
    provenance[iso3]![def.id] = { y: point.y, src: point.src ?? fileSrc, est: point.est === true };
  }

  // Coverage: sparse indicators fall back, full ones must be present.
  const excluded: Record<string, string[]> = {};
  for (const def of INDICATORS) {
    for (const iso3 of modeled) {
      if (values[iso3]![def.id] !== undefined) continue;
      if (def.coverage === 'sparse' && seen.has(def.id)) {
        values[iso3]![def.id] = def.fallback ?? 0;
        provenance[iso3]![def.id] = { y: now.getUTCFullYear(), src: 'registry fallback', est: true, fallback: true };
        continue;
      }
      if (def.impute && seen.has(def.id)) {
        values[iso3]![def.id] = def.impute.value;
        provenance[iso3]![def.id] = { y: now.getUTCFullYear(), src: `imputed: ${def.impute.reason}`, est: true, imputed: true };
        issues.push({ level: 'warn', code: 'imputed', indicator: def.id, iso3, message: `no value found; using ${def.impute.value} (${def.impute.reason})` });
        continue;
      }
      issues.push({ level: 'error', code: 'missing', indicator: def.id, iso3, message: seen.has(def.id) ? 'no value' : 'indicator file does not exist yet' });
      (excluded[iso3] ??= []).push(def.id);
    }
  }

  // World shares cannot exceed the world.
  for (const def of INDICATORS) {
    if (!def.unit.startsWith('% of world')) continue;
    const total = [...modeled].reduce((s, iso3) => s + (values[iso3]![def.id] ?? 0), 0);
    if (total > 100.5) {
      issues.push({ level: 'error', code: 'world-total', indicator: def.id, message: `shares sum to ${total.toFixed(1)}% of the world` });
    }
  }

  for (const iso3 of modeled) crossChecks(iso3, values[iso3]!, issues);

  // Totals over the modeled set must look like (most of) the world.
  const total = (id: string) => [...modeled].reduce((s, iso3) => s + (values[iso3]![id] ?? 0), 0);
  const complete = (id: string) => [...modeled].every((iso3) => values[iso3]![id] !== undefined);
  const worldCheck = (id: string, lo: number, hi: number, what: string) => {
    if (!complete(id)) return;
    const t = total(id);
    if (t < lo || t > hi) {
      issues.push({ level: 'error', code: 'world-total', indicator: id, message: `${what} over the modeled set is ${t.toExponential(3)}, expected between ${lo.toExponential(2)} and ${hi.toExponential(2)}` });
    }
  };
  worldCheck('population', 6.8e9, 8.4e9, 'population');
  worldCheck('gdp_usd', 8.5e13, 1.35e14, 'GDP (US$)');
  worldCheck('gdp_ppp', 1.5e14, 2.4e14, 'GDP (PPP)');
  worldCheck('electricity_generation_twh', 24_000, 36_000, 'electricity generation (TWh)');
  worldCheck('primary_energy_twh', 130_000, 210_000, 'primary energy (TWh)');
  worldCheck('labor_force', 2.9e9, 4.1e9, 'labour force');
  worldCheck('tourism_receipts_usd', 7e11, 2.4e12, 'tourism receipts');
  if (complete('niip_usd') && complete('gdp_usd')) {
    const gap = total('niip_usd') / total('gdp_usd');
    if (Math.abs(gap) > 0.12) {
      issues.push({ level: 'warn', code: 'world-total', indicator: 'niip_usd', message: `net foreign positions sum to ${(gap * 100).toFixed(1)}% of GDP instead of ~0; the model spreads the gap by GDP share` });
    }
  }

  const countries: Record<string, Record<string, number>> = {};
  const keptProvenance: Record<string, Record<string, Provenance>> = {};
  for (const iso3 of modeled) {
    if (excluded[iso3]) continue;
    countries[iso3] = values[iso3]!;
    keptProvenance[iso3] = provenance[iso3]!;
  }

  return {
    issues,
    dataset: { generated: now.toISOString().slice(0, 10), countries, provenance: keptProvenance, excluded },
  };
}
