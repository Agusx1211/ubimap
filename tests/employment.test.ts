import { describe, expect, it } from 'vitest';
import { toyWorld, errors } from './fixture';
import { checkInvariants, makeParams, simulate } from '../src/model';
import { participation, nextHours } from '../src/model/work';
import { workBenchmark, validWork } from '../src/data/work';
import { advanceLabor, initialLabor, jobAccount, roles, occupationChoice, jobFit, jobOffers, placeWorkers } from '../src/model/employment';
import { jobOutcomes, countryRows } from '../src/model/outcomes';
import { summarize } from '../src/app/scenario';
import { amounts } from '../src/app/trend';
import { colorFor } from '../src/app/scale';

const p = makeParams('base', {}, { endYear: 2036 });
const work = { unemployment: 0.1, longTerm: 0.25, office: 35, physical: 42 };
const inputs = toyWorld();
inputs[0]!.work = work;
const c = inputs[0]!;
const history = simulate(inputs, p);
const first = history.countries[c.iso3]![0]!;
const start = initialLabor(c);
const paid = first.payroll.net;
const shock = { ...first, payroll: { ...first.payroll, net: { ...paid, physical: paid.physical * 2 } } };

describe('jobs and transitions', () => {
  it('initializes employed workers and ordinary annual turnover from the unemployment stock and search duration', () => {
    expect(errors(history)).toEqual([]);
    expect(first.jobs.employed).toBeCloseTo(c.laborForce * 0.9);
    expect(first.jobs.officeHours).toEqual(35);
    expect(first.jobs.physicalHours).toEqual(42);
    const step = advanceLabor(c, start, first, first, undefined, p);
    for (const k of roles) expect(step.people[k]).toBeCloseTo(start.people[k], 11);
    expect(step.flows.seeking.seeking).toBeCloseTo(0.025);
    expect(step.flows.office.seeking + step.flows.physical.seeking).toBeCloseTo(0.075);
    expect(step.exposed).toBe(0);
    expect(first.wage * first.jobs.employed).toBeCloseTo(first.income.human, 2);
    expect(first.salary.mean).toBeCloseTo(c.pay.mean);
  });

  it('sends workers toward a higher relative net offer and leaves some between jobs', () => {
    const moved = advanceLabor(c, start, shock, first, first, p);
    const frozen = advanceLabor(c, start, shock, first, first, { ...p, retrainRate: 0 });
    expect(moved.flows.office.physical).toBeGreaterThan(0);
    expect(moved.flows.physical.office).toBe(0);
    expect(frozen.flows.office.physical).toBe(0);
    expect(moved.people.seeking).toBeGreaterThan(work.unemployment);
    expect(moved.people.physical).toBeGreaterThan(frozen.people.physical);
    expect(moved.exposed).toBe(0);
    expect(moved.flows.office.physical).toBeCloseTo(moved.people.seeking - work.unemployment, 10);
  });

  it('requires both replacement of tasks and falling factor pay for displacement and never counts a task twice', () => {
    const improved = { ...first, officeAutomated: 0.6 };
    const pressure = { ...first, payThinking: first.payThinking * 0.75 };
    const both = { ...improved, payThinking: pressure.payThinking };
    const step = advanceLabor(c, start, both, first, first, p);
    expect(step.exposed).toBeCloseTo((0.9 - 0.075) * c.cognitiveShare * 0.25, 10);
    expect(step.people.seeking).toBeCloseTo(0.1 + step.exposed * 0.5);
    expect(advanceLabor(c, start, pressure, first, first, p).exposed).toBe(0);
    expect(advanceLabor(c, start, improved, first, first, p).exposed).toBe(0);
    expect(advanceLabor(c, step, both, first, both, p).exposed).toBe(0);
  });

  it('adjusts schedules separately without converting a shorter week into unemployment', () => {
    const step = advanceLabor(c, start, { ...shock, ubiPool: first.income.human }, first, first, p);
    expect(step.officeSchedule).toBeLessThan(step.physicalSchedule);
    expect(step.physicalSchedule).toBeLessThan(1);
    const jobs = jobAccount(c, step, c.laborForce * 2, p.jobChoice);
    expect(jobs.inactive).toBeGreaterThan(0);
    expect(jobs.employed / (jobs.potential - jobs.inactive) + jobs.unemployment).toBeCloseTo(1, 10);
    expect(jobs.officeHours).toBeCloseTo(35 * step.officeSchedule);
    expect(jobs.physicalHours).toBeCloseTo(42 * step.physicalSchedule);
  });

  it('holds all flows balanced under increasing population and detects displaced counts in the wrong row', () => {
    for (const [t, r] of history.countries[c.iso3]!.entries()) {
      const prior = history.countries[c.iso3]![Math.max(0, t - 1)]!;
      const stats = jobOutcomes([r]);
      const fromSearch = stats.seeking - stats.started + stats.hired + stats.stoppedSearch - stats.resumedSearch;
      expect(fromSearch / stats.potential).toBeCloseTo(prior.jobs.unemployment * prior.laborForce / prior.jobs.potential, 10);
      expect((stats.inactive - stats.left + stats.returned) / stats.potential).toBeCloseTo(prior.jobs.inactive / prior.jobs.potential, 10);
      expect(stats.hourlyPhysical * 52 * stats.weekPhysical).toBeCloseTo(r.salary.physical, 6);
      expect(r.payroll.employees).toBeLessThanOrEqual(r.jobs.employed * 1.0000001);
    }
    const changed = structuredClone(history);
    changed.countries[c.iso3]![1]!.jobs.flows.office.seeking += 0.01;
    expect(checkInvariants(changed).some((i) => i.code === 'job-transitions')).toBe(true);
  });

  it('uses the labor force for unemployment and employees for wage and hour averages', () => {
    const rows = countryRows(history, null, 0);
    const jobs = jobOutcomes(rows);
    expect(jobs.unemployment).toBeCloseTo(0.1 * c.laborForce / rows.reduce((s, r) => s + r.laborForce, 0));
    const s = summarize(history);
    expect(amounts(s, inputs, null, 'jobs')[0]).toBeCloseTo(jobs.unemployment);
    expect(amounts(s, inputs, 'AAA', 'jobs')[0]).toBeCloseTo(0.1);
    expect(colorFor('jobs', 0)).not.toEqual(colorFor('jobs', 0.4));
  });

  it('identifies measured hours and validates the transition probabilities', () => {
    const usa = workBenchmark('USA');
    expect(usa.hoursYear).toBeDefined();
    expect(usa.unemployment).toBeGreaterThan(0);
    expect(validWork(usa)).toBe(true);
    expect(validWork({ ...work, unemployment: 0.95 })).toBe(false);
    expect(validWork({ ...work, longTerm: 1 })).toBe(false);
    expect(validWork({ ...work, physical: 0 })).toBe(false);
  });
});

