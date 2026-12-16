import { ENTRY_PERCENT } from '../data/listings';
import { isListingBasis, type ListingRule } from './listings';
import { FOOD_CAPITAL, FOOD_EFFICIENCY, FOOD_ENERGY } from './food-plants';
import { borrowingPath, ratePlan, type RatePlan } from './borrowing';
import type { ByFuel } from '../data/fuels';
import { mineResponse } from '../data/mine-capacity';
import { globalValuation } from '../data/multiples';
import { equipment, rooftopEquipment } from '../data/equipment';
import { benchmarkMetalSales, metals } from '../data/metals';
import type { BuildTimes } from './construction';
import { FIRST_YEAR, LAST_YEAR } from './horizon';
/**
 * Every assumption of the model, in one place, in physical units where the
 * thing is physical. Nothing here is per-country: countries differ only by
 * their data.
 */

export interface Toggles {
  /** Commercial fusion competes for plant sites and releases primary heat. */
  fusion: boolean;
  /** Food synthesised from electricity: opens an electricity-intensive source of supply. */
  energyToCalories: boolean;
  /** Radical life extension: mortality falls sharply. */
  lifeExtension: boolean;
  /** Bloc members (EU) pool their UBI budgets and pay one amount. */
  blocPooling: boolean;
  /** Test 99% physical capability at the frontier by 2031. */
  earlyRobots: boolean;
  /** AI suppliers charge a premium over long-run competitive cost. */
  aiPremium: boolean;
}

export type Pace = 'slow' | 'base' | 'fast';

export interface Params {
  startYear: number;
  endYear: number;
  toggles: Toggles;
  rates: RatePlan;

  // ── What machines can do, and when ────────────────────────────────────
  /** Year the frontier can automate half of thinking tasks / physical tasks. */
  cognitiveMidYear: number;
  cognitiveWidth: number;
  physicalMidYear: number;
  physicalWidth: number;
  /** Years the least ready country lags the frontier. */
  cognitiveLagMax: number;
  physicalLagMax: number;
  /** Share of tasks machines ever take; the rest people prefer done by people. */
  automatableMax: number;
  /** How well thinking work substitutes for physical work (below 1: each bottlenecks the other). */
  taskSubstitution: number;
  /** Share of output paid to buildings and equipment. */
  capitalShare: number;
  depreciation: { structures: number; robots: number; compute: number };

  // ── Thinking machines ─────────────────────────────────────────────────
  /** Data-centre power (kW) that does one office worker's automatable work, at the start. */
  computeKwPerWorker: number;
  /** Yearly fall of that figure (chips and algorithms). */
  computeEfficiencyGain: number;
  computeFloorKw: number;
  computeCostFloor: number;
  /** Cost of 1 GW of AI data centre, 2026 $, and its yearly decline. */
  computeCostPerGw: number;
  computeCostDecline: number;
  /** Electricity a GW of compute uses in a year, cooling included. */
  computeTwhPerGw: number;
  /** Share of today's data-centre capacity that runs AI. */
  aiShareOfDatacentres: number;
  /** Additional licensing margin when the market-power scenario is enabled. */
  aiPricePremium: number;
  /** Share of AI revenue kept by model owners rather than whoever runs the hardware. */
  aiIpShareStart: number;
  aiIpShareEnd: number;
  aiIpShareEndYear: number;
  /** Extra productivity growth per year for each e-fold of AI workers per human knowledge worker. */
  researchBoost: number;
  researchSaturation: number;
  /**
   * Know-how catch-up: yearly productivity growth per unit of log gap to the
   * frontier once AI does the thinking work locally, in a well-run country.
   */
  knowHowCatchUp: number;
  /** Yearly wear on new energy plant, used when comparing it with burning fuel. */
  energyWear: number;
  /** Basic home and industrial use that take priority over new equipment. */
  essential: { homes: number; industry: number };
  /** Fraction of baseline process intensity remaining even with perfect methods. */
  processIntensityFloor: number;
  /** Cross-border solar with storage at the plant and HVDC delivery.
   * Terminals in $/kW per end, lines in $/MW-km, royalties per delivered MWh. */
  energyImport: {
    terminalPerKw: number; terminalKm2PerGw: number; overland: number; submarine: number; utilization: number;
    lossPerTerminal: number; lossPer1000Km: number; royaltyPerMwh: number;
  };
  /** In-progress projects only. Additional technologies have benchmark
   * utilization, overnight cost and years to finish for undated projects. */
  inherited: Record<'hydro' | 'geothermal' | 'bio' | 'nuclear', { utilization: number; costPerWatt: number; years: number }>;
  thermal: { costPerWatt: number; capacityFactor: number };
  coalPlant: { costPerWatt: number; capacityFactor: number; metalPerKw: number };
  /** Extraction equipment needed per TWh/yr of useful fuel, in 2026 USD.
   * Undeveloped resources require additional exploration and development. */
  upstream: { cost: ByFuel; decline: ByFuel; exploration: number };
  /** Base yearly occupational mobility hazard. Larger changes in the
   * relative payoff to training accelerate movement between occupations. */
  retrainRate: number;
  /** Scale the measured output and wage gaps for the first two years. */
  trainingExposure: number;
  /** Elasticity of career choice odds to relative net earnings per task. */
  jobChoice: number;
  /** Inverse weight on the latest yearly relative job offer. */
  offerYears: number;
  /** Paid hours relative to the 2026 schedule, response to UBI and yearly adjustment. */
  hours: { participation: number; elasticity: number; adjustment: number };
  /** Years for a country's pre-AI productivity trend to halve (ordinary catch-up fades as countries mature). */
  trendHalfLife: number;

