/**
 * Validates data/ against the registry.
 *   npm run data:check                 full report
 *   npm run data:check -- id id ...    only issues touching these indicators
 *   npm run data:check -- --gaps       machine-readable list of missing, stale or rejected values
 * Exits non-zero when there are errors in scope.
 */
import { checkDeposits } from '../data/deposits';
import { checkFarmTrade } from '../data/food-trade';
import { checkFood } from '../data/food';
import { checkOwnership } from '../data/ownership';
import { checkBuildings } from '../data/buildings';
import { checkFixedAssets } from '../data/fixed-assets';
import { checkLithium } from '../data/lithium';
import { checkSolar } from '../data/solar';
import { checkGeothermal } from '../data/geothermal';
import { checkCorridors } from '../data/corridors';
import { checkFuels } from '../data/fuels';
import { checkWind } from '../data/wind';
import { checkDispersion } from '../data/dispersion';
import { checkSwings } from '../data/swings';
import { checkListings } from '../data/listings';
import { checkCredit } from '../data/credit';
import { checkGrowth } from '../data/growth';
import { checkWork } from '../data/work';
import { checkEquipment } from '../data/equipment';
import { checkMineCapacity } from '../data/mine-capacity';
import { checkMetals } from '../data/metals';
import { checkConstruction } from '../data/power';
import { checkBenchmarks } from '../data/benchmarks';
import { checkPartners } from '../data/partners';
import { checkDemography } from '../data/demography';
import { INDICATOR_BY_ID } from '../data/registry';
import { loadRawData } from '../data/load';
import { validateData, type Issue } from '../data/validate';

const args = process.argv.slice(2);
const gapsOnly = args.includes('--gaps');
const only = new Set(args.filter((a) => !a.startsWith('--')));
for (const id of only) {
  if (!INDICATOR_BY_ID.has(id)) {
    console.error(`unknown indicator "${id}"`);
    process.exit(2);
  }
}

checkCorridors();
checkGeothermal();
checkSolar();
checkLithium();
checkFixedAssets();
checkBuildings();
checkFood();
checkFarmTrade();
checkDeposits();
checkOwnership();
checkBenchmarks();
checkConstruction();
checkMetals();
checkMineCapacity();
checkEquipment();
checkWork();
checkGrowth();
checkListings();
checkCredit();
checkSwings();
checkDispersion();
checkWind();
checkFuels();
checkPartners();
checkDemography();
const raw = loadRawData();
const result = validateData(raw.files, raw.patches);
const inScope = (i: Issue) => only.size === 0 || (i.indicator !== undefined && only.has(i.indicator));
const issues = [...raw.issues, ...result.issues].filter(inScope);

if (gapsOnly) {
  // Everything a gap-filling pass should look at: missing, stale and rejected values.
  const gaps: Record<string, string[]> = {};
  for (const i of issues) {
    if (!i.indicator || !i.iso3) continue;
    if (i.code === 'missing' || i.code === 'stale' || i.code === 'out-of-range' || i.code === 'bad-value') {
      const list = (gaps[i.indicator] ??= []);
      if (!list.includes(i.iso3)) list.push(i.iso3);
    }
  }
  console.log(JSON.stringify(gaps, null, 1));
  process.exit(0);
}

const errors = issues.filter((i) => i.level === 'error');
const warnings = issues.filter((i) => i.level === 'warn');

const missing = errors.filter((i) => i.code === 'missing');
const other = errors.filter((i) => i.code !== 'missing');

const byIndicator = new Map<string, string[]>();
for (const i of missing) {
  const key = i.indicator as string;
  if (!byIndicator.has(key)) byIndicator.set(key, []);
  byIndicator.get(key)!.push(i.iso3 as string);
}
if (byIndicator.size > 0) {
  console.log('MISSING VALUES');
  for (const [id, list] of byIndicator) {
    console.log(`  ${id} (${list.length}): ${list.length > 40 ? 'all or most countries' : list.join(' ')}`);
  }
}
const line = (i: Issue) => `  [${i.code}] ${i.indicator ?? '-'} ${i.iso3 ?? ''}: ${i.message}`;
if (other.length > 0) {
  console.log('ERRORS');
  for (const i of other) console.log(line(i));
}
if (warnings.length > 0) {
  console.log('WARNINGS');
  for (const i of warnings.slice(0, 80)) console.log(line(i));
  if (warnings.length > 80) console.log(`  … and ${warnings.length - 80} more`);
}
const modeledCount = Object.keys(result.dataset.countries).length;
console.log(
  `\n${errors.length} errors (${missing.length} missing values), ${warnings.length} warnings; ` +
    `${modeledCount} countries complete, ${Object.keys(result.dataset.excluded).length} incomplete.`,
);
process.exit(errors.length > 0 ? 1 : 0);
