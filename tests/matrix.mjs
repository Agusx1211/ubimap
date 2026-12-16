/**
 * Full 75-year sweep of the selectable paces and switches, both ends
 * of every slider, and mixed adverse conditions. Run with npm run test:matrix.
 * A printed scenario key also works in a page URL after #.
 */
import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { LEVERS, LEVER_KEYS, PACES, TOGGLE_KEYS, scenarioKey, scenarioParams, standard } from '../src/app/scenario.ts';
import { buildInputs, simulate } from '../src/model/index.ts';

function scenarios() {
  const cases = [];
  for (const pace of PACES) {
    for (let mask = 0; mask < 2 ** TOGGLE_KEYS.length; mask++) {
      const s = standard(pace);
      for (const [j, key] of TOGGLE_KEYS.entries()) s.toggles[key] = !!(mask & (1 << j));
      cases.push(s);
    }
  }
  for (const episode of [1979, 2000, 2007, 2022]) {
    for (const pace of PACES) {
      const s = standard(pace);
      s.rates = { mode: 'historical', episode, start: 2031 };
      cases.push(s);
    }
  }
  for (const pace of PACES) {
    for (const listingBasis of ['profits', 'steady']) {
      const s = standard(pace);
      s.listingBasis = listingBasis;
      if (listingBasis === 'profits') s.policy.entrants = 50;
      cases.push(s);
    }
    for (const diet of [20, 30, 60]) {
      const food = standard(pace);
      food.toggles.energyToCalories = true;
      food.policy.diet = diet;
      cases.push(food);
    }
  }
  // A thin residual lithium market can flip both collector metal bids.
  for (const cellCost of [0, 50, 100, 150]) {
    const s = standard('base');
    s.rates = { mode: 'historical', episode: 2000, start: 2031 };
    Object.assign(s.policy, { cellCost, otherLi: 0 });
    cases.push(s);
  }
  for (const extreme of ['min', 'max']) {
    for (const k of LEVER_KEYS) {
      const s = standard('base');
      s.policy[k] = LEVERS[k][extreme];
      if (k === 'diet') s.toggles.energyToCalories = true;
      cases.push(s);
    }
    for (const pace of PACES) {
      for (const toggles of [true, false]) {
        const s = standard(pace);
        for (const key of TOGGLE_KEYS) s.toggles[key] = toggles;
        for (const k of LEVER_KEYS) s.policy[k] = LEVERS[k][extreme];
        cases.push(s);
      }
    }
  }
  for (const pace of PACES) {
    const s = standard(pace);
    Object.assign(s.toggles, { earlyRobots: true, lifeExtension: true, blocPooling: true });
    Object.assign(s.policy, { solar: 1, ore: 150, cellCost: 150, build: 200, otherLi: 300, ceiling: 99 });
    cases.push(s);
    const open = standard(pace);
    for (const key of TOGGLE_KEYS) open.toggles[key] = key !== 'aiPremium';
    Object.assign(open.policy, { solar: 50, build: 25, labor: 100, ore: 10, cellCost: 0, ceiling: 99, tax: 0 });
    cases.push(open);
  }
  // Some grids can afford less than the rounding error in a very large
  // robot bid. Exercise that margin and the full outsider-ownership case.
  const tight = standard('base');
  for (const k of LEVER_KEYS) if (!['diet', 'restart', 'outlook', 'flows', 'training'].includes(k)) tight.policy[k] = LEVERS[k].min;
  cases.push(tight);
  const outsiders = standard('fast');
  for (const k of TOGGLE_KEYS) outsiders.toggles[k] = true;
  outsiders.listingBasis = 'profits';
  outsiders.policy.entrants = 100;
  cases.push(outsiders);
  return cases;
}

if (isMainThread) {
  const started = Date.now();
  const cases = scenarios();
  const jobs = Number(process.env.MATRIX_JOBS ?? Math.min(4, availableParallelism()));
  if (!(Number.isInteger(jobs) && jobs > 0 && jobs <= cases.length)) throw new Error('Invalid MATRIX_JOBS');
  let done = 0, failed = 0, warnings = 0, peak = 0, years = 0;
  console.log(`Checking ${cases.length} scenarios with ${jobs} workers`);
  await Promise.all(Array.from({ length: jobs }, (_, i) => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: cases.filter((_, n) => n % jobs === i) });
    worker.on('message', (r) => {
      done++;
      if (r.error) {
        console.error('ERROR', r.key, JSON.stringify(r.error));
        failed++;
      } else {
        peak = Math.max(peak, r.iterations);
        years += r.years;
      }
      if (r.warnings) {
        warnings += r.warnings;
        if (process.env.MATRIX_VERBOSE) console.log('WARN', r.key, JSON.stringify(r.codes));
        if (process.env.MATRIX_DETAIL) for (const w of r.detail) console.log('DETAIL', r.key, w);
      }
      if (done % 20 === 0 || done === cases.length) console.log(`${done}/${cases.length} run, ${failed} failed, ${Math.round((Date.now() - started) / 1000)}s elapsed`);
    });
    worker.on('error', reject);
    worker.on('exit', (code) => code ? reject(new Error(`Worker exited ${code}`)) : resolve());
  })));
  console.log(`${years.toLocaleString('en-US')} country-years balanced, ${warnings} model warnings, ${peak} peak iterations`);
  if (failed || done !== cases.length) process.exitCode = 1;
} else {
  const data = JSON.parse(readFileSync('data/build/dataset.json', 'utf8'));
  for (const scenario of workerData) {
    const key = scenarioKey(scenario);
    try {
      const p = scenarioParams(scenario);
      const r = simulate(buildInputs(data, data.geo, p), p);
      if (r.years.length !== 75 || r.years.at(-1) !== 2100) throw new Error('Incomplete horizon');
      const warnings = r.issues.filter((i) => i.level === 'warn');
      const codes = Object.create(null);
      for (const i of warnings) codes[i.code] = (codes[i.code] ?? 0) + 1;
      parentPort.postMessage({
        key, warnings: warnings.length, codes, detail: warnings.map((w) => [w.code, w.year, w.iso3 ?? 'world', w.message].join(' ')), error: r.issues.find((i) => i.level === 'error'),
        iterations: Math.max(...r.world.map((w) => w.solver.iterations)), years: r.years.length * r.inputs.length,
      });
    } catch (e) {
      parentPort.postMessage({ key, error: String(e) });
    }
  }
}
