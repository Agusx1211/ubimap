import { careerOutcomes, careerRates, householdPaths, type Field } from '../model/career';
import type { Household, IncomeRates } from '../model/household';
import type { CountryInput, CountryYear } from '../model/types';
import { tenureReport } from '../model/learning';
import { stackedBar } from './charts';
import { amount, facts, fold, note } from './panel-parts';
import { count, money, pct } from './format';

const names = { office: 'office', physical: 'hands-on' };
const method = 'Each year, workers move between paid jobs, searching and being outside the labor force. We apply the model’s transition rates to everyone who began in the selected field. New hires generally earn less as they learn the job. The calculation excludes personal circumstances, retirement and migration.';

function fieldPath(rows: CountryYear[], field: Field) {
  const x = careerOutcomes(rows, field);
  const items = ([
    ['In office jobs', x.office, '#559ad4'], ['In hands-on jobs', x.physical, '#4bb99a'],
    ['Looking for work', x.seeking, '#e3ac48'], ['Outside the labor force', x.outside, '#9996b6'],
  ] as const).map(([label, value, color]) => ({ label, value, display: pct(value, 1), color }));
  const n = rows[0]!.year - x.from;
  return '<h4>Started in ' + names[field] + ' work · ' + count(x.count) + ' people</h4>' + stackedBar(items, false) +
    facts([
      ['Paid at every year-end', pct(x.uninterrupted, 1)], ['Years with paid work', x.yearsPaid.toFixed(1) + ' of ' + n],
      ['In the first year of a job', pct(x.first, 1)],
      ['Starting salary', amount(x.original)], ['Salary in the same field today', amount(x.sameField)],
      ['Mean pay after job changes', amount(x.gross)], ['After tax per month', amount(x.takeHome / 12)],
      ['Total with UBI per month', amount((x.takeHome + x.ubi) / 12)],
    ]);
}

function trainingPanel(rows: CountryYear[], fields: Field[]) {
  const titles = { first: 'Year 1', second: 'Year 2', established: 'Year 3+' };
  const sections = fields.map(field => {
    const { relative, bands } = tenureReport(rows, field);
    const entries = bands.map(b => '<tr><th scope="row">' + titles[b.stage] + '</th><td>' + pct(b.share, 1) +
      '</td><td>' + (b.people ? money(b.gross) : '—') + '</td><td>' + (b.people ? money(b.net / 12) : '—') + '</td></tr>');
    const description = field === 'office' ? 'Office jobs' : 'Hands-on jobs';
    return '<h4>' + description + '</h4>' +
      '<table class="metal-prices" aria-label="' + description + ' by experience"><thead><tr><th>In field</th>' +
      '<th>Employees</th><th>Gross / yr</th><th>Net / mo</th></tr></thead><tbody>' + entries.join('') + '</tbody></table>' +
      facts([['Output per hour vs. 2026 mix', pct(relative, 2)]]);
  });
  return fold('new-hires', 'Pay while learning a job',
    note('Switching fields or starting again after a gap begins a new spell. Compare people working in the same year at different stages. Pay excludes UBI.') +
    sections.join('') + note('Output compares the current mix of new and experienced workers with the 2026 mix, holding technology and hours fixed. Pay and output can catch up at different rates.') +
    note('The gaps use a 1982 US employer survey and local job shares where available. Training needs today are uncertain. Change the gaps under Scenario → Jobs & pay.') +
    '<p class="sources"><a target="_blank" rel="noopener" href="https://ecommons.cornell.edu/server/api/core/bitstreams/93be8173-a94c-4761-826e-171bc213fa9f/content#page=19">Employer training study, table 1 ↗</a></p>');
}

export function careerPanel(rows: CountryYear[], field?: Field) {
  const first = rows[0]!;
  const fields: Field[] = field ? [field] : ['office', 'physical'];
  if (first.career.from === first.year) return fold('job-path', 'Where workers end up',
    note('Choose a later year to follow a group of workers from here.')) + trainingPanel(rows, fields);
  const label = field ? 'If you started in ' + names[field] + ' work' : 'Where workers end up';
  return fold('job-path', label + ' · ' + first.career.from + '–' + first.year,
    note('The salary for a job describes people who hold it today. Follow the people who started there to include changes of occupation and time without pay.') +
    fields.map(f => fieldPath(rows, f)).join('') +
    note('Mean pay after job changes accounts for time in the new field and counts zero wages when out of work. The group keeps its starting country mix. UBI is paid whether or not someone works.') +
    note(method)) + trainingPanel(rows, fields);
}

export function familyPaths(input: CountryInput, row: CountryYear, family: Household, rates: IncomeRates, monthlyNonWage: number) {
  if (!family.office && !family.physical) return '';
  const c = row.career;
  if (c.from === row.year) return fold('household-jobs', 'What if these jobs change?',
    note('Choose a later year to see the effect of switches between paid work, job searches and leaving the labor force.'));
  const x = householdPaths(c, family, rates, monthlyNonWage, careerRates(input, row, rates, family.level));
  const likely = x.distribution.slice().sort((a, b) => b.mass - a.mass).slice(0, 5);
  const top = likely.map(d => '<tr><td>' + d.office + '</td><td>' + d.physical + '</td><td>' +
    (family.office + family.physical - d.office - d.physical) + '</td><td>' + pct(d.mass, 1) + '</td><td>' + money(d.income) + '</td></tr>').join('');
  return fold('household-jobs', 'If these were your jobs in ' + c.from,
    note('Start with your selected jobs in ' + c.from + ' and allow each worker to switch fields, look for work or leave the workforce through ' + row.year + '. Everyone keeps UBI. Monthly income uses your pay level in each destination field, adjusted for how recently people started. Each job mix shows its average across those work histories.') +
    facts([
      ['All earners employed now', pct(x.allPaid, 1)], ['None employed now', pct(x.nonePaid, 1)],
      ['All paid at every year-end', pct(x.uninterrupted, 1)], ['Income without wages', amount(monthlyNonWage)],
      ['Average across job outcomes', amount(x.mean)], ['Middle outcome', amount(x.median)],
      ['Middle 80% of outcomes', money(x.p10) + ' – ' + money(x.p90)],
    ]) +
    '<h4>' + (x.distribution.length > 5 ? 'Five most common job mixes' : 'Job mixes') + ' in ' + row.year + '</h4>' +
    '<table class="metal-prices" aria-label="Employment of original earners, share of households and monthly income">' +
    '<thead><tr><th>Office</th><th>Hands-on</th><th>Unpaid</th><th>Share</th><th>Monthly</th></tr></thead><tbody>' +
    top + '</tbody></table>' +
    note('Unpaid counts original earners without a job. Everyone you marked No salary stays without wages. Each worker changes jobs independently within the same economy, which can understate shared risks. These are illustrative household shares. They cannot predict an individual outcome.'));
}

