import { describe, expect, it } from 'vitest';
import { country } from './fixture';
import { capitalDelay, deliveryYears, emptyProjects, leadTime } from '../src/model/construction';
import { makeParams } from '../src/model/params';
import { chooseSites, leaseCompetition } from '../src/model/site-choice';
import { generationMenu, siteGrid, type GridState, type Source } from '../src/model/grid';
import { lineLeadTime } from '../src/model/interconnect';
import { leaseOffer, rentMultiple, siteMarket } from '../src/model/siting';

const p = makeParams();
const grid: GridState = { solar: 0, wind: 0, fusion: 0, thermal: 0, coalPlant: 0, storage: 0, hosted: 0,
  remoteSource: 0, transmitted: 0, geothermal: 0, roofs: 0 };
const cost = (yearly: number, left: number): Source => ({ key: 'solar', capital: 1, purchase: 1, yearly, left });
const farm = (room: number, used = 0, base = 1e8, rate = 0.1): Source => {
  const lease = leaseOffer(base, 0.1, used, room, 0);
  return { ...cost(rate + lease.quote / 1e9, room - used), lease };
};

describe('discounting delayed production', () => {
  it('exactly reprices the payment stream of fractional construction cohorts', () => {
    for (const years of [1, 1.25, 1.999, 2, 4.5, 6, 12]) {
      for (const rate of [0, 0.04, 0.12]) {
        const pv = deliveryYears(1, years).reduce((s, [t, share]) => s + share / (1 + rate) ** t, 0);
        expect(pv * capitalDelay(years, rate)).toBeCloseTo(1 / (1 + rate), 12);
      }
    }
    expect(capitalDelay(1, 0.1)).toBe(1);
    expect(capitalDelay(4, 0.1)).toBeCloseTo(1.331, 12);
    expect(() => capitalDelay(0.5, 0.04)).toThrow();
  });

  it('charges only capital for waiting and uses the slower end of a new line', () => {
    const route = { sent: 1.25, cableCost: 1e8, landKm: 100, seaKm: 0, panelsGw: 0.6,
      host: 1, remote: false, domestic: false, efficiency: 0.8 };
    const menu = (time: number, gas: number, host: number) => generationMenu(country('AAA'), grid, {
      panel: 1, wind: 1, cell: 100, fusion: 1, fuel: gas, coal: 0.08, workshop: 1, imports: 1, charge: 0.08,
      time, hostTimes: [time, host], metalPremium: emptyProjects(),
    }, false, p, [route], [10, 0, 100, 0], [], 0);
    const get = (m: Source[], key: Source['key']) => m.find(o => o.key === key)!;
    const slow = menu(1, 0.04, 2), quick = menu(0.1, 0.04, 0.1);
    const remote = get(slow, 'transmitted');
    expect(remote.years).toBe(lineLeadTime(1, 2, p));
    expect(remote.years).toBeGreaterThan(leadTime('solar', 1, p));
    for (const k of ['transmitted', 'thermal', 'coalPlant', 'wind'] as const) {
      const first = get(quick, k), later = get(slow, k);
      expect(first.carry).toBe(0);
      expect(later.carry).toBeGreaterThan(0);
      expect(later.purchase).toBe(first.purchase);
      expect(later.yearly - first.yearly).toBeCloseTo(later.carry!, 12);
    }
    expect(get(menu(1, 0.09, 2), 'thermal').yearly - get(slow, 'thermal').yearly).toBeCloseTo(0.05, 12);
  });
});

describe('choosing sites at marginal rather than average rent', () => {
  it('takes the cheapest plots then switches to rooftops at the break-even rent', () => {
    const ground = farm(100), roof = { ...cost(0.2, 30), roofOnly: true };
    const list = chooseSites([roof, ground], 0, 25, 1);
    expect(list.length).toBe(2);
    expect(list.find(x => x.source === ground)!.amount).toBeCloseTo(10, 9);
    expect(list.find(x => x.source === roof)!.amount).toBeCloseTo(15, 9);
    const orders = [emptyProjects()];
    const market = siteGrid([country('AAA')], [[ground, roof]], [grid], orders,
      [25], [0], { coal: 0, gas: 0 }, () => 0, [1]);
    expect(market.forGrowth[0]).toBeCloseTo(25, 8);
    expect(market.lines[0]!.roofShare).toBeCloseTo(0.6, 9);
    expect(market.prices[0]!.yearly).toBeCloseTo((0.2 * 15 + (0.1 + 0.1 * rentMultiple(0.1, 0, 10, 100)) * 10) / 25, 9);
  });

  it('fills independent rising supply curves to the same marginal price', () => {
    const small = farm(100), large = farm(400);
    for (const menu of [[small, large], [large, small]]) {
      const offers = chooseSites(menu, 0, 130, 1);
      expect(offers.find(x => x.source === small)?.amount).toBeCloseTo(26, 9);
      expect(offers.find(x => x.source === large)?.amount).toBeCloseTo(104, 9);
    }
    const limited = chooseSites([small, large], 0, 130, 0.2);
    expect(limited.reduce((s, x) => s + x.amount, 0)).toBeCloseTo(50, 9);
    const infinite = chooseSites([small, large], 0, 1000, Infinity);
    expect(infinite.reduce((s, x) => s + x.amount, 0)).toBeCloseTo(500, 9);
  });

  it('adjusts for line losses and excludes only a buyer’s own provisional applications', () => {
    const route = { host: 0, sent: 1.25, efficiency: 0.8, panelsGw: 1, cableCost: 1, landKm: 10, seaKm: 0, remote: false, domestic: false };
    const local = { ...emptyProjects(), solar: 20 };
    const terms = siteMarket([country('AAA'), country('BBB')], [grid, grid], [[], []], p, [1, 1],
      { solar: [local, emptyProjects()], links: [[], [{ route, delivered: 8 }]], lines: [{ ...route, roofShare: 0.25 }, route], turbines: [[], []] });
    expect(leaseCompetition(terms[0]!.farm, 0)).toBe(10);
    expect(leaseCompetition(terms[0]!.farm, 1)).toBe(15);
    expect(leaseCompetition(terms[0]!.farm, 2)).toBe(25);
    const cable = { ...farm(100), key: 'transmitted' as const, route };
    expect(chooseSites([cable], 0, 100, 0.225)[0]!.amount).toBeCloseTo(8, 8);
  });
});
