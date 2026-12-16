import { describe, expect, it } from 'vitest';
import { country } from './fixture';
import { checkSolar, solarAtlas } from '../src/data/solar';
import { makeParams } from '../src/model/params';
import { calendarMean, solarEndowment, type SolarSites } from '../src/model/solar';
import { seasonalSupply } from '../src/model/seasonal';
import { powerMarket, storageOverbuild } from '../src/model/energy';
import { emptyProjects } from '../src/model/construction';
import { Interconnectors, meter, transmission } from '../src/model/interconnect';
import { siteGrid, type GridState, type Source } from '../src/model/grid';

const p = makeParams();
const summer = [1, 1, 1, 1, 3, 5, 6, 6, 3, 1, 1, 1];
const uniform = Array(12).fill(1);
function sites(seasonal: number[], remoteTwh = 0): SolarSites {
  return { seasonal, nearKm2: 100, remoteKm2: remoteTwh * 10, lineKm: 200, remoteTwh, roofsKm2: 10, localProfile: false };
}
const demand = (essentialHomes = 0) => {
  const absent = { twh: 0, revenue: 0 };
  return powerMarket({
    homes: 50, essentialHomes, essentialIndustry: 0, productionAt: () => 50, industryRevenue: 50,
    outputAt: (_, k) => k / 50, robots: 0, robotBuilding: 0, infrastructure: 0,
    primary: absent, lithium: absent, expansion: absent, recycling: absent, food: absent, compute: absent,
  });
};
const grid: GridState = {
  solar: 0, wind: 0, thermal: 0, coalPlant: 0, fusion: 0, geothermal: 0,
  transmitted: 0, hosted: 0, remoteSource: 0, storage: 0,
};
const day = 1 - p.storage.hours / 24;