describe('occupational choice and selection', () => {
  it('preserves initial productivity and yields diminishing extra output as more people enter a role', () => {
    const fit = jobFit(c, start.people, 2);
    expect(fit.officeFit).toBeCloseTo(1, 12);
    expect(fit.physicalFit).toBeCloseTo(1, 12);
    const half = { ...start.people, office: start.people.office / 2, physical: start.people.physical + start.people.office / 2 };
    const x = jobFit(c, half, 2);
    expect(x.officeFit).toBeCloseTo(Math.SQRT2, 12);
    expect(half.office * x.officeFit / start.people.office).toBeCloseTo(Math.SQRT1_2, 12);
    expect(x.physicalFit).toBeLessThan(1);
    expect(half.physical * x.physicalFit).toBeGreaterThan(start.people.physical);
    expect(() => makeParams('base', {}, { jobChoice: 1 })).toThrow(/elasticity/);
  });

  it('matches choice odds to the value of the work, with no bias toward one group at equal offers', () => {
    for (const theta of [1.5, 2, 4]) {
      const o = 0.12, h = 0.86;
      const fit = jobFit(c, { office: o, physical: h, seeking: 1 - o - h, outside: 0 }, theta);
      const current = occupationChoice(o, h, Math.log(fit.officeFit / fit.physicalFit), theta);
      expect(current.target).toBeCloseTo(c.cognitiveShare, 12);
      const paidMore = occupationChoice(o, h, Math.log(2 * fit.officeFit / fit.physicalFit), theta);
      expect(paidMore.target / (1 - paidMore.target)).toBeCloseTo(c.cognitiveShare / (1 - c.cognitiveShare) * 2 ** theta, 9);
      expect(occupationChoice(o, h, 0, theta).target).toBeCloseTo(o / (o + h), 12);
      expect(occupationChoice(o, h, jobOffers(0, 100, 1, 1, 0, 1).relative, theta).target).toBe(0);
    }
  });

  it('excludes common transfers from relative job offers while allowing changes in hours', () => {
    const without = advanceLabor(c, start, { ...shock, ubiPool: 0 }, first, first, p);
    const noExits = { ...p, hours: { ...p.hours, participation: 0 } };
    const withCash = advanceLabor(c, start, { ...shock, ubiPool: first.income.human }, first, first, noExits);
    expect(withCash.flows).toEqual(without.flows);
    expect(withCash.officeSchedule).toBeLessThan(without.officeSchedule);
  });

  it('isolates a change in the skill mix from the falling task price that can trigger displacement', () => {
    const more = { ...first, officeAutomated: 0.6, payThinking: first.payThinking * 0.8, jobs: { ...first.jobs, officeFit: 0.8 } };
    expect(advanceLabor(c, start, more, first, first, p).exposed).toBeCloseTo(0, 12);
    const changed = structuredClone(history);
    changed.countries[c.iso3]![1]!.jobs.officeFit *= 1.1;
    expect(checkInvariants(changed).some((i) => i.code === 'job-transitions')).toBe(true);
  });
});

