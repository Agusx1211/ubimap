import { options, runScenario } from './scenarios';

const { pace, toggles, rates, efficiency, entry, year = 2036 } = options('run');
const started = performance.now();
const result = runScenario(pace, toggles, rates, efficiency, entry);
const { params } = result;
const elapsed = performance.now() - started;
const t = result.years.indexOf(year);
if (t < 0) throw new Error(`year ${year} is outside ${params.startYear}–${params.endYear}`);

const rows = result.inputs
  .map((c) => {
    const r = result.countries[c.iso3]![t]!;
    const base = result.countries[c.iso3]![0]!;
    const top = Object.entries(r.revenue).sort((a, b) => b[1] - a[1])[0]!;
    return {
      iso3: c.iso3,
      'UBI $/mo': Math.round(r.ubiPerPerson / 12),
      'local $/mo': Math.round((r.ubiPerPerson * c.priceLevel) / 12),
      'office pay': Math.round(r.salary.office),
      'hands-on pay': Math.round(r.salary.physical),
      'ETF price': +r.stock.price.toFixed(2),
      'ETF incl. dividends': +r.stock.totalReturn.toFixed(2),
      'UBI start': r.ubiProgram.state === 'none' ? '—' : String(r.ubiProgram.startedYear),
      'cons x': +(r.realConsumptionPerPerson / base.realConsumptionPerPerson).toFixed(2),
      'displaced %': Math.round(r.displacement * 100),
      'prices x': +r.priceIndex.toFixed(2),
      'main source': top[0],
      'TB % GNI': +((Object.values(r.netExports).reduce((s, x) => s + x, 0) / r.gni) * 100).toFixed(1),
    };
  })
  .sort((a, b) => b['UBI $/mo'] - a['UBI $/mo']);
console.table(rows);
const w = result.world[t]!;
console.log('Annual gross pay and monthly UBI in 2026 purchasing power. Index levels in real USD per $100 at inception.');
console.log(`All-world ETF at ${year}  ${w.stock.price.toFixed(2)} per share  |  ${w.stock.totalReturn.toFixed(2)} with dividends reinvested`);
console.log(`year ${year}: prices`, Object.fromEntries(Object.entries(w.prices).map(([k, v]) => [k, +v.toFixed(3)])), 'backstop', Object.fromEntries(Object.entries(w.backstopShare).map(([k, v]) => [k, +v.toFixed(3)])));
console.log(`world GDP x${(w.gdp / result.world[0]!.gdp).toFixed(2)} since ${params.startYear}; solved ${result.years.length} years × ${result.inputs.length} countries in ${elapsed.toFixed(0)} ms`);
if (toggles.energyToCalories) {
  const best = result.inputs.map(c => {
    const x = result.countries[c.iso3]![t]!.foodProject;
    return { iso: c.iso3, cost: x.equipment + x.power, market: x.first };
  }).sort((a, b) => a.cost - b.cost)[0]!;
  console.log('Food plant efficiency', (efficiency * 100).toFixed(1) + '%', 'cheapest quote', best.iso, best.cost.toFixed(3),
    'expected price', best.market.toFixed(3), 'current supply share', (w.backstopShare.food * 100).toFixed(3) + '%');
}
const errors = result.issues.filter((i) => i.level === 'error');
const warnings = result.issues.filter((i) => i.level === 'warn');
console.log(`${errors.length} invariant errors, ${warnings.length} warnings`);
for (const i of errors.slice(0, 15)) console.log(`  ERROR [${i.code}] ${i.year} ${i.iso3 ?? ''}: ${i.message}`);
for (const i of warnings.slice(0, 8)) console.log(`  warn  [${i.code}] ${i.year} ${i.iso3 ?? ''}: ${i.message}`);
if (errors.length > 0) process.exitCode = 1;
