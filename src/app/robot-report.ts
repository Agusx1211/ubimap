import type { CountryInput } from '../model/types';
import { lumpSum, type Investment } from '../model/investment';
import { positions } from './funds';
import { balance, otherRobots } from './robot-trial';
import { scenarioKey, type Scenario, type Summary } from './scenario';
import { amounts } from './trend';

/** Both columns use the same local selection and the same all-world
 * investment. World UBI is a population-weighted median of payments.
 * An aggregate treasury would imply transfers that never took place. */
export function robotSeries(summary: Summary, inputs: CountryInput[], selected: string | null, plan: Investment) {
  const place = selected ?? 'world';
  const robots = summary.robots, work = robots.work[place]!, salaries = summary.markets[place]!;
  const economy = summary.indicators[place]!;
  const ubi = amounts(summary, inputs, selected, 'ppp');
  const fund = positions(summary, null, plan);
  const local = selected ? positions(summary, selected, plan) : undefined;
  return robots.industry.map((w, t) => {
    const x = work[t]!, cash = robots.funds[place]?.[t];
    const account = fund[t]!;
    const delivery = robots.deliveries[place]?.[t];
    return {
      year: account.year,
      physical_capability: w.frontier, tasks_ready: x.ready, tasks_done: x.done, robots_installed: x.fleet,
      robot_hours_powered: x.fleet ? economy.utilization[t]! : null,
      robots_requested: delivery?.desired ?? w.desired, robots_with_finance: delivery?.affordable ?? w.affordable,
      robots_with_power: delivery?.powered ?? w.powered, robots_bid: delivery?.bid ?? w.bid,
      robots_offered: delivery?.contracted ?? w.contracted, robots_paid: delivery?.ordered ?? w.orders,
      robots_ready: delivery?.ready ?? w.delivered, world_fleet: robots.work.world![t]!.fleet,
      local_capital_budget: delivery?.budget ?? null, local_robot_quote: delivery?.price ?? null,
      local_power_per_robot: delivery?.grid ?? null, local_spare_before_orders_twh: delivery?.spare ?? null,
      local_expected_grid_twh: delivery?.expected ?? null,
      local_robots_ordered: delivery?.ordered ?? null, local_robots_due: delivery?.ready ?? null,
      local_robot_years: delivery?.ordered ? delivery.lead : null, local_power_years: delivery?.connection ?? null,
      local_grid_wait_years: delivery?.ordered ? delivery.wait : null, local_uncovered_robot_power: delivery?.exposed ?? null,
      world_robot_orders: w.orders, world_robots_due: w.delivered, world_robot_limit: w.limit,
      ubi_month: ubi[t]!, unemployment_rate: salaries.jobs[t]!, median_pay_year: salaries.median[t]!,
      mean_pay_year: salaries.pay[t]!, office_pay_year: salaries.office[t]!, hands_on_pay_year: salaries.physical[t]!,
      world_price: summary.markets.world!.etf[t]!, world_principal: account.principal,
      world_reinvested: account.phase === 'waiting' ? null : account.reinvested,
      local_reinvested: !local || local[t]!.phase === 'waiting' ? null : local[t]!.reinvested,
      machine_revenue: cash?.machines ?? null, ordinary_and_business: cash?.ordinary ?? null,
      rents_and_external: cash?.rents ?? null, required_spending: cash?.spending ?? null,
      pre_borrowing_balance: cash ? balance(cash) : null, eu_transfer: cash?.transfer ?? null,
    };
  });
}
export type RobotYear = ReturnType<typeof robotSeries>[number];

export function pairedRuns(current: Summary, alternate: Summary, early: boolean): [Summary, Summary] {
  return early ? [alternate, current] : [current, alternate];
}

export function pairedCsv(s: Scenario, current: Summary, alternate: Summary, inputs: CountryInput[],
  selected: string | null, plan: Investment) {
  const [a, b] = pairedRuns(current, alternate, s.toggles.earlyRobots).map(
    summary => robotSeries(summary, inputs, selected, plan));
  const baseline = s.toggles.earlyRobots ? otherRobots(s) : s;
  const keys = [scenarioKey(baseline), scenarioKey(otherRobots(baseline))];
  const { buy, feeBps, annual } = plan.schedule ?? lumpSum;
  const lines = [['scenario', 'area', 'early_robots', 'buy', 'initial_usd', 'annual_usd', 'fee_bps', ...Object.keys(a![0]!)].join(',')];
  for (const [t, r] of a!.entries()) {
    [r, b![t]!].forEach((row, i) => lines.push([keys[i], selected ?? 'world', i, buy, plan.investment, annual, feeBps,
      ...Object.values(row)].join(',')));
  }
  return lines.join('\r\n') + '\r\n';
}

/** Fleet changes come from earlier deliveries. Each annual cohort
 * survives the same wear as other installed equipment. A contraction
 * in orders today affects a later year's machines. */
const stages = ['robots_requested', 'robots_with_finance', 'robots_with_power', 'robots_bid', 'robots_offered', 'robots_paid'] as const;
export type OrderStage = typeof stages[number];

export function orderDifference(a: RobotYear, b: RobotYear) {
  const change = b.robots_paid - a.robots_paid;
  // A tie can last for more than one stage. Report the first actual
  // lead after the last stage that favored the other scenario.
  const side = (k: OrderStage) => (b[k] - a[k]) * change;
  const lastOpposite = stages.reduce((end, k, i) => side(k) < 0 ? i : end, -1);
  const reversal = lastOpposite < 0 ? undefined : stages.find((k, i) => i > lastOpposite && side(k) > 0);
  return { change, reversal };
}

export function fleetDifference(usual: RobotYear[], early: RobotYear[], t: number, wear: number) {
  const current = early[t]!.robots_installed - usual[t]!.robots_installed;
  const worldwide = early[t]!.world_fleet - usual[t]!.world_fleet;
  const arrivals = [];
  for (let i = 0; i < t; i++) {
    const ready = early[i]!.robots_ready - usual[i]!.robots_ready;
    const remaining = ready * (1 - wear) ** (t - i - 1);
    arrivals.push({ year: early[i]!.year + 1, remaining });
  }
  const main = arrivals.filter(x => x.remaining * current > 0)
    .sort((a, b) => Math.abs(b.remaining) - Math.abs(a.remaining))[0];
  return { current, worldwide, main, arrivals };
}
