import { describe, expect, it } from 'vitest';
import { country, errors, sumOf, toyWorld } from './fixture';
import { makeParams, simulate } from '../src/model';
import { affordableSupply, clearLeases, leaseOffer, priceSites, rentMultiple, SiteLedger, type Application } from '../src/model/siting';
import { emptyProjects } from '../src/model/construction';
import { exportSites, siteGrid, type GridState, type Source } from '../src/model/grid';
import { checkInterconnections } from '../src/model/grid-checks';

const bid = (offer: number, requested: number): Application => ({ offer, requested, approved: 0 });
const empty: GridState = { solar: 0, wind: 0, thermal: 0, coalPlant: 0, fusion: 0, geothermal: 0, transmitted: 0,
  hosted: 0, remoteSource: 0, storage: 0, roofs: 0 };

describe('renewable leases', () => {
  it('unlocks sites beyond the reference share when a buyer raises the offer', () => {
    const site = leaseOffer(600, 0.1, 0, 1000, 0);
    expect(affordableSupply(site, 0)).toBe(0);
    expect(affordableSupply(site, 600)).toBeCloseTo(100, 8);
    expect(affordableSupply(site, 1200)).toBeGreaterThan(180);
    expect(affordableSupply(site, 1e4)).toBeLessThan(1000);
    expect(affordableSupply({ ...site, booked: 120 }, 600)).toBe(0);
    expect(affordableSupply({ ...site, base: 0, booked: 120 }, 0)).toBe(880);
    expect(affordableSupply({ ...site, room: 0 }, 1e6)).toBe(0);
  });

  it('integrates every block once, including a tiny first bid and the last eligible site', () => {
    const rate = (used: number, add: number) => rentMultiple(0.1, used, add, 100);
    expect(rate(10, 0)).toBeCloseTo(1, 12);
    expect(rate(0, 1e-12)).toBeGreaterThan(0);
    expect(rate(0, 10)).toBeLessThan(rate(10, 10));
    expect(rate(0, 10) * 10 + rate(10, 70) * 70 + rate(80, 20) * 20).toBeCloseTo(rate(0, 100) * 100, 8);
    expect(rate(100, 0)).toBe(0);
  });

  it('rations the last group of willing buyers fairly and charges the blended cost', () => {
    const site = leaseOffer(600, 0.1, 10, 1000, 500);
    const [small, large, first, out] = [bid(600, 50), bid(600, 100), bid(1200, 30), bid(400, 50)] as const;
    const rate = clearLeases(site, [small, large, out, first]);
    expect(first.approved).toBe(30);
    expect(small.approved).toBeCloseTo(20);
    expect(large.approved).toBeCloseTo(40);
    expect(out.approved).toBe(0);
    expect(rate).toBeCloseTo(600 * rentMultiple(0.1, 10, 90, 1000));
    expect(rate).toBeLessThan(600);
  });

  it('values delivered power, covering losses and the final rent before buying a line', () => {
    const site = leaseOffer(1e8, 0.1, 0, 100, 0);
    const route = { host: 1, remote: false, domestic: false, landKm: 100, seaKm: 0,
      cableCost: 1e5, panelsGw: 0.5, sent: 1.25, efficiency: 0.8 };
    const source: Source = { key: 'transmitted', left: 80, capital: 1, purchase: 1, yearly: 0.10, route, lease: site };
    const countries = [country('AAA'), country('BBB', { rooftopSolarTwh: 0, solarPotentialTwh: 100 })];
    function run(value: number) {
      return siteGrid(countries, [[source], []], [empty, empty], countries.map(emptyProjects),
        [80, 0], [0, 0], { coal: 0, gas: 0 }, () => 0, [value, 1]);
    }
    const accepted = run(0.225);
    expect(accepted.forGrowth[0]).toBeCloseTo(8);
    expect(accepted.prices[0]!.yearly).toBeLessThan(0.225);
    expect(accepted.prices[0]!.yearly).toBeGreaterThan(0.10);
    expect(accepted.links[0]![0]!.delivered).toBeCloseTo(8);
    const rejected = run(0.05);
    expect(rejected.forGrowth[0]).toBe(0);
    expect(rejected.links[0]).toEqual([]);
  });

  it('keeps roof and farm bids distinct through partial funding and leasing', () => {
    const c = country('AAA', { solarPotentialTwh: 150, rooftopSolarTwh: 40 });
    const farm: Source = { key: 'solar', left: 110, purchase: 1, capital: 1, yearly: 1 };
    const roof: Source = { ...farm, left: 40, roofOnly: true, yearly: 2 };
    const run = (requested: number, sources: Source[]) => {
      const orders = [emptyProjects()];
      const result = siteGrid([c], [sources], [empty], orders, [requested], [0], { gas: 0, coal: 0 }, () => 0);
      const share = result.lines[0]!.roofShare;
      const funded = orders[0]!.solar / 2;
      const { order } = priceSites(c, empty, [], makeParams(), 1, funded, 0, 0, [], share);
      const spare = exportSites(c, { ...empty, solar: funded, roofs: order.roofs });
      return { signed: order.roofs, spare, rent: order.solar };
    };
    expect(run(100, [farm, roof]).signed).toBe(0);
    const mixed = run(120, [farm, roof]);
    expect(mixed.signed).toBeCloseTo(5);
    expect(mixed.spare).toBeCloseTo(55);
    const cheaperRoof = { ...roof, yearly: 0.5 };
    const inverted = run(120, [cheaperRoof, farm]);
    expect(inverted.signed).toBeCloseTo(20);
    expect(inverted.spare).toBeCloseTo(70);
    expect(mixed.rent).toBeGreaterThan(inverted.rent);
    expect(run(40, [cheaperRoof, farm])).toEqual({ signed: 20, spare: 110, rent: 0 });
  });

  it('reserves roofs immediately and starts rent only as the plant comes online', () => {
    const p = makeParams(), ledger = new SiteLedger();
    p.construction.years.solar = 2.5;
    p.construction.years.storage = 1;
    const none = ledger.opening();
    ledger.advance({ ...none, roofs: 40, solar: 900 }, 1, p);
    expect(ledger.opening()).toEqual(none);
    expect(ledger.reservedRoofs(1 - p.energyWear)).toBe(40);
    ledger.advance(none, 1, p);
    expect(ledger.opening()).toEqual({ ...none, roofs: 20, solar: 450 });
    ledger.advance(none, 1, p);
    expect(ledger.opening().solar).toBeCloseTo(450 * (2 - p.energyWear));
    expect(ledger.opening().roofs).toBeCloseTo(20 * (2 - p.energyWear));
  });

  it('indexes the contracted revenue share in both directions without changing physical reservations', () => {
    const p = makeParams(), ledger = new SiteLedger();
    ledger.advance({ roofs: 100, solar: 600, wind: 400, offshore: 100 }, 0.1, p, 200);
    expect(ledger.opening(100)).toEqual({ roofs: 100, solar: 300, wind: 200, offshore: 50 });
    expect(ledger.opening(400)).toEqual({ roofs: 100, solar: 1200, wind: 800, offshore: 200 });
  });

  it('matches domestic and foreign receipts, detects a supplier claiming unearned rent', () => {
    const p = makeParams();
    p.endYear = 2060;
    const r = simulate(toyWorld(), p);
    expect(errors(r)).toEqual([]);
    const series = r.inputs.map((c) => r.countries[c.iso3]!);
    let paid = 0;
    for (let t = 0; t < r.years.length; t++) {
      const payments = sumOf(series.map((s) => s[t]!.energy.sites.paid));
      const receipts = sumOf(series.map((s) => s[t]!.income.sites));
      expect(Math.abs(payments - receipts)).toBeLessThan(1e-8 * Math.max(1, receipts));
      paid += payments;
    }
    expect(paid).toBeGreaterThan(0);
    const row = series.flat().find((x) => x.energy.links.some((v) => v.rent > 1))!;
    row.energy.links.find((v) => v.rent > 1)!.rent *= 2;
    const flags: string[] = [];
    checkInterconnections(r, (code) => flags.push(code));
    expect(flags).toContain('energy-trade');
    expect(flags).toContain('site-rents');
  });
});