  // ── Robots ────────────────────────────────────────────────────────────
  /** Human workers' worth of physical work one robot does (hours × speed), early and mature. */
  robotWorkStart: number;
  robotWorkMature: number;
  /** Price of a robot after `robotCostRefUnits` have been built; falls by Wright's law. */
  robotCost: number;
  robotCostRefUnits: number;
  /** Wright's-law exponent (0.32 ≈ 20% cheaper per doubling of cumulative output). */
  robotLearning: number;
  robotCostFloor: number;
  /** Electricity a working robot uses in a year, and the energy to build one (kWh). */
  robotKwhPerYear: number;
  robotBuildKwh: number;
  /** Industrial metals in one robot, 2026 $ at market prices. */
  robotMetal: number;
  /** Time to deliver a funded project. All projects use the same labor rule. */
  construction: { years: BuildTimes; laborShare: number; timeScale: number; entryElasticity: number };
  /** Fabrication energy in kWh per installed kW, per kWh for cells. */
  embodied: { geothermal: number; solar: number; wind: number; offshore: number; fusion: number; thermal: number; coalPlant: number; storage: number; compute: number };
  /** Opening broad-market multiples, steady valuation and capital structure. */
  equity: ListingRule & {
    pe: number; yield: number; discountShift: number;
    smoothingYears: number; excessYears: number;
  };

  // ── Capital market ────────────────────────────────────────────────────
  /** Real return investors require in the best-governed country, and the most they add for risk. */
  requiredReturn: number;
  riskPremiumMax: number;
  /** Responsiveness of cross-border funding to differences in returns. */
  externalScale: number;
  /** Savings rate out of machine-era income. */
  machineSavingsRate: number;
  /** Price benchmark window and marginal national saving out of export booms. */
  windfall: { years: number; saving: number };
  /** Fallback when neither gross balances nor reported flows exist. */
  foreignYield: number;
  /**
   * How much dearer imported hardware and AI are where local prices are low:
   * cost multiplier = (US price level / local price level) ^ this.
   */
  importCostExponent: number;

  // ── Energy demand ─────────────────────────────────────────────────────
  /** Useful electricity that replaces one unit of fossil primary energy (heat pumps, electric motors). */
  electricEquivalent: number;
  /** Share of today's energy used at home and for personal travel (the rest runs production). */
  homeEnergyShare: number;
  /** Share of home-and-travel energy that exists only because people go to work. */
  workEnergyShare: number;
  /** Income elasticity of home energy use. */
  homeEnergyIncomeElasticity: number;
  /** Yearly fall in energy per unit of physical work, plus this multiple of research-driven growth. */
  efficiencyTrend: number;
  efficiencyFromResearch: number;
  /** Price of electricity at which industrial retrofits start to pay,
   * and the long-run price response at an interior optimum. */
  retrofits: { pricePerKwh: number; elasticity: number; priceYears: number };

