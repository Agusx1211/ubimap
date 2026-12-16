/**
 * Fetches every indicator that has a machine-readable source and writes
 * data/indicators/<id>.json. Usage: npm run data:fetch [-- id id ...]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ISO3_LIST } from '../data/countries';
import { DATA_DIR } from '../data/load';
import { INDICATORS, type Db } from '../data/registry';
import type { DataPoint, IndicatorFile } from '../data/validate';

const modeled = new Set(ISO3_LIST);
const today = new Date().toISOString().slice(0, 10);

/** curl honours the proxy environment, Node's fetch does not by default. */
function httpGet(url: string): string {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      return execFileSync('curl', ['-sS', '--fail', '-m', '90', '-L', url], {
        encoding: 'utf8',
        maxBuffer: 256 * 1024 * 1024,
      });
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(`GET ${url} failed: ${(lastErr as Error).message.split('\n')[0]}`);
}

type Series = Map<string, Map<number, number>>; // iso3 → year → value

function pickLatest(series: Series, agg: 'latest' | 'mean5' | 'mean10'): Record<string, DataPoint> {
  const out: Record<string, DataPoint> = {};
  for (const [iso3, byYear] of series) {
    const years = [...byYear.keys()].sort((a, b) => b - a);
    const latest = years[0];
    if (latest === undefined) continue;
    if (agg === 'latest') {
      out[iso3] = { v: byYear.get(latest) as number, y: latest };
      continue;
    }
    const n = agg === 'mean5' ? 5 : 10;
    const window = years.slice(0, n);
    const mean = window.reduce((s, y) => s + (byYear.get(y) as number), 0) / window.length;
    out[iso3] = { v: mean, y: latest, note: `mean of ${window.length} years ending ${latest}` };
  }
  return out;
}

const LAST_ACTUAL_YEAR = new Date().getUTCFullYear() - 1; // later years are projections

function fetch360(db: Db, code: string): { values: Series; url: string; name: string } {
  const indicator = db === 'WB_WDI' ? `WB_WDI_${code.replace(/\./g, '_')}` : `IMF_WEO_${code}`;
  const base = `https://data360api.worldbank.org/data360/data?DATABASE_ID=${db}&INDICATOR=${indicator}`;
  // Rows broken down by sex/age/urbanisation: prefer the totals, fall back to
  // whatever single breakdown the series is published with.
  const strict: Series = new Map();
  const loose: Series = new Map();
  const isTotal = (dim: string | undefined | null) => dim === undefined || dim === null || dim === '_T' || dim === '_Z';
  const put = (series: Series, iso3: string, y: number, v: number) => {
    let byYear = series.get(iso3);
    if (!byYear) series.set(iso3, (byYear = new Map()));
    byYear.set(y, v);
  };
  let skip = 0;
  let count = Infinity;
  while (skip < count) {
    const page = JSON.parse(httpGet(`${base}&skip=${skip}`)) as {
      count: number;
      value: Array<{ REF_AREA: string; TIME_PERIOD: string; OBS_VALUE: string | null; SEX?: string; AGE?: string; URBANISATION?: string }>;
    };
    count = page.count;
    if (page.value.length === 0) break;
    for (const row of page.value) {
      if (!modeled.has(row.REF_AREA) || row.OBS_VALUE === null || row.OBS_VALUE === '') continue;
      const v = Number(row.OBS_VALUE);
      const y = Number(row.TIME_PERIOD);
      if (!Number.isFinite(v) || !Number.isInteger(y) || y > LAST_ACTUAL_YEAR) continue;
      put(loose, row.REF_AREA, y, v);
      if (isTotal(row.SEX) && isTotal(row.AGE) && isTotal(row.URBANISATION)) put(strict, row.REF_AREA, y, v);
    }
    skip += page.value.length;
  }
  const values = strict.size > 0 ? strict : loose;
  if (values.size === 0) throw new Error(`Data360 has no rows for ${indicator}`);
  return {
    values,
    url: `https://data360.worldbank.org/en/indicator/${indicator}`,
    name: db === 'WB_WDI' ? `World Bank World Development Indicators, ${code}` : `IMF World Economic Outlook, ${code}`,
  };
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] as string;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      cells.push(cur);
      cur = '';
    } else cur += ch;
  }
  cells.push(cur);
  return cells;
}

