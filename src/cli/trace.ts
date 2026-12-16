import { traceYear } from '../model/diagnostics';
import { options, runScenario } from './scenarios';

const { pace, toggles, rates, efficiency, entry, country, investment, year, csv } = options('trace');
const runs = [false, true].map((earlyRobots) => runScenario(pace, { ...toggles, earlyRobots }, rates, efficiency, entry));
const data = runs[0]!.years.flatMap((y, t) =>
  year === undefined || y === year ? runs.map((r) => traceYear(r, t, country, investment)) : []);
if (csv) {
  // All fields are numbers, internal enumerations, or validated ISO codes.
  console.log(Object.keys(data[0]!).join(','));
  for (const row of data) console.log(Object.values(row).join(','));
} else {
  console.log(`World rolls forward under the ${pace} pace. One change in paired rows is physical capability by 2031.`);
  console.log(`Fleet in millions, utilization in %. ETF reinvests $${investment.toLocaleString('en-US')} in 2026 USD. Annual pay and monthly UBI for ${country} in 2026 purchasing power.`);
  const headers = ['Year', 'Path', 'Can do %', 'Robot limit', 'Grid limit', 'Metal limit', 'Fleet M', 'Use %', 'Metal ×', 'ETF $', 'Office', 'Hands-on', 'UBI'];
  const rows = data.map((r) => [
    String(r.year), r.path, (100 * r.frontier).toFixed(1), r.robot_limit, r.grid_limit, r.metal_limit,
    (r.robots_installed / 1e6).toFixed(2), r.robot_utilization === null ? '—' : (100 * r.robot_utilization).toFixed(1),
    r.metal_price.toFixed(2), ...[r.world_reinvested_usd, r.annual_office_pay_ppp, r.annual_hands_on_pay_ppp, r.monthly_ubi_ppp]
      .map((x) => Math.round(x).toLocaleString('en-US')),
  ]);
  const widths = headers.map((h, j) => Math.max(h.length, ...rows.map((r) => r[j]!.length)));
  for (const row of [headers, ...rows]) {
    console.log(row.map((v, j) => j === 1 || j >= 3 && j <= 5 ? v.padEnd(widths[j]!) : v.padStart(widths[j]!)).join('  '));
  }
}
for (const run of runs) {
  if (run.issues.length) console.error(run.params.toggles.earlyRobots ? '99%-2031' : 'regular', run.issues.length, 'issues', run.issues.slice(0, 3));
  if (run.issues.some((i) => i.level === 'error')) process.exitCode = 1;
}
