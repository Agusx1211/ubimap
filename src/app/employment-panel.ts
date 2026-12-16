import { careerPanel } from './career-panel';
import type { CountryInput, CountryYear } from '../model/types';
import { jobOutcomes } from '../model/outcomes';
import { count, money, pct, times } from './format';
import { facts, fold, hero, note, tiles } from './panel-parts';
import type { View } from './panel';

const hours = (x: number) => x.toFixed(1) + ' h';
const hourly = (x: number) => x < 1000 ? '$' + x.toFixed(2) : money(x);

export function jobsView(view: View, rows: CountryYear[], c?: CountryInput) {
  const x = jobOutcomes(rows);
  const caption = count(x.seeking) + ' people looking for work out of ' + count(x.active) + ' in the labor force';
  const display = hero('Unemployment', pct(x.unemployment, 1), '', caption) +
    tiles([['Employed', count(x.employed)], ['Office roles', count(x.office)], ['Hands-on', count(x.physical)]]);
  const moves = view.t === 0 ? note('The simulation starts here. Select a later year for hires, searches and changes of occupation.') :
    facts([
      ['Found work after searching', count(x.hired)], ['Left work and started a search', count(x.started)],
      ['Still looking after a year', count(x.continued)], ['Office to hands-on work', count(x.toPhysical)],
      ['Hands-on to office work', count(x.toOffice)], ['Exposed to displacement', count(x.exposed)],
    ]) + note('Each person has one starting and one ending status. Workers exposed to displacement may find work again in the same year. Counts include proportional changes in the labor force.');
  const participation = facts([
    ['Baseline workforce', count(x.potential)],
    ['Working or seeking work', count(x.active)],
    ['Outside due to transfer income', count(x.inactive) + ' · ' + pct(x.inactive / x.potential, 1)],
    ['Left the labor force this year', count(x.left)],
    ['Rejoined this year', count(x.returned)],
  ]) + note('Someone who stops searching leaves the labor force. The unemployment rate counts only active job seekers. The baseline uses the same population and ages without a response to UBI.') +
    note('Receiving income can make a shorter week or time away from work affordable. Workers can come back as earnings or transfers change. The response is especially uncertain at high UBI levels.') +
    '<p class="sources"><a target="_blank" rel="noopener" href="https://doi.org/10.1093/qje/qjag042">US cash-transfer experiment ↗</a></p>';
  const details = careerPanel(rows) + fold('job-changes', 'Who found or left work', moves, true) +
    fold('participation', 'Who stopped working or looking?', participation, true) +
    fold('job-hours', 'Work week & gross hourly pay', facts([
      ['Office hours per week', hours(x.weekOffice)], ['Hands-on hours per week', hours(x.weekPhysical)],
      ['Office pay per hour', hourly(x.hourlyOffice)], ['Hands-on pay per hour', hourly(x.hourlyPhysical)],
    ]) + note('Hourly pay divides annual gross employee earnings by 52 weeks of average hours worked, in 2026 US purchasing power. Shorter schedules and time spent looking for work affect production separately.'), true) +
    fold('occupation-fit', 'How workers choose a job', (c ? facts([
      ['Office tasks per worker at equal hours', times(rows[0]!.jobs.officeFit)],
      ['Hands-on tasks per worker at equal hours', times(rows[0]!.jobs.physicalFit)],
    ]) + note('These figures compare the mix of people in each field with 2026 at the same hours and technology.') : '') +
    note('Workers compare take-home offers at a normal work week. UBI is paid in either job. It can change schedules and decisions to work while leaving the relative offer unchanged.') +
    note('People differ in their strengths. As more move into a field, new entrants may need more time for the same tasks. People who stay in a shrinking field tend to be better matched to it.') +
    note('Each year, new offers get ' + pct(1 / view.result.params.offerYears, 1) + ' weight. The rest comes from earlier expectations. In 188 historical comparisons, this kind of adjustment barely improved on leaving the job mix unchanged.') +
    note('A 1% improvement in pay for the same tasks raises the odds of choosing that job by about ' + view.result.params.jobChoice +
      '%. Retraining and job searches slow the change. The response is a scenario assumption.')) +
    fold('job-method', 'How jobs change', (c ? facts([
      ['Starting unemployment', pct(c.work.unemployment, 1) + ' · ILO ' + c.work.rateYear],
      ['Searching a year or longer', pct(c.work.longTerm, 1)],
      ['Search duration source', c.work.durationYear ? 'ILOSTAT ' + c.work.durationYear : 'Median of reporting countries'],
      ['Working hours', c.work.hoursYear ? 'By occupation · ' + c.work.hoursYear : 'National average · ' + c.work.weekYear],
    ]) : facts([
      ['Starting unemployment', 'ILO estimates · 2025'],
      ['Measured search duration', rows.filter((_, i) => view.result.inputs[i]!.work.durationYear).length + ' of ' + rows.length],
      ['Hours by occupation', rows.filter((_, i) => view.result.inputs[i]!.work.hoursYear).length + ' of ' + rows.length],
    ])) + note('Missing search durations use the median of reporting countries. Missing hours by occupation use the national average. The world rate weights countries by their labor force.') +
    note('Hiring and job loss initially balance. When machines take over more tasks and full-time pay for that work falls, some workers need a new match. Bigger gaps in take-home pay encourage people to retrain. Some find work within the year, others keep looking.') +
    note('Search duration is used to estimate hiring chances. The base yearly adjustment toward better-paid jobs is ' + pct(view.result.params.retrainRate, 1) + '. These assumptions are uncertain, especially during rapid automation.') +
    '<p class="sources"><a target="_blank" rel="noopener" href="https://ilostat.ilo.org/topics/unemployment-and-labour-underutilization/">ILOSTAT unemployment ↗</a> · <a target="_blank" rel="noopener" href="https://www.bls.gov/emp/tables/occupational-separations-and-openings.htm">US job transfers ↗</a></p>');
  return { display, details };
}
