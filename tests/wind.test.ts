import { describe, expect, it } from 'vitest';
import { country } from './fixture';
import { ISO3_LIST } from '../src/data/countries';
import { checkWind, windAtlas, windKinds } from '../src/data/wind';
import { makeParams } from '../src/model/params';
import { emptyProjects } from '../src/model/construction';
import { siteGrid, type GridState, type Source } from '../src/model/grid';
import { calendarMean } from '../src/model/solar';
import {
  fundedWind, windBill, windEndowment, WindFleet, windPattern, windSurplus,
  type WindResources, type WindSite, type WindStart,
} from '../src/model/wind';

const p = makeParams();
const night = p.storage.hours / 24, day = 1 - night;
const hours = (a: number, b: number) => Array.from({ length: 24 }, (_, i) => i >= 7 && i < 17 ? a : b);
const steady = (a: number, b: number) => Array.from({ length: 12 }, () => hours(a, b));
const land: WindSite = { id: 0, depth: 0, key: 'wind', room: 20, gw: 0.3, premium: 1, cable: 0.02 };
const sea: WindSite = { id: 1, depth: 1, key: 'offshore', room: 12, gw: 0.5, premium: 3, cable: 0.07 };
const sites = [land, sea];

describe('wind supply and local timing', () => {
  it('uses the entire screened resource at full access without exceeding the turbine ratings', () => {
    checkWind();
    const full = makeParams();
    full.wind.access = 1;
    let count = 0, seaCount = 0, potential = 0;
    for (const iso of ISO3_LIST) {
      const survey = windAtlas(iso);
      const { windSites, windPotentialTwh } = windEndowment(iso, full);
      count += windSites.sites.length;
      seaCount += Number(survey.sea !== undefined);
      potential += windSites.technical;
      expect(windPotentialTwh).toBeLessThan(windSites.technical);
      for (const k of windKinds) {
        const profile = windSites.patterns[k];
        if (!profile) continue;
        const delivered = day * calendarMean(profile.day) + night * calendarMean(profile.night);
        expect(delivered).toBeCloseTo(profile.overbuild, 8);
        const peak = Math.max(...profile.day, ...profile.night) / delivered;
        for (const s of windSites.sites.filter((x) => x.key === k)) {
          const [, , , gw, twh] = survey.sites[s.id]!;
          expect(s.room * s.gw).toBeCloseTo(gw!, 8);
          expect(peak * twh! / (8.76 * gw!)).toBeLessThanOrEqual(1 + 1e-10);
          expect(s.room * delivered).toBeLessThan(twh!);
          expect(s.cable).toBeGreaterThan(0);
        }
      }
    }
    expect(count).toBe(3108);
    expect(seaCount).toBe(83);
    expect(potential / 1000).toBeCloseTo(734, 0);
  });

  it('changes access without rewriting the weather or creating sites for landlocked markets', () => {
    const off = makeParams();
    off.wind.access = 0;
    const none = windEndowment('USA', off);
    expect(none.windPotentialTwh).toBe(0);
    expect(new WindFleet(none.windSites.sites).offers(p.energyWear)).toEqual([]);
    const base = windEndowment('USA', p);
    expect(base.windSites.patterns).toEqual(none.windSites.patterns);
    expect(base.windPotentialTwh).toBeGreaterThan(0);
    expect(windEndowment('CHE', p).windSites.patterns.offshore).toBeUndefined();
    expect(() => windEndowment('ZZZ', p)).toThrow('Missing wind data');
  });

  it.each([[1.7, 0.4], [0.2, 1.4]])('pays battery losses when shifting between day %s and night %s', (a, b) => {
    const profile = windPattern(steady(a, b), 0.25, p);
    const resources = { sites, patterns: { wind: profile }, technical: 100 };
    const installed = { wind: 10, offshore: 0 };
    const direct = windSurplus(resources, installed, 0, p);
    expect(direct.day[0]! / direct.night[0]!).toBeCloseTo(a / b);
    expect(profile.overbuild).toBeGreaterThan(1);
    const full = windSurplus(resources, installed, 1, p);
    expect(Math.max(...full.day, ...full.night)).toBeCloseTo(0, 9);
    const partly = windSurplus(resources, installed, 0.7, p);
    const uncovered = day * partly.day[0]! + night * partly.night[0]!;
    expect(uncovered + 7).toBeLessThan(10 * profile.overbuild);
    expect(uncovered + 7).toBeGreaterThanOrEqual(10 - 1e-9);
  });

  it('respects delivery lags and frees space only on the retired fraction of each tier', () => {
    const fleet = new WindFleet(sites);
    fleet.advance([[0, 20], [1, 12]], 0.75, p); // 2.25 years onshore and 3.75 offshore
    expect(fleet.opening().capacity).toEqual({ wind: 0, offshore: 0 });
    expect(fleet.offers(p.energyWear)).toEqual([]);
    fleet.advance([], 1, p);
    expect(fleet.opening().capacity.wind).toBe(15);
    expect(fleet.offers(p.energyWear)).toHaveLength(1);
    expect(fleet.offers(p.energyWear)[0]!.free).toBeCloseTo(15 * p.energyWear);
    fleet.advance([], 1, p);
    expect(fleet.opening().gw.wind).toBeCloseTo(land.gw * (15 * (1 - p.energyWear) + 5));
    expect(fleet.opening().capacity.offshore).toBe(3);
    fleet.advance([], 1, p);
    expect(fleet.opening().capacity.offshore).toBeCloseTo(12 - 3 * p.energyWear);
  });

  it('charges only funded turbine projects for the real mix of capacity and feeders', () => {
    const more = [...sites, { ...land, id: 2, gw: 0.6, cable: 0.04 }];
    const resource: WindResources = { sites: more, patterns: {}, technical: 1 };
    const starts: WindStart[] = [[0, 12], [1, 5], [2, 6]];
    const purchases = { ...emptyProjects(), wind: 9, offshore: 0 };
    const funded = fundedWind(resource, starts, purchases);
    expect(funded).toEqual([[0, 6], [2, 3]]);
    const bill = windBill(more, funded);
    expect(bill.size.wind).toBeCloseTo(0.4);
    expect(bill.links.wind).toBeCloseTo(12e6);
    expect(bill.size.offshore + bill.links.offshore).toBe(0);
  });

  it('fills one tier before assigning the remainder to another technology', () => {
    const grid: GridState = {
      solar: 0, wind: 0, thermal: 0, coalPlant: 0, fusion: 0, geothermal: 0,
      transmitted: 0, hosted: 0, remoteSource: 0, storage: 0,
    };
    const bids = sites.map((s): Source => ({
      key: s.key, left: s.room, capital: 1, purchase: 1, yearly: s.premium, windSite: s,
    }));
    const c = country('AAA', { windSites: { sites, patterns: {}, technical: 1 } });
    const orders = emptyProjects();
    const deals = siteGrid([c], [bids], [grid], [orders], [26], [0], { coal: 0, gas: 0 }, () => 0);
    expect(deals.turbines[0]).toEqual([[0, 20], [1, 6]]);
    expect(orders.wind).toBe(20);
    expect(orders.offshore).toBe(6);
    expect(deals.lines[0]!.turbines!.size.offshore).toBe(0.5);
  });
});
