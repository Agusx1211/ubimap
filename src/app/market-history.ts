import reports from '../../data/benchmarks/market-tests.json';
import { episodes, type BorrowingYear, type RatePlan } from '../model/borrowing';
import { facts, fold, note } from './panel-parts';
import { pct } from './format';

const pp = (x: number) => (x > 0 ? '+' : '') + (x * 100).toFixed(2) + ' pp';
const episodesButton = '<button class="inline-action" data-market-settings>Choose borrowing conditions →</button>';

export function marketConditions(rates: RatePlan, b: BorrowingYear, required: number, rate: number, year: number) {
  const title = rates.mode === 'historical' ? 'Borrowing conditions · ' + year : 'Stress-test borrowing costs';
  const event = rates.mode === 'neutral' ? note('The base scenario assumes no unexpected change in bond yields. A four-year replay can change project financing, public debt costs and share prices together.') :
    '<h4>' + episodes[rates.episode] + '</h4>' + note(
      b.phase === 'normal' ? `This replay begins in ${rates.start}. Earlier years are unchanged.` :
      b.phase === 'replay' ? `In ${year}, borrowers face the change in US yields through December ${b.sourceYear}, measured from December ${rates.episode - 1}.` :
        'The four-year replay is over. Treasury and corporate borrowing costs move back toward normal at separate rates.') +
    facts([
      ['Change in Treasury yield', pp(b.treasury)],
      ['Change in corporate spread', pp(b.spread)],
      ['Base cost of new project funds', pct(required + b.treasury + b.spread, 2)],
      ['Change in public debt coupon', pp(b.coupon)],
      ['Valuation rate for shares', pct(rate, 2)],
    ]) + note('Firms face both changes when ordering new equipment. Governments refinance gradually. This experiment holds expected inflation constant and applies US rate changes worldwide.');
  return fold('credit', title, event + episodesButton, rates.mode === 'historical');
}

const recent = reports.recent[0]!;
const history = recent.windows;

function returnsChart() {
  const series = ['projected', 'withRates', 'observed'] as const;
  const values = history.flatMap((r) => series.map((k) => r[k] - 1));
  const high = Math.ceil(Math.max(...values) * 5) / 5, low = Math.floor(Math.min(...values) * 5) / 5;
  const x = (i: number) => 38 + 253 * i / (history.length - 1);
  const y = (v: number) => 10 + 106 * (high - v) / (high - low);
  const level = (v: number) => `<path class="grid-line" d="M37 ${y(v)}H296"/>
    <text x="32" y="${y(v) + 3}" text-anchor="end">${pct(v)}</text>`;
  const line = (k: typeof series[number]) => history.map((r, i) =>
    (i === 0 ? 'M' : 'L') + x(i).toFixed(1) + ' ' + y(r[k] - 1).toFixed(1)).join(' ');
  return `<svg class="history-plot market-plot" viewBox="0 0 310 140" role="img"
    aria-label="US nonfinancial companies, 2000 to 2025. The price model misses most large losses. Observed interest rates bring some declines closer.">
    ${[low, 0, high].map(level).join('')}
    ${history.map((r, i) => r.to % 5 === 0 ?
      `<text x="${x(i)}" y="134" text-anchor="middle">${r.to}</text>` : '').join('')}
    <path d="${line('projected')}" class="estimate"/>
    <path d="${line('withRates')}" class="adjusted"/>
    <path d="${line('observed')}" class="actual"/>
    ${history.map((r, i) => `<circle class="history-point" cx="${x(i)}" cy="${y(r.observed - 1)}" r="2" fill="var(--accent)">
      <title>${r.to} · Base ${pct(r.projected - 1, 1)} · With rates ${pct(r.withRates - 1, 1)} · Observed ${pct(r.observed - 1, 1)}</title></circle>`).join('')}
    </svg>
    <div class="history-key market-key"><span>Base</span><span>With rates</span><span>Observed</span></div>`;
}

export function marketHistory() {
  const annual = reports.full[0]!.all;
  const worst = history.reduce((a, b) => a.observed < b.observed ? a : b);
  const { neutral: old, repriced: next } = recent;
  const error = (n: number) => n.toFixed(1);
  return fold('market-history', 'How well did the prices hold up?',
    note(`Even with actual profits, investment and inflation, the base pricing rule caught just ${annual.matchedFalls} of ${annual.falling} years with losses from 1947 to 2025. Real markets swung further than the model suggests.`) +
    '<h4>US nonfinancial companies · real annual return</h4>' + returnsChart() +
    facts([
      [worst.to + ' · model with steady rates', pct(worst.projected - 1, 1)],
      [worst.to + ' · with actual borrowing costs', pct(worst.withRates - 1, 1)],
      [worst.to + ' · observed return', pct(worst.observed - 1, 1)],
    ]) +
    '<h4>2000–25 · annual losses caught</h4>' +
    facts([
      ['Base model', old.matchedFalls + ' of ' + old.falling],
      ['With observed bond yields', next.matchedFalls + ' of ' + next.falling],
      ['False alarms with yields', String(next.predictedFalls - next.matchedFalls)],
    ]) +
    note('This is a historical replay. It uses financial statements and bond yields that investors could only know later. The ownership and interest rate estimates in the 2000–25 test use data through 1999. The full-period replay uses a later ownership estimate.') +
    '<h4>Size of the miss · base / with rates</h4>' +
    facts(reports.recent.map(({ years, neutral, repriced }) =>
      [years === 1 ? 'One year' : years + ' years', error(neutral.projected.mean) + ' / ' + error(repriced.projected.mean)])) +
    note('Lower is better. Each score is the mean absolute gap in log ending wealth × 100, with cash distributions reinvested. Longer periods overlap. Ten-year errors were close to those from simply earning the starting earnings yield. The simpler rule did slightly better for purchases after 1985.') +
    note('The test covers a US business sector, including private companies. It excludes banks and cannot validate the all-world fund or future AI gains. The figures stay fixed across scenarios.') +
    '<p class="sources"><a target="_blank" rel="noopener" href="https://www.federalreserve.gov/releases/z1/20261210/">Federal Reserve accounts ↗</a> · <a target="_blank" rel="noopener" href="https://fred.stlouisfed.org/series/GS10">Treasuries ↗</a> · <a target="_blank" rel="noopener" href="https://www.federalreserve.gov/econres/economic-research-data.htm">Credit spreads ↗</a> · <a target="_blank" rel="noopener" href="https://fred.stlouisfed.org/series/CPIAUCNS">Inflation ↗</a></p>');
}