it('revises job offers toward a persistent change and removes differences in task efficiency', () => {
  let expected = 0;
  for (let i = 1; i <= 5; i++) {
    const step = jobOffers(2.4, 1, 1.2, 1, expected, 3);
    expected = step.expected;
    expect(expected).toBeCloseTo(Math.log(2) * (1 - (2 / 3) ** i), 12);
    expect(step.relative).toBeCloseTo(expected + Math.log(1.2), 12);
  }
  expect(jobOffers(1, 1, 1, 1, expected, 3).expected).toBeLessThan(expected);
  expect(jobOffers(1, 1, 1, 1, expected, 1).expected).toBe(0);
  expect(() => makeParams('base', {}, { offerYears: 0.9 })).toThrow(/averaging/);
});

describe('labor force participation', () => {
  it('lets a cash payment change both schedules and participation without a work-week floor', () => {
    expect(participation(5e4, 0, 0.1)).toBe(1);
    expect(participation(0, 5000, 0)).toBe(1);
    expect(participation(0, 5000, 0.1)).toBe(0);
    const half = participation(1, 1, p.hours.participation);
    const part = participation(1, 1, p.hours.elasticity);
    expect(half * part).toBeCloseTo(2 ** -0.18, 12);
    expect(nextHours(1, 1, 1, p)).toBeCloseTo(1 + p.hours.adjustment * (part - 1), 12);
    expect(participation(1, 1e12, 0.25)).toBeLessThan(0.25);
    expect(() => makeParams('base', {}, { hours: { ...p.hours, participation: -0.1 } })).toThrow(/supply/);
  });

  it('allows workers or job seekers to leave before matching and return to employment or search', () => {
    const supply = { office: 0.5, physical: 0.5, review: 0.4 };
    const step = placeWorkers(start.people, work, 0, 0, 0, p, supply);
    expect(step.people.outside).toBeCloseTo(0.2, 12);
    for (const k of ['office', 'physical', 'seeking'] as const) {
      expect(step.flows[k].outside).toBeCloseTo(0.2 * start.people[k], 12);
    }
    const back = placeWorkers(step.people, work, 0, 0, 0, p, { ...supply, office: 1, physical: 1 });
    expect(back.people.outside).toBeCloseTo(0.12, 12);
    expect(back.flows.outside.seeking).toBeCloseTo(0.04, 12);
    expect(back.flows.outside.physical + back.flows.outside.office).toBeCloseTo(0.04, 12);
    const active = jobAccount(c, { ...start, ...back }, 1e6, p.jobChoice);
    expect(active.inactive).toBeCloseTo(120000, 6);
    expect(active.unemployment).toBeCloseTo(back.people.seeking / 0.88, 12);
  });

  it('converges to willing participation, including when everyone can come back', () => {
    const supply = { office: 0.65, physical: 0.65, review: 0.4 };
    let people = start.people;
    for (let t = 0; t < 100; t++) people = placeWorkers(people, work, 0, 0.02, 0, p, supply).people;
    expect(people.outside).toBeCloseTo(0.35, 10);
    for (let t = 0; t < 100; t++) people = placeWorkers(people, work, 0, 0, 0, p, { ...supply, office: 1, physical: 1 }).people;
    expect(people.outside).toBeCloseTo(0, 10);
    expect(people.seeking).toBeCloseTo(work.unemployment, 10);
  });

  it('does not count participation with no transfers and audits paused work separately from unemployment', () => {
    const short = makeParams('base', {}, { endYear: 2045, ubiTriggerDisplacement: 0 });
    const on = simulate(toyWorld(), short);
    const off = simulate(toyWorld(), { ...short, ubiShareOfSurplus: 0 });
    expect(errors(on)).toEqual([]);
    expect(Object.values(off.countries).flat().every((r) => r.jobs.inactive === 0)).toBe(true);
    const change = Object.values(on.countries).flat().find((r) => r.jobs.inactive > 0)!;
    expect(change.energy.travelPausedTwh).toBeGreaterThan(0);
    change.jobs.inactive = 0;
    expect(checkInvariants(on).some((i) => i.code === 'job-transitions')).toBe(true);
  });
});
