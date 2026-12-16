import type { CountryInput, SimulationResult } from '../src/model';
import { noPower, type Connections } from '../src/model/power-dates';

export function robotConnection(robots: number): Connections {
  return { demand: { ...noPower(), robots }, reserved: noPower(), surplus: 0,
    gas: 1, coal: 1, robotPower: fraction => fraction * robots };
}

export function country(iso3: string, over: Partial<CountryInput> = {}): CountryInput {
  const gdp = over.gdp ?? 1e12;
  const pop = over.pop ?? 2e7;
  return {
    iso3, name: iso3, region: 'Test', blocs: [], lon: 0, lat: 0,
    pop, laborForce: 0.48 * pop, birthRate: 0.012, deathRate: 0.008, netMigration: 0,
    gdp, priceLevel: 0.6, growth: 0.02, savingsRate: 0.22, capitalStock: 3 * gdp,
    base: { general: 0.8 * gdp, food: 0.04 * gdp, fuel: 0.01 * gdp, mineral: 0.005 * gdp, experience: 0.015 * gdp, shelter: 0.13 * gdp },
    work: { unemployment: 0, longTerm: 0, office: 40, physical: 40 },
    pay: { premium: 1, mean: 40_000, employeeOfficeFraction: over.cognitiveShare ?? 0.4 },
    corporateRate: 0.24, corporateYear: 2026, corporateSource: 'Test',
    equityWeight: 0.25, manufacturing: gdp * 0.15,
    cognitiveShare: 0.4, readiness: 0.7, fiscalCapacity: 0.7, revenueShare: 0.3,
    budgetBalanceShare: 0, interestShare: 0, publicDebtShare: 0,
    emissionsMt: 160, energyTwh: 300, cleanEnergyTwh: 60, solarPotentialTwh: 4_000, rooftopSolarTwh: 40, solarCapacityFactor: 0.18, solarOverbuild: 1.5, solarDensity: 45,
    windPotentialTwh: 500, windCapacityFactor: 0.3, landKm2: 5e5,
    computeGw: 0.5, makerShare: 0.25, chipShare: 0.25, aiModelShare: 0.25, mineralPotential: 0.25, experienceLatent: 0,
    netForeignAssets: 0, sovereignFund: 0, landShare: 0.35,
    ...over,
  };
}

/** Four deliberately different economies: frontier, resource exporter with a fund, dense creditor with no room for solar, poor. */
export function toyWorld(): CountryInput[] {
  return [
    country('AAA', { readiness: 0.95, fiscalCapacity: 0.9, gdp: 4e12, pop: 5e7, laborForce: 2.5e7, capitalStock: 12e12, energyTwh: 1200, cleanEnergyTwh: 300, computeGw: 4,
      makerShare: 0.4, chipShare: 0.6, aiModelShare: 0.7, netForeignAssets: -3e11 }),
    country('BBB', { base: { general: 0.6e12, food: 0.06e12, fuel: 0.12e12, mineral: 0.06e12, experience: 0.03e12, shelter: 0.13e12 }, mineralPotential: 0.6, solarPotentialTwh: 25_000, landKm2: 2e6,
      makerShare: 0.1, chipShare: 0, aiModelShare: 0.05, netForeignAssets: 2e11, sovereignFund: 3e11 }),
    country('CCC', { readiness: 0.9, savingsRate: 0.4, solarPotentialTwh: 30, rooftopSolarTwh: 20, windPotentialTwh: 10, landKm2: 3e4, netForeignAssets: 3e11, mineralPotential: 0.05,
      makerShare: 0.5, chipShare: 0.4, aiModelShare: 0.25, blocs: ['EU'] }),
    country('DDD', { readiness: 0.2, fiscalCapacity: 0.35, gdp: 1.5e11, pop: 6e7, laborForce: 2.4e7, capitalStock: 3e11, revenueShare: 0.12, savingsRate: 0.12, energyTwh: 40, cleanEnergyTwh: 5, computeGw: 0,
      makerShare: 0, chipShare: 0, aiModelShare: 0, mineralPotential: 0.1, netForeignAssets: -2e11, blocs: ['EU'], cognitiveShare: 0.15,
      base: { general: 0.9e11, food: 0.35e11, fuel: 0.02e11, mineral: 0.02e11, experience: 0.01e11, shelter: 0.2e11 } }),
  ];
}

export const errors = (r: SimulationResult) => r.issues.filter((i) => i.level === 'error');
export const at = (r: SimulationResult, iso3: string, year: number) => r.countries[iso3]![r.years.indexOf(year)]!;
export const sumOf = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
