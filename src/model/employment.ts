import type { CountryInput, CountryYear } from './types';
import type { Params } from './params';
import { participation, nextHours } from './work';
import { initialTenure, nextTenure, training, type Fields, type Tenure, type Training } from './learning';
import { defaultTraining } from '../data/training';

export const roles = ['office', 'physical', 'seeking', 'outside'] as const;
export type Role = typeof roles[number];
export type Workers = Record<Role, number>;
export type Transitions = Record<Role, Workers>;
interface Schedules { officeSchedule: number; physicalSchedule: number }

/** Flows are shares of the workforce implied by demographics before any
 * response to UBI. The outside state counts additional nonparticipants,
 * not children, existing retirees or other people already outside it. */
export interface LaborState extends Schedules {
  people: Workers;
  tenure: Fields<Tenure>;
  /** Expected log change in relative pay per task since the opening year. */
  expected: number;
  flows: Transitions;
  exposed: number;
}
export interface JobAccount extends Schedules {
  /** Effective tasks per person at opening hours, relative to 2026. */
  training: Fields<Training>;
  officeFit: number;
  physicalFit: number;
  /** Labor force at baseline demographic participation rates. */
  potential: number;
  /** Workers currently outside the labor force relative to that baseline. */
  inactive: number;
  employed: number;
  unemployment: number;
  officeHours: number;
  physicalHours: number;
  /** Source → destination shares between last year's and this year's jobs. */
  flows: Transitions;
  /** Workers facing both direct task replacement and falling full-time
   * factor pay. Includes workers who find another job within the year. */
  exposed: number;
}

export function initialLabor(c: CountryInput): LaborState {
  const seeking = c.work.unemployment, office = (1 - seeking) * c.cognitiveShare;
  const physical = (1 - seeking) * (1 - c.cognitiveShare);
  return {
    tenure: { office: initialTenure(c.work), physical: initialTenure(c.work) },
    people: { office, physical, seeking, outside: 0 }, expected: 0,
    officeSchedule: 1, physicalSchedule: 1, exposed: 0,
    flows: {
      office: { office, physical: 0, seeking: 0, outside: 0 },
      physical: { office: 0, physical, seeking: 0, outside: 0 },
      seeking: { office: 0, physical: 0, seeking, outside: 0 },
      outside: { office: 0, physical: 0, seeking: 0, outside: 0 },
    },
  };
}

/** Under comparative advantage the best-suited workers enter a field
 * first. If s is its share of employment, aggregate task supply at a
 * fixed schedule scales as s^(1 - 1/theta). The base survey anchors
 * each field's opening skill mix to one. */
export function jobFit(c: CountryInput, people: Workers, theta: number) {
  const working = people.office + people.physical;
  return {
    officeFit: (c.cognitiveShare * working / people.office) ** (1 / theta),
    physicalFit: ((1 - c.cognitiveShare) * working / people.physical) ** (1 / theta),
  };
}

export function jobAccount(c: CountryInput, state: LaborState, potential: number, theta: number, exposure = 1): JobAccount {
  const { people, flows, exposed, officeSchedule, physicalSchedule } = state;
  const opening = initialTenure(c.work);
  const basis = c.pay.hiring ?? defaultTraining;
  const office = training(state.tenure.office, opening, basis.office, exposure, c.pay.profile?.office);
  const physical = training(state.tenure.physical, opening, basis.physical, exposure, c.pay.profile?.physical);
  const fit = jobFit(c, people, theta);
  return {
    training: { office, physical },
    officeFit: fit.officeFit * office.relative, physicalFit: fit.physicalFit * physical.relative,
    potential, inactive: potential * people.outside,
    employed: potential * (people.office + people.physical), unemployment: people.seeking / (1 - people.outside),
    officeSchedule, physicalSchedule, officeHours: officeSchedule * c.work.office,
    physicalHours: physicalSchedule * c.work.physical, flows, exposed,
  };
}

/** Long-run choice conditional on current relative pay. A payment made
 * to either occupation cannot change the comparison. The adjustment
 * rate below limits how many people actually retrain in one year. */
export function occupationChoice(office: number, physical: number, relative: number, theta: number) {
  // Vacancy pay per task is pay per person divided by average job fit.
  // Substituting jobFit into opening odds × relative task pay^theta
  // gives current odds × relative full-schedule earnings^theta.
  return { target: 1 / (1 + Math.exp(Math.log(physical / office) - theta * relative)), gap: Math.abs(relative) };
}

type Signals = Pick<CountryYear, 'jobs' | 'priceIndex' | 'ubiPool' | 'payroll' | 'payThinking' | 'payPhysical' |
  'officeAutomated' | 'physicalAutomated'>;

/** Tasks can be automated while orders for human work expand. Count only
 * newly replaced tasks that also face a decline in demand at last year's
 * wage. Use the full-schedule marginal product before tax and inflation.
 * This is a scenario for matching frictions, not a measured layoff rate. */
function pressure(oldTasks: number, tasks: number, oldPay: number, pay: number) {
  if (tasks <= oldTasks || oldPay <= pay || oldPay <= 0) return 0;
  return Math.min((tasks - oldTasks) / (1 - oldTasks), (oldPay - pay) / oldPay);
}

/** Let persistent changes in relative task pay outlast transitory
 * shocks. Compare net earnings per effective task at normal hours
 * before applying the current workers' relative productivity. */
export function jobOffers(a: number, b: number, officeFit: number, physicalFit: number, prior: number, years: number) {
  const skill = Math.log(officeFit / physicalFit);
  const observed = a === b ? 0 : Math.log(Math.max(a, Number.MIN_VALUE)) - Math.log(Math.max(b, Number.MIN_VALUE));
  const expected = prior + (observed - skill - prior) / years;
  return { expected, relative: expected + skill };
}

