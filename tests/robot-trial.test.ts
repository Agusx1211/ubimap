import { describe, expect, it } from 'vitest';
import { makeParams, simulate } from '../src/model';
import { toyWorld } from './fixture';
import { readScenario, scenarioKey, standard, summarize } from '../src/app/scenario';
import { balance, otherRobots, trialStep, type Trial } from '../src/app/robot-trial';
import { robotGaps } from '../src/model/workshops';
import { fleetDifference, orderDifference, pairedCsv, pairedRuns, robotSeries } from '../src/app/robot-report';
import { holdings } from '../src/model/investment';

const base = standard('base');
const early = otherRobots(base);
const model = (earlyRobots: boolean) => simulate(toyWorld(), makeParams('base', { earlyRobots }, { endYear: 2036 }));
const normal = model(false), fast = model(true);
const a = summarize(normal), b = summarize(fast);
const plan = { investment: 17_500, schedule: { buy: 2031, annual: 2400, feeBps: 25 } };

describe('paired robot trials', () => {
  it('changes only the frontier even for a custom fiscal and credit scenario', () => {
    const s = readScenario(new URLSearchParams('p=slow&tax=25&solar=50&rates=2000&t=blocPooling,fusion'));
    const k = scenarioKey(s);
    const alt = otherRobots(s);
    expect(alt).toEqual({ ...s, toggles: { ...s.toggles, earlyRobots: true } });
    expect(otherRobots(alt)).toEqual(s);
    expect(scenarioKey(s)).toBe(k);
    expect(pairedRuns(b, a, true)[0]).toBe(a);
    expect(pairedRuns(a, b, false)[1]).toBe(b);
  });

  it('discards late successes and failures, and permits an explicit retry', () => {
    const idle: Trial = { phase: 'idle' };
    const one = trialStep(idle, { type: 'request', key: 'first' });
    const two = trialStep(one, { type: 'request', key: 'second' });
    expect(trialStep(two, { type: 'summary', key: 'first', summary: a })).toBe(two);
    const failure = trialStep(two, { type: 'failed', key: 'second', message: 'missing' });
    expect(failure.phase).toBe('failed');
    expect(trialStep(failure, { type: 'summary', key: 'second', summary: b })).toBe(failure);
    const pending = trialStep(failure, { type: 'request', key: 'second' });
    const done = trialStep(pending, { type: 'summary', key: 'second', summary: b });
    expect(done.phase).toBe('ready');
    expect(trialStep(done, { type: 'failed', key: 'second', message: 'stale' })).toBe(done);
  });

  it('distinguishes a technical frontier from powered deployment and the investor’s position', () => {
    const rows = robotSeries(b, fast.inputs, 'AAA', plan);
    const quote = holdings({ etf: fast.world.map(w => w.stock.price), dividend: fast.world.map(w => w.stock.dividend) }, plan);
    expect(rows[4]!.world_reinvested).toBeNull();
    expect(rows[5]!.physical_capability).toBe(0.99);
    expect(rows[5]!.tasks_done).toBeLessThan(0.99);
    expect(rows[5]!.world_reinvested).toBeCloseTo(plan.investment, 7);
    for (const [t, r] of fast.countries.AAA!.entries()) {
      const row = rows[t]!;
      expect(row.tasks_done).toBe(r.physicalAutomated);
      expect(row.tasks_ready).toBe(r.physicalAdoption);
      expect(row.ubi_month).toBe(r.ubiPerPerson / 12);
      expect(row.median_pay_year).toBe(r.payBands.all.median);
      expect(row.world_reinvested).toBe(quote[t]!.phase === 'waiting' ? null : quote[t]!.reinvested);
      const net = Object.values(r.revenue).reduce((s, x) => s + x, 0) - r.publicSpending;
      expect(balance(b.robots.funds.AAA![t]!)).toBeCloseTo(net / (12 * r.pop * r.priceIndex), 7);
    }
    const global = robotSeries(b, fast.inputs, null, plan);
    expect(global[0]!.robot_hours_powered).toBeNull();
    expect(global[5]!.machine_revenue).toBeNull();
    expect(global[10]!.local_reinvested).toBeNull();
  });

  it('reconciles all six buying stages, earlier deliveries and retirement losses', () => {
    for (const iso of [null, 'AAA', 'BBB', 'CCC']) {
      const current = robotSeries(a, normal.inputs, iso, plan);
      const alternate = robotSeries(b, fast.inputs, iso, plan);
      for (const [t, x] of current.entries()) {
        const path = fleetDifference(current, alternate, t, a.robots.wear);
        const total = path.arrivals.reduce((s, y) => s + y.remaining, 0);
        expect(total).toBeCloseTo(path.current, 4);
        expect(path.arrivals.every(y => y.year <= x.year)).toBe(true);
        if (path.main) expect(path.main.remaining * path.current).toBeGreaterThan(0);
        const stages = [x.robots_requested, x.robots_with_finance, x.robots_with_power,
          x.robots_bid, x.robots_offered, x.robots_paid];
        expect(stages.every((count, i) => count >= 0 && (i === 0 || count <= stages[i - 1]! + 1e-6))).toBe(true);
        const local = iso ? normal.countries[iso]![t]! : null;
        const book = local?.robotOrders ?? normal.world[t]!.build.robots;
        expect(book.powered).toBe(x.robots_with_power);
        const gaps = robotGaps(book, x.robots_paid);
        expect(Object.values(gaps).reduce((s, x) => s + x, x.robots_paid)).toBeCloseTo(x.robots_requested, 5);
        if (local && x.robots_with_finance > 0) {
          expect((x.local_power_per_robot! + x.local_robot_quote!) * x.robots_with_finance)
            .toBeLessThanOrEqual(x.local_capital_budget! * (1 + 1e-8));
        }
      }
    }
  });

  it('identifies an ordering reversal only after a lead really changes', () => {
    const row = robotSeries(a, normal.inputs, 'AAA', plan)[0]!;
    const slow = { ...row, robots_requested: 10, robots_with_finance: 8, robots_with_power: 7,
      robots_bid: 6, robots_offered: 4, robots_paid: 4 };
    const quick = { ...slow, robots_requested: 20, robots_with_power: 5, robots_bid: 4, robots_offered: 3, robots_paid: 3 };
    expect(orderDifference(slow, quick)).toEqual({ change: -1, reversal: 'robots_with_power' });
    expect(orderDifference(quick, slow)).toEqual({ change: 1, reversal: 'robots_with_power' });
    expect(orderDifference(quick, quick)).toEqual({ change: 0, reversal: undefined });
  });

  it('keeps the same 2026–2036 annual export after changing which path is mapped', () => {
    const csv = pairedCsv(base, a, b, normal.inputs, 'AAA', plan);
    expect(pairedCsv(early, b, a, fast.inputs, 'AAA', plan)).toBe(csv);
    const rows = csv.trim().split('\r\n').map(x => x.split(','));
    expect(rows.length).toBe(1 + 2 * normal.years.length);
    expect(rows.every(x => x.length === rows[0]!.length)).toBe(true);
    expect(rows[12]![rows[0]!.indexOf('physical_capability')]).toBe('0.99');
    expect(rows[21]![rows[0]!.indexOf('world_principal')]).toBe(String(17_500 + 5 * 2400));
  });
});
