import { farmBenchmark, farmProfile } from '../data/food-trade';
import { trendLimits } from './growth';
import { growthEstimate } from '../data/growth';
import { premises } from '../data/buildings';
import { fixedAssets } from '../data/fixed-assets';
import { solarEndowment } from './solar';
/**
 * Turns validated indicator data into engine inputs. All the "how do we read
 * this statistic" judgement lives here, in one place, with hard failures when
 * a country's numbers cannot describe an economy.
 */
import { fuelBenchmark, fuelSales, fuelTotal, perFuel } from '../data/fuels';
import { validWork, workBenchmark } from '../data/work';
import { lithiumDeposit } from '../data/lithium';
import { oreLocations } from '../data/deposits';
import { metalOutput } from '../data/metals';
import { ownershipBenchmark } from '../data/ownership';
import { geothermalSites } from '../data/geothermal';
import { powerProjects } from '../data/power';
import { valuation } from '../data/multiples';
import { businessRate, equityWeight, payBenchmarks } from '../data/benchmarks';
import { countryPath } from '../data/demography';
import { COUNTRY_BY_ISO3 } from '../data/countries';
import type { Dataset } from '../data/validate';
import type { Params } from './params';
import { windEndowment } from './wind';
import { solarLandPerTwh } from './tech';
import type { CountryInput } from './types';

export class InputError extends Error {}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Annual US-dollar inflation used to roll older figures forward to 2026 dollars. */
const INFLATION = 0.025;

export interface GeoPoint {
  lon: number;
  lat: number;
}

/** Reconstruct the screened endowment for the common opening accounts.
 * A ban on new sites in a counterfactual, even at zero access, cannot
 * change the baseline consumption of everyday goods. Keep the scenario
 * and its signed contracts untouched. */
export function referenceSites(c: CountryInput, p: Params): CountryInput {
  const opening = { ...c };
  if (c.solarSites) {
    const { nearKm2, remoteKm2 } = c.solarSites;
    const perKm2 = c.solarDensity / 1000 * (c.solarCapacityFactor * 8.76 / c.solarOverbuild) * p.solar.access;
    const remoteTwh = remoteKm2 * perKm2;
    opening.solarSites = { ...c.solarSites, remoteTwh };
    opening.solarPotentialTwh = c.rooftopSolarTwh + nearKm2 * perKm2 + remoteTwh;
  }
  if (c.windSites) {
    const sites = c.windSites.sites.map(s => s.eligibleTwh === undefined ? s : { ...s, room: s.eligibleTwh * p.wind.access });
    opening.windSites = { ...c.windSites, sites };
    opening.windPotentialTwh = sites.reduce((sum, s) => sum + s.room, 0);
  }
  return opening;
}

