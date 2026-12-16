import { describe, expect, it } from 'vitest';
import { ISO3_LIST } from '../src/data/countries';
import { INDICATORS } from '../src/data/registry';
import { validateData, type IndicatorFile, type PatchFile } from '../src/data/validate';

const source = { name: 'test', url: 'https://example.org/x', retrieved: '2026-12-15' };

/** A complete, plausible dataset: every country identical. */
function goodFiles(): IndicatorFile[] {
  const sample: Record<string, number> = {
    population: 7.2e7, birth_rate: 12, death_rate: 8, net_migration: 0, urban_pop_pct: 70, internet_users_pct: 80,
    gdp_usd: 1e12, gdp_ppp: 1.8e12, gdp_growth_trend_pct: 2, agri_va_pct: 5, manuf_va_pct: 15, services_va_pct: 60,
    gross_savings_pct: 22, gov_revenue_pct: 30, gov_effectiveness: 0.5, control_of_corruption: 0.3,
    oil_rents_pct: 1, gas_rents_pct: 0.5, coal_rents_pct: 0.1, mineral_rents_pct: 0.5, tourism_receipts_usd: 1.5e10,
    unesco_sites: 10, land_area_km2: 5e5, arable_land_pct: 15, forest_area_pct: 30, electricity_generation_twh: 280,
    low_carbon_electricity_twh: 100, pv_potential: 4, eez_area_km2: 3e5, niip_usd: 0, swf_assets_usd: 0,
    labor_force: 3.4e7, investment_pct: 24, primary_energy_twh: 1600, co2_mt: 330,
  };
  return INDICATORS.map((def) => ({
    id: def.id,
    unit: def.unit,
    source,
    values: def.coverage === 'sparse' && sample[def.id] === undefined
      ? {}
      : Object.fromEntries(ISO3_LIST.map((iso3) => [iso3, { v: sample[def.id] ?? 0, y: 2025 }])),
  }));
}
const codes = (files: IndicatorFile[], patches: PatchFile[] = []) => validateData(files, patches).issues.filter((i) => i.level === 'error').map((i) => `${i.code}:${i.indicator ?? ''}:${i.iso3 ?? ''}`);
const edit = (files: IndicatorFile[], id: string, f: (file: IndicatorFile) => void) => {
  f(files.find((x) => x.id === id) as IndicatorFile);
  return files;
};

describe('data validation', () => {
  it('accepts a complete consistent dataset', () => {
    const { issues, dataset } = validateData(goodFiles(), []);
    expect(issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(Object.keys(dataset.countries)).toHaveLength(ISO3_LIST.length);
    expect(dataset.provenance.ARG?.swf_assets_usd?.fallback ?? false).toBe(false);
    expect(dataset.provenance.ARG?.reserves_copper_pct?.fallback).toBe(true);
  });

  it('rejects values in the wrong unit', () => {
    // population given in millions
    expect(codes(edit(goodFiles(), 'population', (f) => (f.values.ARG = { v: 46, y: 2025 })))).toContain('out-of-range:population:ARG');
    expect(codes(edit(goodFiles(), 'gdp_usd', (f) => (f.unit = 'billion US$')))).toContain('unit-mismatch:gdp_usd:');
  });

  it('rejects files without a source and unknown indicators', () => {
    expect(codes(edit(goodFiles(), 'gdp_usd', (f) => (f.source = { ...source, url: 'n/a' })))).toContain('no-source:gdp_usd:');
    expect(codes([...goodFiles(), { id: 'vibes', unit: 'x', source, values: {} }])).toContain('unknown-indicator:vibes:');
  });

  it('excludes a country with a missing required value and says why', () => {
    const { issues, dataset } = validateData(edit(goodFiles(), 'pv_potential', (f) => delete f.values.SOM), []);
    expect(issues.some((i) => i.code === 'missing' && i.iso3 === 'SOM' && i.indicator === 'pv_potential')).toBe(true);
    expect(dataset.countries.SOM).toBeUndefined();
    expect(dataset.excluded.SOM).toEqual(['pv_potential']);
  });

  it('imputes only where the registry states an assumption, and flags it', () => {
    const { issues, dataset } = validateData(edit(goodFiles(), 'niip_usd', (f) => delete f.values.CUB), []);
    expect(issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(issues.some((i) => i.code === 'imputed' && i.iso3 === 'CUB')).toBe(true);
    expect(dataset.provenance.CUB?.niip_usd?.imputed).toBe(true);
  });

  it('catches numbers that are individually plausible but jointly impossible', () => {
    // GDP per person of $36 — a GDP entered in millions would pass no range check on its own
    const tiny = edit(goodFiles(), 'gdp_ppp', (f) => (f.values.FRA = { v: 1.8e9, y: 2025 }));
    expect(codes(tiny).some((c) => c.startsWith('inconsistent:gdp_ppp:FRA'))).toBe(true);
    const lowCarbon = edit(goodFiles(), 'low_carbon_electricity_twh', (f) => (f.values.FRA = { v: 900, y: 2025 }));
    expect(codes(lowCarbon)).toContain('inconsistent:low_carbon_electricity_twh:FRA');
    const land = edit(goodFiles(), 'forest_area_pct', (f) => (f.values.BRA = { v: 95, y: 2025 }));
    expect(codes(land)).toContain('inconsistent:forest_area_pct:BRA');
  });

  it('rejects world shares that exceed the world', () => {
    const files = edit(goodFiles(), 'reserves_cobalt_pct', (f) => {
      f.values.COD = { v: 70, y: 2025 };
      f.values.AUS = { v: 45, y: 2025 };
    });
    expect(codes(files)).toContain('world-total:reserves_cobalt_pct:');
  });

  it('lets a sourced patch replace a bad bulk value, and rejects unsourced patches', () => {
    const bad = edit(goodFiles(), 'services_va_pct', (f) => (f.values.VEN = { v: 0, y: 2011 }));
    expect(codes(bad)).toContain('out-of-range:services_va_pct:VEN');
    const patch: PatchFile = { author: 't', values: { services_va_pct: { VEN: { v: 55, y: 2022, src: 'https://example.org/ven', est: true } } } };
    const fixed = validateData(bad, [patch]);
    expect(fixed.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(fixed.dataset.countries.VEN?.services_va_pct).toBe(55);
    expect(fixed.dataset.provenance.VEN?.services_va_pct).toMatchObject({ patchedBy: 't', est: true, y: 2022 });
    const unsourced: PatchFile = { author: 't', values: { services_va_pct: { VEN: { v: 55, y: 2022 } } } };
    expect(codes(bad, [unsourced])).toContain('no-source:services_va_pct:VEN');
  });
});