type Matching = Pick<Params, 'retrainRate' | 'jobChoice'>;
interface Willingness {
  office: number;
  physical: number;
  review: number;
}

/** A fraction review of each group revisits participation each year.
 * Workers who pause do so before changing jobs or losing a match. People
 * returning spend half a year searching on average. In a stationary
 * economy with the same willingness a in each role, the share active
 * converges to a regardless of how quickly people revisit the decision. */
function participationFlows(people: Workers, target: number, supply: Willingness, wait: number) {
  const { office, physical, review } = supply;
  const willingOffice = target * office;
  const willingPhysical = (1 - target) * physical;
  const willing = willingOffice + willingPhysical;
  const returns = people.outside * review;
  return {
    leaveOffice: people.office * review * (1 - office),
    leavePhysical: people.physical * review * (1 - physical),
    leaveSearch: people.seeking * review * (1 - willing),
    outside: {
      office: returns * willingOffice * (1 - wait),
      physical: returns * willingPhysical * (1 - wait),
      seeking: returns * willing * wait,
      outside: people.outside * (1 - review * willing),
    },
  };
}

/** From each job or search state, assign one destination. Inputs are
 * fractions of the same workforce. Half-year search spells arise from
 * job changes that occur throughout the year. */
export function placeWorkers(people: Workers, work: Pick<CountryInput['work'], 'unemployment' | 'longTerm'>,
  relative: number, lostOffice: number, lostPhysical: number, p: Matching,
  supply: Willingness = { office: 1, physical: 1, review: 0 }) {
  const { unemployment, longTerm } = work;
  const find = 1 - longTerm, separate = find * unemployment / (1 - unemployment);
  const wait = Math.sqrt(longTerm), matched = 1 - wait;
  const { target, gap } = occupationChoice(people.office, people.physical, relative, p.jobChoice);
  const { leaveOffice, leavePhysical, leaveSearch, outside } = participationFlows(people, target, supply, wait);
  const office = people.office - leaveOffice, physical = people.physical - leavePhysical;
  const seeking = people.seeking - leaveSearch;
  const mobility = p.retrainRate === 0 ? 0 : 1 - (1 - p.retrainRate) ** (1 + gap);
  const o = office * (1 - separate), h = physical * (1 - separate);
  const displacedO = o * lostOffice, displacedH = h * lostPhysical;
  const keptO = o - displacedO, keptH = h - displacedH;
  const move = mobility * (target * (keptO + keptH) - keptO);
  const toOffice = Math.max(0, move), toPhysical = Math.max(0, -move);
  const flows = {
    office: {
      office: keptO - toPhysical + matched * displacedO * target,
      physical: matched * (toPhysical + displacedO * (1 - target)),
      seeking: office * separate + wait * (displacedO + toPhysical), outside: leaveOffice,
    },
    physical: {
      office: matched * (toOffice + displacedH * target),
      physical: keptH - toOffice + matched * displacedH * (1 - target),
      seeking: physical * separate + wait * (displacedH + toOffice), outside: leavePhysical,
    },
    seeking: { office: seeking * find * target, physical: seeking * find * (1 - target), seeking: seeking * longTerm, outside: leaveSearch },
    outside,
  };
  const sum = (k: Role) => flows.office[k] + flows.physical[k] + flows.seeking[k] + flows.outside[k];
  return {
    people: { office: sum('office'), physical: sum('physical'), seeking: sum('seeking'), outside: sum('outside') },
    flows, exposed: displacedO + displacedH,
  };
}

/** Apply annual transitions to the next year's workforce. The long-term
 * share estimates annual survival in search under a constant hazard.
 * Ordinary separations reproduce the observed unemployment rate in a
 * stationary economy. A change of job during the year leaves half a year
 * on average to find a match. */
export function advanceLabor(
  c: CountryInput, state: LaborState, row: Signals, first: Signals, prev: Signals | undefined, p: Params,
): LaborState {
  const { officeSchedule, physicalSchedule } = state;
  // Divide by demographic earners, so leaving a job does not create
  // extra transfers for everyone else in an otherwise unchanged year.
  const cash = row.ubiPool / (row.priceIndex * row.jobs.potential * (1 - c.work.unemployment));
  const net = row.payroll.net;
  // Workers compare offers at the same schedule. A premium that already
  // existed in the first year does not imply a new incentive to retrain.
  const baseline = first.payroll.net;
  const a = net.office / officeSchedule * (baseline.physical / baseline.office);
  const b = net.physical / physicalSchedule;
  const offers = jobOffers(a, b, row.jobs.officeFit, row.jobs.physicalFit, state.expected, p.offerYears);
  const lostOffice = prev ? pressure(prev.officeAutomated, row.officeAutomated,
    prev.payThinking / (prev.jobs.officeSchedule * prev.jobs.officeFit), row.payThinking / (officeSchedule * row.jobs.officeFit)) : 0;
  const lostPhysical = prev ? pressure(prev.physicalAutomated, row.physicalAutomated,
    prev.payPhysical / (prev.jobs.physicalSchedule * prev.jobs.physicalFit), row.payPhysical / (physicalSchedule * row.jobs.physicalFit)) : 0;
  const next = placeWorkers(state.people, c.work, offers.relative, lostOffice, lostPhysical, p, {
    office: participation(net.office / officeSchedule, cash, p.hours.participation),
    physical: participation(net.physical / physicalSchedule, cash, p.hours.participation),
    review: p.hours.adjustment,
  });
  return {
    ...next, tenure: nextTenure(state.tenure, next.flows, next.people),
    expected: offers.expected,
    officeSchedule: nextHours(officeSchedule, net.office, cash, p),
    physicalSchedule: nextHours(physicalSchedule, net.physical, cash, p),
  };
}