  // ── Energy supply ─────────────────────────────────────────────────────
  solar: {
    /** Installed cost, $ per watt, at `cumulativeGw` built; Wright's law thereafter. */
    costPerWatt: number;
    cumulativeGw: number;
    learning: number;
    floor: number;
    /** Panels per km² of solar farm (MWp), near the equator and at 60° latitude. */
    densityLow: number;
    densityHigh: number;
    /** Share of screened sites released for development. */
    access: number;
    /** Gross roof area remaining after orientation, slope, shade and obstacles. */
    rooftopUsable: number;
    rooftopDensity: number;
    /** Additional installed cost relative to a utility tracker, before crew savings. */
    roofPremium: number;
    roofMetalPerKw: number;
  };
  storage: {
    costPerKwh: number; decline: number; floor: number; hours: number; metalPerKwh: number;
    roundTrip: number; wear: number;
  };
  /** 2025 USGS world totals. Only a scenario fraction is available for grid storage. */
  lithium: {
    tonnesPerGwh: number; competing: number; demandElasticity: number; otherLife: number;
    /** Extra line conversion and cell cost for lithium-free storage. */
    alternativePremium: number;
  };
  wind: {
    floor: number;
    costPerWatt: number;
    decline: number;
    /** Accessible share of the screened NREL wind resource. */
    access: number;
    /** Reserve sizing for places without a weather profile. */
    overbuild: number;
    metalPerKw: number;
    offshoreMetalPerKw: number;
    offshorePremium: number;
    deepPremium: number;
  };
  solarMetalPerKw: number;
  /** Industrial metal per kW of new combustion capacity. */
  thermalMetalPerKw: number;
  /** Metal and assembly power per dollar of a new processing facility. */
  processPlant: { metal: number; kwh: number };
  /** Substitution response of new designs to a persistent metal premium. */
  /** Normal inventory of refined metals on hand, in days of annual sales. */
  metalStockDays: number;
  materialDesign: { elasticity: number; reviewYears: number };
  /** Substitution among metals and the reference composition of a
   * machinery order (Fe, Al, Cu, Ni, Pb, Sn, Zn) by input value. */
  metalMix: {
    substitution: number;
    /** Unclassified industrial plant, processing lines and fusion. */
    equipment: number[];
  };
  /** Planners build this much above expected demand. */
  energyMargin: number;
  /** Enhanced geothermal. Site costs are an engineering lower bound.
   * Deployment experience reduces early project costs. */
  geothermal: {
    access: number; lifetime: number; capacityFactor: number; efficiency: number; costPerWatt: number;
    referenceGw: number; learningRate: number; maintenance: number; usdPerEuro: number; metalPerKw: number;
  };
  fusion: { floor: number; year: number; costPerWatt: number; decline: number; capacityFactor: number; km2PerGw: number; efficiency: number; metalPerKw: number };
  /** Industrial metals in 1 kW of AI data centre, 2026 $. */
  computeMetalPerKw: number;
  /** World sales of industrial metals in 2026, $, used to turn physical metal needs into model units. */
  worldMetalSales: number;

  /** Secondary supply and the power needed per fixed-price dollar of it. */
  recoveryRate: number;
  materialOutputElasticity: number;
  foodKwhPerDollar: number;
  processing: { wear: number; foodCapital: number; mineCapital: number; oreElasticity: number; activation: number; inherited: number };
  /** Additional warming per 1,000 Gt of CO₂, with annual effects per degree. */
  climate: { tcre: number; cooling: number; cropLoss: number; heatLoss: number; albedo: number; localResponse: number; mixingDepth: number };
  // ── Scarce goods ──────────────────────────────────────────────────────
  foodAutomationGain: number;
  foodTrendGrowth: number;
  /** Reference electricity per tonne at extraction or primary smelting. */
  metalMwhPerTonne: Record<string, number>;
  recyclingMwhPerTonne: Record<string, number>;
  ordinaryMetal: { life: number; recycledShare: number; recoveryAtStart: number };
  experienceGrowth: number;
  experienceAutomationGain: number;
  mineralBackstop: number;
  supplyElasticity: { food: number; fuel: number; experience: number };
  demandElasticity: { mineral: number };