export function buildInputs(dataset: Dataset, geo: Record<string, GeoPoint>, params: Params): CountryInput[] {
  const isoList = Object.keys(dataset.countries).sort();
  if (isoList.length === 0) throw new InputError('dataset has no complete countries');
  const t0 = params.startYear;

  const benchmark = payBenchmarks(dataset);
  // Dampen exceptional commodity booms and crisis-year contractions using
  // the sample's interquartile spread. Preserve the sign of a contraction.
  const { low, high } = trendLimits(isoList.map((iso) => dataset.countries[iso]!.gdp_growth_trend_pct! / 100));
  const raw = isoList.map((iso3) => {
    const d = dataset.countries[iso3] as Record<string, number>;
    const prov = dataset.provenance[iso3] as Record<string, { y: number }>;
    const def = COUNTRY_BY_ISO3.get(iso3);
    const point = geo[iso3];
    if (!def) throw new InputError(`${iso3}: not in the country set`);
    if (!point) throw new InputError(`${iso3}: no map centroid`);
    const g = (id: string): number => {
      const v = d[id];
      if (v === undefined || !Number.isFinite(v)) throw new InputError(`${iso3}: indicator ${id} missing`);
      return v;
    };
    const yearOf = (id: string): number => prov[id]?.y ?? t0;

    const birthRate = g('birth_rate') / 1000;
    const deathRate = g('death_rate') / 1000;
    const popRaw = g('population');
    const popGrowth = birthRate - deathRate + g('net_migration') / popRaw;
    const populationPath = countryPath(iso3);
    const pop = populationPath[0]![0];

    const growth = clamp(g('gdp_growth_trend_pct') / 100, low, high);
    const roll = (id: string) => g(id) * Math.pow((1 + growth) * (1 + INFLATION), Math.max(0, t0 - yearOf(id)));
    const gdp = roll('gdp_ppp');
    const gdpUsd = roll('gdp_usd');
    const assets = fixedAssets(iso3, g('investment_pct') / 100);
    const savingsRate = clamp(g('gross_savings_pct') / 100, 0.08, 0.45);

    // Tradable resources are valued at world prices (market dollars); food at
    // domestic real volume (PPP), because most of it is eaten at home.
    // The part supplying textiles, timber and other non-food uses
    // stays in general production. Farm income crossing a border
    // is valued at the common world price.
    const food = (g('agri_va_pct') / 100) * gdp * (farmProfile(iso3)?.fraction ?? 1);
    const deposits = fuelBenchmark(iso3);
    const fuel = fuelSales(deposits);
    const mining = metalOutput(iso3);
    const mineral = mining.latest;
    const experience = g('tourism_receipts_usd') * Math.pow(1 + INFLATION, Math.max(0, t0 - yearOf('tourism_receipts_usd')));
    const shelter = params.shelterShare * (1 - savingsRate) * gdp;
    const general = gdp - food - fuel - mineral - experience - shelter;
    if (general < 0.15 * gdp) {
      throw new InputError(
        `${iso3}: food + fuel + minerals + tourism + housing leave only ${((general / gdp) * 100).toFixed(0)}% of GDP for everything else — check sector shares`,
      );
    }

    const gdpPerPerson = gdp / pop;
    const incomeScore = clamp((Math.log(gdpPerPerson) - Math.log(1500)) / (Math.log(70_000) - Math.log(1500)), 0, 1);
    const govScore = clamp((g('gov_effectiveness') + 2.2) / 4.2, 0, 1);
    const corruptionScore = clamp((g('control_of_corruption') + 2.2) / 4.2, 0, 1);
    const revenueScore = clamp(g('gov_revenue_pct') / 40, 0, 1);
    const internetScore = clamp(g('internet_users_pct') / 100, 0, 1);

    const land = g('land_area_km2');
    const latitude = Math.abs(point.lat);

    // Measured fossil use includes power stations. Deduct their thermal
    // input before converting direct uses to equivalent electricity.
    const electricity = g('electricity_generation_twh');
    const clean = Math.min(g('low_carbon_electricity_twh'), electricity);
    const fossilPrimary = fuelTotal(perFuel((k) => deposits[k].consumption)) / 0.0036;
    const fossilBurnedDirectly = Math.max(0, fossilPrimary - (electricity - clean) / 0.4);
    const energyTwh = electricity + params.electricEquivalent * fossilBurnedDirectly;

    const ores = oreLocations(iso3);
    const density = pop / land;
    const manufacturing = (g('manuf_va_pct') / 100) * gdp;
    const publicDebtShare = g('gov_debt_pct') / 100;
    const budgetBalanceShare = g('gov_balance_pct') / 100;
    const netInterest = dataset.provenance[iso3]!.gov_primary_pct?.imputed
      ? publicDebtShare * params.publicFinance.realRate
      : g('gov_primary_pct') / 100 - budgetBalanceShare;
    const work = workBenchmark(iso3);
    const laborForce = g('labor_force') * Math.pow(1 + popGrowth, t0 - yearOf('labor_force'));
    const proxyJobs = clamp(0.7 * (g('services_va_pct') / 100) * (0.5 + 0.5 * incomeScore), 0.1, 0.6);
    const interestShare = publicDebtShare > 0 ? clamp(netInterest, 0, g('gov_revenue_pct') / 100 - budgetBalanceShare) : 0;
    return {
      iso3,
      name: def.name,
      region: def.region,
      blocs: [...def.blocs],
      lon: point.lon,
      lat: point.lat,
      pop,
      populationPath,
      laborForce,
      manufacturing,
      equityWeight: equityWeight(iso3), valuation: valuation(iso3),
      ...businessRate(iso3),
      birthRate,
      deathRate,
      netMigration: g('net_migration'),
      gdp,
      gdpUsd,
      priceLevel: gdpUsd / gdp,
      growth, ordinaryGrowth: growthEstimate(iso3, growth - popGrowth),
      savingsRate,
      fixedAssets: assets, premises: premises(iso3),
      capitalStock: assets.stockToGdp * assets.active * gdp,
      base: { general, food, fuel, mineral, experience, shelter },
      work, ...benchmark(iso3, gdp / (laborForce * (1 - work.unemployment)), proxyJobs),
      readiness: 0.45 * incomeScore + 0.3 * govScore + 0.25 * internetScore,
      fiscalCapacity: clamp(0.25 + 0.75 * (0.5 * govScore + 0.25 * corruptionScore + 0.25 * revenueScore), 0.25, 1),
      revenueShare: g('gov_revenue_pct') / 100,
      publicDebtShare, budgetBalanceShare, interestShare,
      emissionsMt: g('co2_mt'),
      energyTwh, deposits,
      cleanEnergyTwh: clean, mining, powerProjects: powerProjects(iso3), geothermal: geothermalSites(iso3),
      ...solarEndowment(iso3, land, latitude, g('pv_potential'), params),
      ...windEndowment(iso3, params),
      lithium: lithiumDeposit(iso3),
      landKm2: land,
      computeGw: (g('datacenter_capacity_mw') / 1000) * params.aiShareOfDatacentres,
      landShare: clamp(0.2 + 0.25 * (g('urban_pop_pct') / 100) + 0.06 * Math.log10(Math.max(density, 1) / 100), 0.15, 0.6),
      // normalised below
      ores,
      sites: g('unesco_sites'),
      niip: g('niip_usd'),
      ownership: ownershipBenchmark(iso3),
      sovereignFund: g('swf_assets_usd'),
      models: g('ai_notable_models'),
      chips: g('chip_capacity_pct'),
      advancedManufacturing: (manufacturing * g('tech_manuf_pct')) / 100,
    };
  });

  const sum = (f: (r: (typeof raw)[number]) => number) => raw.reduce((s, r) => s + f(r), 0);
  const share = (value: number, total: number) => (total > 0 ? value / total : 1 / raw.length);

  const totals = {
    ores: sum(r => r.ores.reduce((a, b) => a + b, 0)),
    sites: sum((r) => r.sites),
    experience: sum((r) => r.base.experience),
    niip: sum((r) => r.niip),
    gdpUsd: sum((r) => r.gdpUsd),
    models: sum((r) => r.models),
    chips: sum((r) => r.chips),
    advancedManufacturing: sum((r) => r.advancedManufacturing),
  };
  const experiencePerSite = totals.sites > 0 ? totals.experience / totals.sites : 0;

  const openingFood = farmBenchmark(raw.map(c => c.iso3), (1 + INFLATION) ** (t0 - 2024));
  return raw.map((r) => {
    const { ores, sites, niip, models, chips, advancedManufacturing, gdpUsd, ...rest } = r;
    const mineralPotential = ores.reduce((s, x) => s + x, 0);
    return {
      ...rest, mineralPotential: mineralPotential / totals.ores, reserveCoverage: totals.ores, farmTrade: openingFood(r.iso3),
      expansionMix: ores.map((x) => x / mineralPotential),
      experienceLatent: Math.max(0, 0.5 * sites * experiencePerSite - r.base.experience),
      makerShare: share(advancedManufacturing, totals.advancedManufacturing),
      chipShare: share(chips, totals.chips),
      aiModelShare: share(models, totals.models),
      // Published positions never net to zero (errors, unmodeled countries);
      // the gap is spread by GDP so that the world owes itself nothing.
      netForeignAssets: niip - totals.niip * (gdpUsd / totals.gdpUsd),
    };
  });
}

