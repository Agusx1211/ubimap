import { describe, expect, it } from 'vitest';
import { makeParams } from '../src/model/params';
import { bookPower, loads, type Connections, type SupplyDate } from '../src/model/power-dates';
import { commitProjects, emptyProjects, Projects } from '../src/model/construction';
import { robotConnection } from './fixture';

function schedule(c: Connections, previous: SupplyDate[], current: SupplyDate[], years = 1) {
  const orders = { compute: 1, robots: years, food: 1, mines: 1, lithium: 1 };
  const deliveries = Object.fromEntries(loads.map(k => [k, [] as number[]]));
  const b = bookPower(c, previous, current, orders, (k, share, age) => {
    deliveries[k]![age] = share;
  });
  for (const k of loads) {
    const x = b[k];
    expect(x.leased + x.spare + x.earlier + x.ordered + x.exposed).toBeCloseTo(x.need, 10);
    expect(deliveries[k]!.reduce((sum, v) => sum + v, 0)).toBeCloseTo(1, 10);
    expect(deliveries[k]!.reduce((sum, v, t) => sum + v * t, 0)).toBeCloseTo(orders[k] + x.wait, 10);
  }
  return { b, deliveries };
}

describe('matching power and equipment delivery dates', () => {
  it('uses a connection bought from another factory only for the winning load', () => {
    const c = robotConnection(30);
    c.demand.compute = 30;
    c.reserved.compute = 40;
    const { b, deliveries } = schedule(c, [], [{ age: 4, twh: 30 }]);
    expect(b.compute).toMatchObject({ leased: 30, ordered: 0, wait: 0 });
    expect(b.robots).toMatchObject({ leased: 0, ordered: 30, wait: 3 });
    expect(deliveries.compute![1]).toBe(1);
    expect(deliveries.robots![4]).toBe(1);
  });

  it('lets older loads and reservations consume the earliest supply first', () => {
    const c = robotConnection(60);
    c.surplus = 20;
    const { b, deliveries } = schedule(c, [{ age: 3, twh: 50 }], [{ age: 2, twh: 20 }, { age: 4, twh: 20 }]);
    // Of the 50 on the way, 30 are owed to incumbents. 20 arrive
    // earlier than expected from new contracts and cover that debt.
    expect(b.robots).toMatchObject({ earlier: 40, ordered: 20, exposed: 0, spare: 0 });
    expect(deliveries.robots![2]).toBeUndefined();
    expect(deliveries.robots![3]).toBeCloseTo(2 / 3);
    expect(deliveries.robots![4]).toBeCloseTo(1 / 3);
  });

  it('matches the first machines to the first power without a second round of delay', () => {
    const c = robotConnection(80);
    c.surplus = 40;
    const { deliveries, b } = schedule(c, [], [{ age: 2, twh: 40 }], 1.75);
    expect(deliveries.robots![1]).toBeCloseTo(0.25);
    expect(deliveries.robots![2]).toBeCloseTo(0.75);
    expect(b.robots.wait).toBe(0);
  });

  it('inverts the integral load instead of assuming twice as much power doubles the fleet', () => {
    const c = robotConnection(100);
    c.robotPower = x => 100 * Math.sqrt(x);
    c.reserved.robots = 50;
    const { b, deliveries } = schedule(c, [], [{ age: 3, twh: 50 }]);
    expect(deliveries.robots![1]).toBeCloseTo(0.25, 9);
    expect(b.robots.wait).toBeCloseTo(1.5, 9);
  });

  it('records an uncovered balance after financing without inventing power or deleting paid robots', () => {
    const c = robotConnection(70);
    c.surplus = 10;
    const { b } = schedule(c, [], [{ age: 2, twh: 20 }]);
    expect(b.robots).toMatchObject({ need: 70, spare: 10, ordered: 20, exposed: 40 });
  });

  it('uses the actual remaining time and fuel availability for older power contracts', () => {
    const q = new Projects();
    q.schedule('thermal', 100, 4);
    q.schedule('solar', 20, 2.5);
    const c = robotConnection(45);
    c.surplus = 45;
    c.gas = 0.25;
    expect(q.pendingPower(c.gas, 1)).toEqual([{ age: 2, twh: 10 }, { age: 3, twh: 10 }, { age: 4, twh: 25 }]);
    const paid = { ...emptyProjects(), robots: 90 };
    const x = commitProjects(q, paid, 1, [], c, 0, makeParams());
    expect(x.completed.robots).toBe(0);
    expect(x.connections.robots.earlier).toBeCloseTo(45);
    expect(x.robotLead).toBeCloseTo((20 + 30 + 100) / 45);
    for (const due of [20, 20, 50]) expect(q.advance().robots).toBeCloseTo(due, 8);
    expect(q.pending.robots).toBe(0);
  });
});