  // ── Households ────────────────────────────────────────────────────────
  experienceSubstitution: number;
  experienceIncomePower: number;
  shelterShare: number;
  /** 0 = land stays as scarce as today as people get richer; 1 = fully unlocked. */
  landUnlock: number;
  lifeExtensionYear: number;
  lifeExtensionMortalityCut: number;
  survivorParticipation: number;
  survivorMortality: number;
  /** Extra service costs per resident aged 65+ and indexation to real prosperity. */
  olderServicePremium: number;
  serviceIncomeElasticity: number;

  // ── The state ─────────────────────────────────────────────────────────
  buildings: { floorMetres: number; lowFloors: number; lowElasticity: number; highElasticity: number };
  /** Land service payments on new solar and wind sites. */
  siting: { cost: number; solarPerAcre: number; windPerMw: number; solarAnchor: number; windAnchor: number };
  /** Borrowing and refinancing assumptions. Stock and flow limits are shares of GDP. */
  publicFinance: { flowCap: number; stockCap: number; realRate: number; riskSpread: number; refinancingHalfLife: number };
  /** Share of each resource sector's sales that is pure rent. */
  rentShare: { food: number; fuel: number; mineral: number; experience: number };
  /**
   * Ordinary income keeps being taxed at each country's own current average
   * rate. The machine tax is a separate statutory rate with collection losses.
   */
  tax: { machines: number; resourceRent: number; foreignIncome: number };
  /** Share of the budget surplus (revenue minus today's public spending per person) paid out as UBI. */
  ubiShareOfSurplus: number;
  ubiTriggerDisplacement: number;
  ubiPhaseInYears: number;
}