/**
 * Rejects inputs that cannot describe a closed world economy. The engine's
 * accounting only balances if shares of world totals really sum to one and
 * the world owes itself nothing.
 */
export function checkInputs(inputs: CountryInput[]): void {
  const problems: string[] = [];
  const near = (x: number, target: number, tol: number) => Math.abs(x - target) <= tol;
  const sum = (f: (c: CountryInput) => number) => inputs.reduce((s, c) => s + f(c), 0);
  const sales = sum(c => c.farmTrade?.sold ?? 0), purchases = sum(c => c.farmTrade?.bought ?? 0);
  if (Math.abs(sales - purchases) > 1e-8 * Math.max(1, sales) ||
      inputs.some(c => c.farmTrade && !(c.farmTrade.sold > 0 && c.farmTrade.bought > 0 && c.farmTrade.sold < c.base.food))) {
    problems.push('inconsistent initial farm flows');
  }
  if (inputs.length < 2) problems.push('need at least two countries to trade');
  if (new Set(inputs.map((c) => c.iso3)).size !== inputs.length) problems.push('duplicate country codes');
  for (const c of inputs) {
    const sectors = Object.values(c.base);
    if (sectors.some((x) => !(x >= 0)) || !(c.base.general > 0)) problems.push(`${c.iso3}: sector outputs must be non-negative and general output positive`);
    if (!near(sectors.reduce((s, x) => s + x, 0), c.gdp, 1e-6 * c.gdp)) problems.push(`${c.iso3}: sectors do not sum to GDP`);
    if (!Number.isFinite(c.growth) || (c.ordinaryGrowth !== undefined && !Number.isFinite(c.ordinaryGrowth))) problems.push(`${c.iso3}: invalid growth trend`);
    if (c.valuation && !(c.valuation.pe > 0 && Number.isFinite(c.valuation.pe) &&
        c.valuation.yieldPct >= 0 && c.valuation.yieldPct < 100)) problems.push(`${c.iso3}: invalid starting market valuation`);
    if (!(c.pop > 0) || !(c.gdp > 0) || !(c.priceLevel > 0) || !(c.capitalStock > 0)) problems.push(`${c.iso3}: population, GDP, price level and capital stock must be positive`);
    if (!(c.laborForce > 0 && c.laborForce < c.pop)) problems.push(`${c.iso3}: labour force ${c.laborForce} must be positive and smaller than the population`);
    if (!(c.revenueShare - c.budgetBalanceShare >= c.interestShare && c.interestShare >= 0 && c.publicDebtShare >= 0)) {
      problems.push(`${c.iso3}: invalid debt, interest, or primary budget`);
    }
    const shares = {
      equityWeight: c.equityWeight, corporateRate: c.corporateRate,
      readiness: c.readiness, fiscalCapacity: c.fiscalCapacity, cognitiveShare: c.cognitiveShare, landShare: c.landShare, savingsRate: c.savingsRate,
      revenueShare: c.revenueShare, makerShare: c.makerShare, chipShare: c.chipShare, aiModelShare: c.aiModelShare, mineralPotential: c.mineralPotential,
      solarCapacityFactor: c.solarCapacityFactor, windCapacityFactor: c.windCapacityFactor,
    };
    for (const [name, x] of Object.entries(shares)) if (!(x >= 0 && x <= 1)) problems.push(`${c.iso3}: ${name} = ${x} is not a share`);
    if (!(c.cognitiveShare > 0 && c.cognitiveShare < 1)) problems.push(`${c.iso3}: needs both thinking and physical workers`);
    const physical = {
      manufacturing: c.manufacturing,
      energyTwh: c.energyTwh, cleanEnergyTwh: c.cleanEnergyTwh, emissionsMt: c.emissionsMt, solarPotentialTwh: c.solarPotentialTwh, rooftopSolarTwh: c.rooftopSolarTwh,
      windPotentialTwh: c.windPotentialTwh, computeGw: c.computeGw, sovereignFund: c.sovereignFund, experienceLatent: c.experienceLatent, landKm2: c.landKm2,
    };
    for (const [name, x] of Object.entries(physical)) if (!(x >= 0) || !Number.isFinite(x)) problems.push(`${c.iso3}: ${name} = ${x} cannot be negative`);
    if (!(c.energyTwh > 0) || !(c.landKm2 > 0)) problems.push(`${c.iso3}: energy use and land area must be positive`);
    if (c.cleanEnergyTwh > c.energyTwh * (1 + 1e-9)) problems.push(`${c.iso3}: more clean energy than energy used`);
    if (c.rooftopSolarTwh > c.solarPotentialTwh * (1 + 1e-9)) problems.push(`${c.iso3}: rooftop solar exceeds total solar potential`);
    if (!(c.solarOverbuild >= 1) || !(c.solarDensity > 0) || !(c.solarCapacityFactor > 0.03)) problems.push(`${c.iso3}: solar parameters are not physical`);
    const farmLand = (Math.max(0, c.solarPotentialTwh - c.rooftopSolarTwh) * solarLandPerTwh(c.solarCapacityFactor, c.solarOverbuild, c.solarDensity)) / c.landKm2;
    if (!validWork(c.work)) problems.push(`${c.iso3}: invalid starting employment, duration or weekly hours`);
    if (!(c.pay.mean > 0 && c.pay.premium > 0 && c.pay.employeeOfficeFraction > 0 && c.pay.employeeOfficeFraction < 1 &&
        (c.pay.employeeFraction ?? 1) > 0 && (c.pay.employeeFraction ?? 1) <= 1)) problems.push(`${c.iso3}: invalid starting pay`);
    if (c.pay.profile && [c.pay.profile.office, c.pay.profile.physical].some(curve =>
      !curve.length || Math.abs(curve.reduce((s, x) => s + x, 0) - curve.length) > 1e-8 ||
      !curve.every((x, j) => x >= 0 && Number.isFinite(x) && (!j || x >= curve[j - 1]! - 1e-9)))) {
      problems.push(c.iso3 + ': invalid within-occupation pay distribution');
    }
    if (farmLand > 1 + 1e-8) problems.push(`${c.iso3}: its solar potential would cover ${(farmLand * 100).toFixed(0)}% of the country`);
    if (!Number.isFinite(c.netForeignAssets) || !Number.isFinite(c.lon) || !Number.isFinite(c.lat)) problems.push(`${c.iso3}: non-finite input`);
  }
  for (const [name, f] of Object.entries({
    'robot and hardware maker': (c: CountryInput) => c.makerShare,
    'chip maker': (c: CountryInput) => c.chipShare,
    'AI model owner': (c: CountryInput) => c.aiModelShare,
    'mineral potential': (c: CountryInput) => c.mineralPotential,
  })) {
    if (!near(sum(f), 1, 1e-9)) problems.push(`${name} shares sum to ${sum(f)}, not 1`);
  }
  if (!near(sum((c) => c.netForeignAssets), 0, 1e-9 * sum((c) => c.gdp))) problems.push('net foreign assets do not sum to zero across the world');
  if (problems.length > 0) throw new InputError(`invalid model inputs:\n  ${problems.slice(0, 20).join('\n  ')}`);
}