describe('solar siting and seasonality', () => {
  it('covers the whole dataset and prices the dark season from observed output', () => {
    checkSolar();
    const nor = solarEndowment('NOR', 364270, 61, 2.76, p);
    const limited = makeParams();
    limited.solar.access = 0.1;
    const aus = solarEndowment('AUS', 7688287, 25, 4.71, limited);
    expect(nor.solarOverbuild).toBeGreaterThan(aus.solarOverbuild * 3);
    expect(solarAtlas('FIN').localProfile).toBe(true);
    expect(solarAtlas('NOR').localProfile).toBe(false);
    expect(Math.min(...aus.solarSites.seasonal)).toBe(1);
    expect(calendarMean(aus.solarSites.seasonal) * storageOverbuild(p)).toBeCloseTo(aus.solarOverbuild);
    expect(aus.solarSites.remoteKm2).toBeGreaterThan(aus.solarSites.nearKm2);
    expect(aus.solarSites.lineKm).toBeGreaterThan(25);
    const full = makeParams();
    full.solar.access = 1;
    const free = solarEndowment('AUS', 7688287, 25, 4.71, full);
    expect(free.solarSites.remoteTwh).toBeCloseTo(aus.solarSites.remoteTwh / limited.solar.access);
    expect(free.rooftopSolarTwh).toBeCloseTo(aus.rooftopSolarTwh);
    expect(free.solarOverbuild).toBe(aus.solarOverbuild);
  });

  it('runs daytime shifts with zero batteries but leaves all night consumption unserved', () => {
    const x = seasonalSupply(demand(20), [country('AAA', { solarSites: sites(uniform) })], 0, [], 100, 0, 0, 0, p);
    const r = x.dispatch(0);
    expect(r.total).toBeCloseTo(100 * day);
    expect(r.season.night).toBe(0);
    expect(r.season.direct).toBeCloseTo(100 * day);
    expect(r.season.priorityNight).toBeCloseTo(20 * (1 - day));
    expect(r.shortfall).toBeCloseTo(20 * (1 - day));
    expect(r.season.priorityDay).toBe(0);
    expect(r.regime).toBe('essential_shortfall');
    expect(calendarMean(r.season.monthly)).toBeCloseTo(day);
    expect(() => x.dispatch(2)).toThrow('Fuel');
  });

  it('backs a full shift in winter and assigns the extra sunlight to summer days only', () => {
    const x = seasonalSupply(demand(), [country('AAA', { solarSites: sites(summer) })], 0, [], 50, 50, 1, 0, p);
    const r = x.dispatch(0);
    expect(r.season.night).toBeCloseTo(0.5);
    expect(r.season.monthly[0]).toBeCloseTo(0.5);
    expect(r.season.monthly[6]).toBeCloseTo(0.5 + 0.5 * day);
    expect(r.season.potential).toBeCloseTo(50 * (calendarMean(summer) - 1) * storageOverbuild(p));
    expect(r.total).toBeCloseTo(r.season.direct + 50);
    expect(r.season.potential).toBeGreaterThan(r.season.direct);
  });

  it('reserves fuel for darker hours and checks the combustion fleet in each period', () => {
    const c = country('AAA', { solarSites: sites(summer) });
    const good = seasonalSupply(demand(), [c], 0, [], 30, 30, 1, 80, p);
    const small = seasonalSupply(demand(), [c], 0, [], 30, 30, 1, 20, p);
    expect(good.fuel + good.additional).toBeCloseTo(70);
    expect(good.dispatch(good.fuel).total).toBeCloseTo(100);
    expect(small.fuel).toBeLessThan(20);
    const some = small.dispatch(small.fuel / 3);
    expect(some.total).toBeCloseTo(30 + small.additional + small.fuel / 3);
    expect(some.season.night).toBeLessThanOrEqual(0.5);
    expect(Math.min(...some.season.monthly)).toBeCloseTo(some.season.night);
    expect(small.dispatch(small.fuel).total).toBeLessThan(100);
  });

  it('shares the same remote site without consuming the host’s separate nearby land', () => {
    const buyer = country('AAA'), host = country('BBB', {
      solarSites: sites(summer, 30), solarPotentialTwh: 42, rooftopSolarTwh: 2,
    });
    const both = [buyer, host];
    const routes = transmission(both, p);
    const [near, far] = routes[0]!, own = routes[1]!.find((x) => x.domestic)!;
    expect(near!.remote).toBe(false);
    expect(far!.remote).toBe(true);
    expect(own.host).toBe(1);
    expect(own.landKm).toBe(200);
    expect(far!.efficiency).toBeLessThan(near!.efficiency);
    expect(far!.cableCost).toBeGreaterThan(near!.cableCost);
    const bid = (route: typeof own): Source => ({
      route, key: 'transmitted', left: 100, capital: 1, purchase: 1, yearly: 1,
    });
    const orders = both.map(() => emptyProjects());
    const market = siteGrid(both, [[bid(near!), bid(far!)], [bid(own)]], [grid, grid], orders,
      [100, 100], [0, 0], { coal: 0, gas: 0 }, () => 0);
    const paid = market.links.flat();
    const sent = (remote: boolean) => paid.reduce((s, f) =>
      s + (f.route.remote === remote ? f.delivered * f.route.sent : 0), 0);
    expect(sent(false)).toBeCloseTo(10);
    expect(sent(true)).toBeCloseTo(30);
    expect(paid.length).toBe(3);
    for (const f of paid.filter((x) => x.route.remote)) expect(f.delivered * f.route.sent).toBeCloseTo(15);
  });

  it('separates local power from imports, constrains daytime flow, and pays only foreign hosts', () => {
    const cs = ['AAA', 'BBB'].map((iso) => country(iso, { solarSites: sites(summer, 40) }));
    const net = new Interconnectors(cs);
    const routes = transmission(cs, p);
    const orders = routes.map((q) => q.filter((x) => x.host === 1).map((route) => ({ route, delivered: 4, years: 1 })));
    const added = net.advance(orders, 1);
    expect(added.domestic).toEqual([0, 4]);
    expect(added.imported).toEqual([8, 0]);
    const open = net.opening();
    const months = cs.map((_, i) => seasonalSupply(demand(), cs, i, open.circuits[i]!, 0, open.transmitted[i]!, 1, 0, p));
    const s = net.settle([1, 1], p, months.map((x) => x.sales));
    expect(s.links[0]).toHaveLength(2);
    expect(s.links[1]![0]!.royalty).toBe(0);
    expect(s.royalties[1]).toBeGreaterThan(8e6 * p.energyImport.royaltyPerMwh);
    expect(s.royalties[0]! + s.royalties[1]!).toBeCloseTo(0);
    expect(months[0]!.dispatch(0).season.congestion).toBeGreaterThan(0);
    for (const [i, line] of s.links[0]!.entries()) {
      expect(line.used).toBeGreaterThan(4);
      expect(line.used).toBeLessThan(4 / p.energyImport.utilization);
      expect(line.daylight).toBeCloseTo(months[0]!.sales.get(meter(orders[0]![i]!.route))!);
    }
  });
});