const BASE: Params = {
  startYear: FIRST_YEAR,
  endYear: LAST_YEAR,
  rates: { mode: 'neutral' },
  toggles: { fusion: false, energyToCalories: false, lifeExtension: false, blocPooling: false, earlyRobots: false, aiPremium: false },

  cognitiveMidYear: 2030,
  cognitiveWidth: 1.4,
  physicalMidYear: 2034,
  physicalWidth: 1.7,
  cognitiveLagMax: 7,
  physicalLagMax: 6,
  automatableMax: 0.95,
  taskSubstitution: 0.5,
  capitalShare: 0.35,
  depreciation: { structures: 0.05, robots: 0.125, compute: 0.2 },

  computeKwPerWorker: 0.6,
  computeFloorKw: 0.003,
  computeCostFloor: 5e9,
  computeEfficiencyGain: 0.35,
  computeCostPerGw: 35e9,
  computeCostDecline: 0.05,
  computeTwhPerGw: 10.5,
  aiShareOfDatacentres: 0.4,
  aiPricePremium: 1,
  aiIpShareStart: 0.3,
  aiIpShareEnd: 0.1,
  aiIpShareEndYear: 2035,
  researchBoost: 0.006,
  researchSaturation: 3,
  knowHowCatchUp: 0.02,
  energyWear: 0.03,
  essential: { homes: 0.7, industry: 0.25 },
  processIntensityFloor: 0.2,
  energyImport: {
    terminalPerKw: 182, terminalKm2PerGw: 0.03, overland: 300, submarine: 1600, utilization: 0.85,
    lossPerTerminal: 0.008, lossPer1000Km: 0.03, royaltyPerMwh: 4,
  },
  inherited: {
    hydro: { utilization: 0.43, costPerWatt: 2.079, years: 6 },
    geothermal: { utilization: 0.85, costPerWatt: 5.997, years: 4 },
    bio: { utilization: 0.78, costPerWatt: 3.606, years: 3 },
    nuclear: { utilization: 0.85, costPerWatt: 6, years: 8 },
  },
  thermal: { costPerWatt: 1, capacityFactor: 0.6 },
  coalPlant: { costPerWatt: 2, capacityFactor: 0.6, metalPerKw: equipment.coalPlant.cost },
  upstream: {
    cost: { oil: 155e6, gas: 155e6, coal: 105e6 },
    decline: { oil: 0.08, gas: 0.09, coal: 0.05 }, exploration: 3,
  },
  retrainRate: 0.055,
  trainingExposure: 1,
  jobChoice: 2,
  offerYears: 3,
  hours: { participation: 0.10, elasticity: 0.08, adjustment: 0.4 },
  trendHalfLife: 12,

  robotWorkStart: 1.5,
  robotWorkMature: 4.5,
  robotCost: 60_000,
  robotCostRefUnits: 1e5,
  robotLearning: 0.32,
  robotCostFloor: 5_000,
  robotKwhPerYear: 2_900,
  robotBuildKwh: 8_000,
  robotMetal: equipment.robots.cost,
  construction: {
    // Includes tooling, factory expansion, installation and connection.
    // Fractional lead times distribute deliveries over adjacent fiscal years.
    years: {
      robots: 1.25, compute: 2.5, solar: 2, wind: 3, offshore: 5, transmitted: 4, thermal: 3, coalPlant: 5,
      fusion: 6, geothermal: 6, storage: 1.5, mines: 5, lithium: 5, food: 3, oil: 3, gas: 3, coal: 5, retrofit: 1.6, structures: 1.6,
    },
    laborShare: 0.75, timeScale: 1, entryElasticity: 2,
  },
  embodied: { geothermal: 4200, solar: 1200, wind: 1400, offshore: 2400, fusion: 3000, thermal: 600, coalPlant: 1000, storage: 35, compute: 1500 },
  equity: {
    pe: globalValuation.pe, yield: globalValuation.yieldPct / 100, discountShift: 0, listingBasis: 'investment', entrantShare: ENTRY_PERCENT / 100,
    smoothingYears: 4, excessYears: 5,
  },

  requiredReturn: 0.04,
  riskPremiumMax: 0.1,
  externalScale: 1,
  machineSavingsRate: 0.45,
  windfall: { years: 3, saving: 0.6 },
  foreignYield: 0.03,
  importCostExponent: 0.5,

  electricEquivalent: 0.4,
  homeEnergyShare: 0.4,
  workEnergyShare: 0.2,
  homeEnergyIncomeElasticity: 0.25,
  efficiencyTrend: 0.012,
  efficiencyFromResearch: 0.5,
  retrofits: { pricePerKwh: 0.0851, elasticity: 0.4, priceYears: 3 },

  solar: {
    costPerWatt: 0.667,
    cumulativeGw: 2800,
    learning: 0.32,
    floor: 0.12,
    densityLow: 60,
    densityHigh: 30,
    // Policy can set aside a fraction of screened land. The price of
    // opening the next site is determined separately from this ceiling.
    access: 1,
    rooftopUsable: 0.4,
    rooftopDensity: 200,
    roofPremium: 1.56 / 0.89 - 1,
    roofMetalPerKw: rooftopEquipment.cost,
  },
  storage: {
    costPerKwh: 120, decline: 0.1, floor: 30, hours: 14, metalPerKwh: equipment.storage.cost,
    roundTrip: 0.85, wear: 1 / 15,
  },
  lithium: {
    tonnesPerGwh: 89.85, competing: 1, demandElasticity: 0.11, otherLife: 15,
    alternativePremium: 0.05,
  },
  wind: {
    floor: 0.55,
    costPerWatt: 1.3,
    decline: 0.03,
    access: 1,
    overbuild: 1.3,
    metalPerKw: equipment.wind.cost,
    offshoreMetalPerKw: equipment.offshore.cost,
    offshorePremium: 2852 / 1041,
    deepPremium: 1.6,
  },
  solarMetalPerKw: equipment.solar.cost,
  thermalMetalPerKw: equipment.thermal.cost,
  processPlant: { metal: 0.06, kwh: 0.8 },
  metalStockDays: 26,
  materialDesign: { elasticity: 0.3, reviewYears: 3 },
  metalMix: { substitution: 0.6, equipment: [0.17, 0.255, 0.439, 0.075, 0.008, 0.018, 0.035] },
  energyMargin: 1.1,
  geothermal: {
    access: 1, lifetime: 30, capacityFactor: 0.9, efficiency: 0.12, costPerWatt: 13.8,
    referenceGw: 0.1, learningRate: 0.18, maintenance: 0.02, usdPerEuro: 1.1, metalPerKw: equipment.geothermal.cost,
  },
  fusion: { floor: 1.2, year: 2034, costPerWatt: 5, decline: 0.08, capacityFactor: 0.9, km2PerGw: 1.3 * 2.589988110336, efficiency: 0.4, metalPerKw: 500 },
  computeMetalPerKw: equipment.compute.cost,
  worldMetalSales: benchmarkMetalSales,

  recoveryRate: 0.65,
  materialOutputElasticity: 0.65,
  foodKwhPerDollar: FOOD_ENERGY / FOOD_EFFICIENCY,
  processing: { wear: 0.07, foodCapital: FOOD_CAPITAL, mineCapital: 2, oreElasticity: 0.6, activation: mineResponse.response, inherited: 1 },
  climate: { tcre: 0.45, cooling: 0.04, cropLoss: 0.05, heatLoss: 0.015, albedo: 0.0128, localResponse: 0.01, mixingDepth: 1000 },
  foodAutomationGain: 0.8,
  foodTrendGrowth: 0.01,
  metalMwhPerTonne: { 'Iron (Fe)': 0.065, Aluminium: 14, Copper: 7, Nickel: 35, Lead: 1.9, Tin: 33, Zinc: 3 },
  recyclingMwhPerTonne: { 'Iron (Fe)': 0.45, Aluminium: 0.7, Copper: 1.7, Nickel: 5, Lead: 0.5, Tin: 5, Zinc: 1.2 },
  ordinaryMetal: { life: 25, recycledShare: 0.30, recoveryAtStart: 0.65 },
  experienceGrowth: 0.02,
  experienceAutomationGain: 1,
  mineralBackstop: 1.6,
  supplyElasticity: { food: 0.3, fuel: 0.5, experience: 0.7 },
  demandElasticity: { mineral: 0.3 },

  experienceSubstitution: 0.7,
  experienceIncomePower: 0.15,
  shelterShare: 0.16,
  landUnlock: 0.5,
  lifeExtensionYear: 2034,
  lifeExtensionMortalityCut: 0.8,
  survivorParticipation: 0.15,
  survivorMortality: 0.07,
  olderServicePremium: 1,
  serviceIncomeElasticity: 0.2,

  buildings: { floorMetres: 3.5, lowFloors: 9, lowElasticity: 0.1, highElasticity: 0.26 },
  siting: { cost: 1, solarPerAcre: 600, windPerMw: 3500, solarAnchor: 0.10, windAnchor: 0.15 },
  publicFinance: { flowCap: 0.08, stockCap: 1.8, realRate: 0.02, riskSpread: 0.04, refinancingHalfLife: 7 },
  rentShare: { food: 0.3, fuel: 0.6, mineral: 0.4, experience: 0.5 },
  tax: { machines: 0.3, resourceRent: 0.6, foreignIncome: 0.2 },
  ubiShareOfSurplus: 0.7,
  ubiTriggerDisplacement: 0.2,
  ubiPhaseInYears: 3,
};

