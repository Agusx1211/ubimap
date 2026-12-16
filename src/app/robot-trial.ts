import type { RobotStages } from '../model/workshops';
import type { CountryYear, SimulationResult } from '../model/types';
import { countryRows, taskShares } from '../model/outcomes';
import type { Scenario, Summary } from './scenario';

/** Hold every other assumption fixed, including credit history, policy
 * and pace. The setting is a change to the capability frontier only. */
export function otherRobots(s: Scenario): Scenario {
  return { ...s, toggles: { ...s.toggles, earlyRobots: !s.toggles.earlyRobots } };
}

export type Trial =
  | { phase: 'idle' }
  | { phase: 'loading'; key: string }
  | { phase: 'ready'; key: string; summary: Summary }
  | { phase: 'failed'; key: string; message: string };

type Event =
  | { type: 'request'; key: string }
  | { type: 'summary'; key: string; summary: Summary }
  | { type: 'failed'; key: string; message: string };

export function trialStep(state: Trial, event: Event): Trial {
  if (event.type === 'request') return { phase: 'loading', key: event.key };
  if (state.phase !== 'loading' || state.key !== event.key) return state;
  return event.type === 'failed' ? { phase: 'failed', key: state.key, message: event.message } :
    { phase: 'ready', key: state.key, summary: event.summary };
}

interface Delivery extends RobotStages {
  ordered: number;
  ready: number;
  connection: number;
  lead: number;
  wait: number;
  exposed: number | null;
  budget: number;
  price: number;
  grid: number | null;
  spare: number;
  expected: number;
}

function adoption(rows: CountryYear[]) {
  const { physicalReady, physicalDone } = taskShares(rows);
  return { ready: physicalReady, done: physicalDone, fleet: rows.reduce((s, r) => s + r.robots, 0) };
}

/** Real monthly amounts per resident. Keep the gross balance distinct
 * from transfers, debt repayment, the payout rule and program timing. */
function budget(r: CountryYear) {
  const f = 1 / (12 * r.pop * r.priceIndex);
  const x = r.revenue;
  return {
    machines: f * x.machines, ordinary: f * (x.ordinary + x.business),
    rents: f * (x.resourceRent + x.sovereignFund + x.foreignIncome),
    spending: f * r.publicSpending, transfer: f * r.transfers,
  };
}

export function robotHistory(r: SimulationResult) {
  const work: Record<string, ReturnType<typeof adoption>[]> = {};
  const funds: Record<string, ReturnType<typeof budget>[]> = {};
  const deliveries: Record<string, Delivery[]> = {};
  for (const { iso3 } of r.inputs) {
    const rows = r.countries[iso3]!;
    work[iso3] = rows.map((r) => ({ ready: r.physicalAdoption, done: r.physicalAutomated, fleet: r.robots }));
    funds[iso3] = rows.map(budget);
    deliveries[iso3] = rows.map(({ projects, energy, robotOrders: x, financing }) => ({
      desired: x.desired, affordable: x.affordable, powered: x.powered, bid: x.bid, contracted: x.contracted,
      budget: financing.budget, price: x.machine,
      grid: x.affordable > 0 ? x.demandTwh * x.generation * 1e9 / x.affordable : null,
      spare: x.spareTwh, expected: energy.gridOrders.expected,
      ordered: projects.paid.robots,
      ready: projects.completed.robots, lead: projects.robotLead, connection: energy.newSupplyYears,
      wait: projects.connections.robots.wait, exposed: projects.connections.robots.need > 0 ?
        projects.connections.robots.exposed / projects.connections.robots.need : null }));
  }
  work.world = r.years.map((_, t) => adoption(countryRows(r, null, t)));
  const industry = r.world.map(({ build }) => ({
    frontier: build.frontier, limit: build.robots.constraint,
    orders: build.robots.ordered, delivered: build.robots.delivered, desired: build.robots.desired,
    affordable: build.robots.affordable, powered: build.robots.powered, bid: build.robots.bid, contracted: build.robots.contracted,
  }));
  return { work, funds, deliveries, industry, wear: r.params.depreciation.robots };
}

export function balance(x: ReturnType<typeof budget>) {
  return x.machines + x.ordinary + x.rents - x.spending;
}
