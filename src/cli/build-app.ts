/** Generate optional, versioned first views from the same pure engine the
 * worker runs. An app built with plain Vite falls back to local simulation. */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { simulate, buildInputs } from '../model';
import { PACES, standard, scenarioKey, scenarioParams, summarize } from '../app/scenario';
import { annualPage, publication, splitSummary, yearbook } from '../app/snapshots';
import type { MapDataset } from '../app/data';

const digest = createHash('sha256');
for (const path of ['src/model', 'src/data', 'data/benchmarks', 'data/projections', 'data/trade']) {
  for (const name of readdirSync(path, { recursive: true, encoding: 'utf8' }).sort()) {
    if (name.endsWith('.ts') || name.endsWith('.json')) digest.update(join(path, name)).update(readFileSync(join(path, name)));
  }
}
const file = 'data/build/dataset.json';
for (const path of [file, 'src/app/snapshots.ts', 'src/app/scenario.ts', 'src/app/robot-trial.ts', 'src/cli/build-app.ts']) digest.update(readFileSync(path));
const edition = digest.digest('hex').slice(0, 16);
const directory = 'projections-' + edition;
const cache = join('.cache', directory);

function prepare() {
  const dataset: MapDataset = JSON.parse(readFileSync(file, 'utf8'));
  for (const pace of PACES) for (const early of [false, true]) {
    const scenario = standard(pace);
    scenario.toggles.earlyRobots = early;
    const key = scenarioKey(scenario);
    const out = join(cache, publication(scenario)!);
    mkdirSync(out, { recursive: true });
    const write = (name: string, data: unknown) => writeFileSync(join(out, name + '.json.gz'),
      gzipSync(JSON.stringify({ edition, key, data }), { level: 2 }));
    const params = scenarioParams(scenario);
    const result = simulate(buildInputs(dataset, dataset.geo, params), params);
    const error = result.issues.find((x) => x.level === 'error');
    if (error) throw new Error([key, error.year, error.iso3, error.message].join(' · '));
    for (const [part, data] of Object.entries(splitSummary(summarize(result)))) write(part, data);
    write('start', yearbook(result));
    for (let t = 1; t < result.years.length; t++) write(String(result.years[t]), annualPage(result, t));
    console.log('Prepared', key, result.years.length, 'years and', result.inputs.length, 'countries');
  }
  writeFileSync(join(cache, 'complete'), edition);
}

if (!existsSync(join(cache, 'complete'))) prepare();
await build({ define: { 'import.meta.env.VITE_PROJECTIONS': JSON.stringify(edition) } });
cpSync(cache, join('dist', 'assets', directory), { recursive: true });