const PACE: Record<Pace, Partial<Params>> = {
  slow: {
    cognitiveMidYear: 2033,
    cognitiveWidth: 2,
    physicalMidYear: 2039,
    physicalWidth: 2.4,
    computeEfficiencyGain: 0.25,
    researchBoost: 0.003,
  },
  base: {},
  fast: {
    cognitiveMidYear: 2028.5,
    cognitiveWidth: 1,
    physicalMidYear: 2031.5,
    physicalWidth: 1.3,
    computeEfficiencyGain: 0.45,
    researchBoost: 0.01,
  },
};

export const DEFAULT_TOGGLES: Toggles = { ...BASE.toggles };

export function makeParams(pace: Pace = 'base', toggles: Partial<Toggles> = {}, overrides: Partial<Params> = {}): Params {
  if (!Object.hasOwn(PACE, pace)) throw new RangeError(`Unknown pace ${pace}`);
  const p = structuredClone({
    ...BASE, ...PACE[pace], ...overrides,
    toggles: { ...BASE.toggles, ...toggles, ...(overrides.toggles ?? {}) },
  });
  checkParams(p);
  return p;
}
export function checkParams(p: Params) {
  if (!(p.externalScale >= 0 && Number.isFinite(p.externalScale))) throw new RangeError('Check cross-border funding scale');
  if (p.startYear !== FIRST_YEAR || !Number.isInteger(p.endYear) || p.endYear < p.startYear || p.endYear > LAST_YEAR) {
    throw new RangeError(`Simulation years must start in ${FIRST_YEAR} and end by ${LAST_YEAR}`);
  }
  if (!(p.buildings.floorMetres > 0 && p.buildings.lowFloors > 0) ||
      ![p.buildings.lowElasticity, p.buildings.highElasticity, p.energyImport.terminalKm2PerGw,
        p.buildings.floorMetres, p.buildings.lowFloors].every((x) => x >= 0 && Number.isFinite(x))) {
    throw new RangeError('Check spatial assumptions for buildings and interconnections');
  }
  if (![p.siting.solarAnchor, p.siting.windAnchor].every((x) => x > 0 && x < 1) ||
      ![p.siting.cost, p.siting.solarPerAcre, p.siting.windPerMw].every((x) => x >= 0 && Number.isFinite(x))) {
    throw new RangeError('Check site cost and accessibility');
  }
  if (p.rates.mode !== 'neutral' && (p.rates.mode !== 'historical' ||
      ratePlan(p.rates.episode, p.rates.start).mode !== 'historical' ||
      borrowingPath(p.rates, Array.from({ length: p.endYear - p.startYear + 1 }, (_, i) => p.startYear + i),
        p.publicFinance.refinancingHalfLife).some((r) => !(p.requiredReturn + r.treasury + r.spread > 0)))) {
    throw new RangeError('Check rate replay and opening borrowing costs');
  }
  for (const [k, v] of Object.entries(p.toggles)) {
    if (!Object.hasOwn(DEFAULT_TOGGLES, k) || typeof v !== 'boolean') throw new RangeError(`Invalid toggle ${k}`);
  }
  if (!(p.hours.adjustment > 0 && p.hours.adjustment < 1 &&
        [p.hours.elasticity, p.hours.participation].every((x) => x >= 0 && Number.isFinite(x)))) {
    throw new RangeError('Check labor supply responses and adjustment time');
  }
  if (!(p.solar.roofPremium >= 0 && p.solar.roofMetalPerKw > 0 && Number.isFinite(p.solar.roofPremium + p.solar.roofMetalPerKw))) throw new RangeError('Check rooftop solar');
  if (!(p.trainingExposure >= 0 && p.trainingExposure <= 2)) throw new RangeError('Check training gaps');
  if (!(p.offerYears >= 1 && Number.isFinite(p.offerYears))) throw new RangeError('Check offer averaging period');
  if (!(Number.isFinite(p.jobChoice) && p.jobChoice > 1)) throw new RangeError('Check career choice elasticity');
  if (!(Number.isFinite(p.metalStockDays) && p.metalStockDays >= 0)) throw new RangeError('Check days of metal inventories');
  if (!(Number.isInteger(p.windfall.years) && p.windfall.years > 0)) throw new RangeError('Check windfall averaging window');
  if (!(p.upstream.exploration >= 1 && Number.isFinite(p.upstream.exploration)) ||
      Object.values(p.upstream.cost).some((v) => !(v > 0 && Number.isFinite(v))) ||
      Object.values(p.upstream.decline).some((v) => !(v > 0 && v < 1))) throw new RangeError('Check fuel project costs and decline');
  if (p.materialDesign.reviewYears < 1) throw new RangeError('Review period must span at least one year');
  if (!(p.retrofits.elasticity >= 0 && p.retrofits.elasticity < 1 &&
      Number.isInteger(p.retrofits.priceYears) && p.retrofits.priceYears > 0 &&
      Number.isFinite(p.requiredReturn) && p.requiredReturn + p.processing.wear > 0)) throw new RangeError('Check retrofit assumptions');
  if (!(p.climate.localResponse >= 0 && Number.isFinite(p.climate.localResponse))) {
    throw new RangeError('Check local temperature response');
  }
  if (!(p.lithium.otherLife >= 1 && Number.isFinite(p.lithium.otherLife) &&
      p.lithium.competing >= 0 && Number.isFinite(p.lithium.competing))) throw new RangeError('Check competing lithium uses');
  if (!isListingBasis(p.equity.listingBasis)) throw new RangeError('Invalid listing rule');
  const fractions = {
    mineActivation: p.processing.activation, mineOutlook: p.processing.inherited,
    windfall: p.windfall.saving, mobility: p.retrainRate,
    laborShare: p.construction.laborShare, recovery: p.recoveryRate,
    solar: p.solar.access, wind: p.wind.access, rooftopUsable: p.solar.rooftopUsable, machines: p.tax.machines,
    albedo: p.climate.albedo, geoEfficiency: p.geothermal.efficiency,
    fusionEfficiency: p.fusion.efficiency, geothermal: p.geothermal.access, foodWear: p.processing.wear, entrants: p.equity.entrantShare,
    ...p.essential, ...p.depreciation,
  };
  for (const [k, v] of Object.entries(fractions)) if (!(v >= 0 && v <= 1)) throw new RangeError(`Invalid share ${k}`);
  for (const [k, v] of Object.entries({
    foodEnergy: p.foodKwhPerDollar, foodCapital: p.processing.foodCapital,
    ...p.construction.years, constructionTime: p.construction.timeScale, entry: p.construction.entryElasticity,
    cognitiveWidth: p.cognitiveWidth, physicalWidth: p.physicalWidth, discount: 1 / p.equity.pe + p.equity.discountShift,
    retrofitPrice: p.retrofits.pricePerKwh, trendHalfLife: p.trendHalfLife, offshorePremium: p.wind.offshorePremium, deepPremium: p.wind.deepPremium,
    substitution: p.metalMix.substitution, designYears: p.materialDesign.reviewYears, designElasticity: p.materialDesign.elasticity,
    payback: p.equity.pe, oreElasticity: p.processing.oreElasticity,
    lithiumResponse: p.lithium.demandElasticity, geoEfficiency: p.geothermal.efficiency, mixingDepth: p.climate.mixingDepth,
    fusionLand: p.fusion.km2PerGw, fusionEfficiency: p.fusion.efficiency,
    geoReference: p.geothermal.referenceGw, geoLife: p.geothermal.lifetime,
    smoothing: p.equity.smoothingYears, turnover: p.equity.excessYears, tonnes: p.lithium.tonnesPerGwh,
  })) if (!(v > 0) || !Number.isFinite(v)) throw new RangeError(`Invalid positive parameter ${k}`);
  if (p.foodKwhPerDollar < FOOD_ENERGY) throw new RangeError('Food energy exceeds the electric input');
  for (const k of metals) {
    if (![p.metalMwhPerTonne[k], p.recyclingMwhPerTonne[k]].every((v) => Number.isFinite(v) && v! > 0)) {
      throw new RangeError('Check production and recycling energy for ' + k);
    }
  }
  const equipment = p.metalMix.equipment;
  if (equipment.length !== metals.length || !equipment.every((x) => x > 0 && x < 1) ||
      Math.abs(equipment.reduce((sum, x) => sum + x, 0) - 1) > 1e-10) {
    throw new RangeError('Check metal shares in equipment');
  }
  if (!(p.automatableMax > 0 && p.automatableMax < 1 && p.taskSubstitution > 0 && p.capitalShare > 0 && p.capitalShare < 1)) {
    throw new RangeError('Check task substitutability and automation or capital share');
  }
  if (!(p.storage.hours > 0 && p.storage.hours < 24 && p.storage.wear > 0 && p.storage.wear <= 1 &&
    p.lithium.alternativePremium >= 0 && p.storage.roundTrip > 0 && p.storage.roundTrip <= 1 &&
    p.energyImport.lossPerTerminal >= 0 && p.energyImport.lossPerTerminal < 1 &&
    p.energyImport.lossPer1000Km >= 0 && p.energyImport.lossPer1000Km < 1 &&
    p.energyImport.utilization > 0 && p.energyImport.utilization <= 1 && p.equity.yield >= 0 && p.equity.pe * p.equity.yield <= 1)) {
    throw new RangeError('Invalid storage, transmission loss or opening payout ratio');
  }
}