const sources = new Map<string, { header: string[]; rows: string[][] }>();
const OWID_URL = 'https://raw.githubusercontent.com/owid/energy-data/master/owid-energy-data.csv';

function fetchOwid(column: string, emissions: boolean): { values: Series; url: string; name: string } {
  const url = emissions ? 'https://raw.githubusercontent.com/owid/co2-data/master/owid-co2-data.csv' : OWID_URL;
  let owidCache = sources.get(url);
  if (!owidCache) {
    const lines = httpGet(url).split('\n').filter((l) => l.length > 0);
    owidCache = { header: parseCsvLine(lines[0] as string), rows: lines.slice(1).map(parseCsvLine) };
    sources.set(url, owidCache);
  }
  const col = owidCache.header.indexOf(column);
  const iso = owidCache.header.indexOf('iso_code');
  const year = owidCache.header.indexOf('year');
  if (col < 0 || iso < 0 || year < 0) throw new Error(`OWID data has no column "${column}"`);
  const values: Series = new Map();
  for (const row of owidCache.rows) {
    const iso3 = row[iso] as string;
    const raw = row[col];
    if (!modeled.has(iso3) || raw === undefined || raw === '') continue;
    const v = Number(raw);
    const y = Number(row[year]);
    if (!Number.isFinite(v) || !Number.isInteger(y)) continue;
    let byYear = values.get(iso3);
    if (!byYear) values.set(iso3, (byYear = new Map()));
    byYear.set(y, v);
  }
  return { values, url, name: emissions ? 'Our World in Data, Global Carbon Budget, territorial CO₂ excluding land use' : `Our World in Data energy dataset (Ember, Energy Institute), column ${column}` };
}

function main(): void {
  const only = new Set(process.argv.slice(2));
  const outDir = join(DATA_DIR, 'indicators');
  mkdirSync(outDir, { recursive: true });
  let failed = 0;
  for (const def of INDICATORS) {
    if (def.source.kind === 'manual') continue;
    if (only.size > 0 && !only.has(def.id)) continue;
    try {
      const src = def.source;
      const fetched = src.kind === 'd360' ? fetch360(src.db, src.code) : fetchOwid(src.column, src.kind === 'owid-co2');
      const agg = src.kind === 'd360' ? src.agg : 'latest';
      const values = pickLatest(fetched.values, agg);
      if (src.kind === 'd360' && src.alt) {
        const alt = fetch360(src.alt.db, src.alt.code);
        for (const [iso3, point] of Object.entries(pickLatest(alt.values, agg))) {
          const have = values[iso3];
          if (have && have.y >= def.minYear) continue;
          if (have && have.y >= point.y) continue;
          values[iso3] = { ...point, src: alt.url, note: [alt.name, point.note].filter(Boolean).join('; ') };
        }
      }
      const file: IndicatorFile = {
        id: def.id,
        unit: def.unit,
        source: { name: fetched.name, url: fetched.url, retrieved: today },
        values: Object.fromEntries(Object.entries(values).sort(([a], [b]) => a.localeCompare(b))),
      };
      writeFileSync(join(outDir, `${def.id}.json`), JSON.stringify(file, null, 1) + '\n');
      const missing = ISO3_LIST.filter((c) => !values[c]);
      console.log(`${def.id}: ${Object.keys(values).length}/${ISO3_LIST.length}${missing.length ? `  missing ${missing.join(' ')}` : ''}`);
    } catch (err) {
      failed++;
      console.error(`${def.id}: FAILED — ${(err as Error).message}`);
    }
  }
  if (failed > 0) process.exitCode = 1;
}

main();
