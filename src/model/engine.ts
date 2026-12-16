import { district, farmArea, openPlots, renewalYears, terminalArea } from './premises';
import { SiteLedger, referenceDensity, signLines, siteAccount, siteMarket, type SiteTerms } from './siting';
import { expectedElectricity, retrofitCurve } from './retrofits';
import { WindFleet, fundedWind, windSurplus } from './wind';
import { seasonalSupply } from './seasonal';
import { InfeasibleTrial, MarketSolver } from './equilibrium';
import { noPower } from './power-dates';
import { leaseConnections, productionServed, physicalLoad, robotPerformance, supportedShare } from './plant-load';
import { inheritedGrid, noProjects } from './inherited';
import { borrowingPath } from './borrowing';
import { assumptionsFor, closeMarket, marketWeights, reprice } from './equities';
import { fuels, perFuel, fuelTotal } from '../data/fuels';
import { closeFuels, extractFuels, initialDrilling, openingFuels, planFields, replacementDemand } from './fuel';
import { openingBook, operatingAccount, retirement, rollBook } from './capital';
import { careerPaths } from './career';
import { countryBands, globalBands } from './pay-bands';
import { payrollBasis, payroll, realPay } from './payroll';
import { officeWeight, employeeEarnings, taskUnits } from './earnings';
/**
 * The simulation engine.
 *
 * The world is a closed economy of countries that make one general good
 * (everything machines and people can produce: the numeraire, one unit is
 * what a 2026 dollar bought) plus food, fuel, minerals, unique places and
 * housing. What is physical is counted physically: workers, robots, gigawatts
 * of AI compute, terawatt-hours, square kilometres of solar farm, and the
 * metal that hardware is made of.
 *
 * Each year, with stocks fixed:
 *   1. energy: what homes, production, robots and compute need against what
 *      the country can supply; machines idle when there is not enough;
 *   2. AI: the world's compute is rented out to whoever values it most;
 *   3. production: buildings, people, AI workers and robots make output;
 *   4. plans: each country wants more buildings, robots, compute and energy
 *      as long as they pay for themselves after tax; robots and chips are
 *      rationed by price while the world cannot build enough;
 *   5. markets: prices of food, fuel, minerals and unique places clear,
 *      savings fund the plans (or are consumed if there are not enough
 *      plans), governments tax and pay UBI.
 * `invariants.ts` then re-derives the books independently.
 */
import { warehouse, type Lots } from './warehouses';
import { fuelWindfall, normalPrices, replacementCosts, resourceSaving, type ResourceSaving } from './windfall';
import { allocateIncome, financingLimit, settleBudget } from './budget';
import { emptyRating, materialKinds, scalableKinds, scaledRating } from './line-metals';
import { buildingPlan, capitalDelay, commitProjects, emptyProjects, leadTime, Projects, timeFactor, type Quantities } from './construction';
import { fields, drillingCost, reserveFields } from './geothermal';
import { connectionValue, powerSites, generationMenu, siteGrid, type ConnectionPrice, type GridState } from './grid';
import { transmission, Interconnectors, lineOrders } from './interconnect';
import { allocateProjects, productive, type Equipment, type Valuations } from './portfolio';
import { clearWorkshops, updateQuote, gridOutput, mainConstraint, robotGaps, scaleOrder, type BuildReport, type GridConstraint, type RobotConstraint } from './workshops';
import {
  openingBatteries, baseLithium, allocateLithium, batteryAvailability, clearLithium, deliverBatteries,
  packInputs, priceCollectors, recycle, summarizeBatteries,
} from './batteries';
import { blendBatteries, cellBaskets, cellQuotes, clearCollectors, splitBatteries } from './cell-metals';
import { developLithium, lithiumProjects, lithiumWork } from './lithium';
import { lithiumBenchmark, lithiumMwh } from '../data/lithium';
import { sales } from '../data/partners';
import { openingInvestments, investorBase } from './finance';
import { foreignDepth, fundingMix } from '../data/external';
import { closeClaims, position, type Position } from './claims';
import { fundingEstimate, matchSaving, prospects } from './international';
import { climateEffects, heatAccounts } from './climate';
import { minePipeline } from './mining';
import { MineBook, oreContracts } from './mine-projects';
import { minePower } from './mine-power';
import { usdPerTonne } from '../data/metals';
import { openingIndustry, existingMines, openingMetalStock } from './extraction';
import {
  conventionalMix, unitCost, openingInventory, scrapByMetal, closeInventory,
  byAsset, invoice, inventoryRecipe, materialOrders, metalOffers, ordinaryRecipe, priceMix, metalSalesByType, value,
} from './metal-mix';
import {
  clearMetal, componentMetal, equipmentDesign, equipmentEnergy, materialBid, metalContent, metalTotal,
  type OreDemand, processingCapital, productionMetal, settleOrder,
} from './materials';
import { clearCompute, demandCurve } from './compute';
import { powerMarket, storageGwhPerTwh } from './energy';
import { remainingTrend } from './growth';
import { capability, technology, researchGain } from './technology';
import { populationPath } from './population';
import { householdEnergy } from './work';
import { advanceLabor, initialLabor, jobAccount } from './employment';
import { makeParams, checkParams, type Params } from './params';
import type { CountryInput, CountryYear, EnergyAccount, Good, IncomeBySource, RevenueBySource, SimulationResult, WorldYear } from './types';
import { NO_PROGRAM, stepUbiProgram, ubiPayoutFraction, type UbiProgram, type UbiRule } from './ubi-program';
import { checkInvariants } from './invariants';
import { checkInputs, referenceSites } from './inputs';
import {
  allocateWithCaps, combineTasks, combineWork, lerp, solarGwPerTwh, solarLandPerTwh, wrightCost,
  type TaskMix,
} from './tech';

import { foodProjects, clearPlants, type FoodOutlook } from './food-plants';
import { clearFood, foodAccount, foodBid, foodQuantity, foodReference } from './food-demand';
import { householdPrice, MIN_GENERAL_BUDGET_SHARE } from './consumption';

export { allocateWithCaps } from './tech';

const EXPERIENCE_REF_INCOME = 20_000;
const SOLVER_TOLERANCE = 1e-10;
const SOLVER_MAX_ITERATIONS = 800;

interface Shares {
  general: number;
  food: number;
  experience: number;
  shelter: number;
}

export function simulate(
  inputs: CountryInput[], params: Params, onYearComplete?: (year: number) => void,
): SimulationResult {
  checkParams(params);
  checkInputs(inputs);
  // One common opening recipe. Letting each scenario deduct its own
  // orders at fixed prices could make the rest of the economy consume
  // negative metal. Infer the unobserved residual from the base year,
  // then let counterfactual orders move every price, even in year one.
  const reference = makeParams('base', {}, { endYear: params.startYear });
  const benchmark = runWorld(inputs.map(c => referenceSites(c, reference)), reference, { phase: 'benchmark' });
  return runWorld(inputs, params, { phase: 'forecast', ...benchmark.opening }, onYearComplete).result;
}

type Opening = {
  scale: number; mix: number[]; order: number[];
  household: number[]; farmProductivity: number[];
};
type Run = { phase: 'benchmark' } | ({ phase: 'forecast' } & Opening);

function runWorld(inputs: CountryInput[], params: Params, run: Run, onYearComplete?: (year: number) => void) {
  const measuring = run.phase === 'benchmark';
  const n = inputs.length;
  const P = params;
  const a = P.capitalShare;
  const years: number[] = [];
  for (let y = P.startYear; y <= P.endYear; y++) years.push(y);
  const each = <T>(f: (c: CountryInput, i: number) => T): T[] => inputs.map(f);
  const total = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
  const at = <T>(xs: T[], i: number) => xs[i] as T;
  const annualWear = each((c) => c.fixedAssets?.wear ?? P.depreciation.structures);
  const ubiRule: UbiRule = { triggerDisplacement: P.ubiTriggerDisplacement, phaseInYears: P.ubiPhaseInYears };

  // ── Things that never change ────────────────────────────────────────────
  const demographics = each((c) => populationPath(c, years, P));
  // Trading partners also transmit technical know-how. Use fixed, observed
  // exposures here, independent of the fitted flows used for visualization.
  const exposures = each((c) => {
    const amounts = each((partner) => sales(partner.iso3, c.iso3) + sales(c.iso3, partner.iso3));
    const sum = total(amounts);
    return amounts.map((x) => sum > 0 ? x / sum : 0);
  });
  const payrollWeight = each(officeWeight);
  /** Imported hardware and AI cost more local output where local prices are low. */
  const importCost = each((c) => Math.min(4, Math.max(0.8, Math.pow(c.priceLevel, -P.importCostExponent))));
  const baseHurdle = each((c) => P.requiredReturn + P.riskPremiumMax * Math.pow(1 - c.fiscalCapacity, 1.5));
  const popGrowth0 = each((c) => c.birthRate - c.deathRate + c.netMigration / c.pop);
  const trendProductivity = each((c, i) => (1 - a) * (c.ordinaryGrowth ?? (c.growth - at(popGrowth0, i))));
  const homeEnergy0 = each((c) => c.energyTwh * P.homeEnergyShare);
  // Measure the full data-centre load, removing it once from the starting
  // industrial total. Nameplate capacity need not run at 100% in small grids.
  const computeLoad = each((c) => c.computeGw > 0
    ? Math.min(P.computeTwhPerGw, 0.8 * (1 - P.homeEnergyShare) * c.energyTwh / c.computeGw)
    : P.computeTwhPerGw);
  const industrialEnergy0 = each((c, i) => c.energyTwh - at(homeEnergy0, i) - c.computeGw * at(computeLoad, i));
  const fossilCapacity0 = each((c) => c.energyTwh - c.cleanEnergyTwh);

  const worldBase = {
    food: total(each((c) => c.base.food)),
    fuel: total(each((c) => c.base.fuel)),
    mineral: total(each((c) => c.base.mineral)),
    experience: total(each((c) => c.base.experience)),
    gdp: total(each((c) => c.gdp)),
  };
  // Fuel is bought to run the fossil part of the energy system; ordinary
  // minerals go into everything made. Both are inputs to general output.
  const fuelSystem = openingFuels(inputs);
  const baseFuelUse = fuelSystem.baseUse;
  let sought = perFuel(() => 0);
  const initialLi = baseLithium(inputs, P);
  // Lithium sales were part of the general sector in the broad accounts.
  // Split out the domestic producer and add intermediate purchases back.
  const grossBase = each((c, i) => c.base.general + at(baseFuelUse, i) +
    (initialLi.ordinary[i]! - (c.lithium?.production ?? 0)) * lithiumBenchmark.reference);
  const mineralRatio = worldBase.mineral / total(grossBase);
  const mineralPerOutput = mineralRatio / (1 + mineralRatio);
  const grossOutput0 = grossBase.map((x) => x / (1 - mineralPerOutput));
  const units = taskUnits(inputs, grossOutput0, a);
  const thinkers0 = units.office.map((u) => u.initial);
  const makers0 = units.physical.map((u) => u.initial);
  /** Model mineral units per market dollar of industrial metal. */
  const metalUnit = worldBase.mineral / P.worldMetalSales;
  const metalStock = grossOutput0.map((v) => openingMetalStock(mineralPerOutput * v / metalUnit, P));
  const industry = each((c, i) => {
    const lithium = c.lithium ? (c.lithium.production ?? 0) * lithiumMwh(c.lithium, P.electricEquivalent) / 1e6 : 0;
    return openingIndustry(c, Math.max(0, at(industrialEnergy0, i) - lithium), metalUnit, at(metalStock, i), P);
  });
  const productionEnergy0 = industry.map((x) => x.productionTwh);
  const standardIntensity = total(productionEnergy0) / total(grossOutput0);
  const inventory = each((c, i) => openingInventory(c, at(metalStock, i), P));
  const recipes = cellBaskets(P);
  const referenceHardware = recipes.map(() => 1);
  let ordinaryMix = measuring ? P.metalMix.equipment : run.mix;
  let componentPrices = ordinaryMix.map(() => 1);
  let equipmentEstimates = [...referenceHardware];
  let mixShare = measuring ? recipes.map(() => 0) : run.order;
  const fabricationKwh = total(industrialEnergy0) * 1e9 / Math.max(1, total(each((c) => c.manufacturing)));
  let designPrice = 1;
  const oldExtraction = each(() => usdPerTonne.map(() => 0));
  const pipeline = each((c) => minePipeline(c, P));
  const constructionSpeed = each(() => 1);

  // Calibrate total receipts once. Current sovereign fund income, rents and
  // foreign taxes are already part of reported public revenues.
  const openingReturns = openingInvestments(inputs, P.foreignYield);
  let ownership: { phase: 'inception' } | { phase: 'trading'; investors: ReturnType<typeof investorBase> } = { phase: 'inception' };
  const businessRate = each((c) => c.corporateRate * c.fiscalCapacity);
  const payBasis = each((c, i) => {
    const rents = P.rentShare.food * c.base.food + P.rentShare.fuel * c.base.fuel + P.rentShare.mineral * c.base.mineral;
    const rentTax = c.fiscalCapacity * P.tax.resourceRent * rents;
    const fund = at(openingReturns.sovereign, i);
    const foreignTax = c.fiscalCapacity * P.tax.foreignIncome * Math.max(0, at(openingReturns.income, i) - fund);
    const structureIncome = a * at(grossOutput0, i) - at(baseFuelUse, i) - mineralPerOutput * at(grossOutput0, i);
    const wear = retirement(openingBook(c, 0, P), P, c.fixedAssets?.wear);
    const businessTax = at(businessRate, i) * Math.max(0, structureIncome - wear.business);
    const residual = c.revenueShare * c.gdp - rentTax - fund - foreignTax - businessTax;
    return payrollBasis(c, (1 - a) * at(grossOutput0, i), c.gdp - rents - structureIncome, residual);
  });
  const machineRate = each((c, i) => c.fiscalCapacity * P.tax.machines);

  // ── Households: calibrated so 2026 markets clear at price 1 ─────────────
  const luxury = (e: number) => Math.pow(Math.max(e, 1) / EXPERIENCE_REF_INCOME, P.experienceIncomePower);
  const foreign0 = openingReturns.income;
  const baseConsumption = each((c, i) => (1 - c.savingsRate) * (c.gdp + at(foreign0, i) / (1 - P.shelterShare * (1 - c.savingsRate))));
  const baseRealPc = each((c, i) => at(baseConsumption, i) / c.pop);
  // Match opening local purchases to output less observed sales abroad
  // plus imports. Lock the reference to the common benchmark so an
  // immediate scenario shock still moves spending, output and price.
  const farmProductivity = measuring ? each(() => 1) : run.farmProductivity;
  const foodBase = each((c, i) => {
    const { sold, bought } = c.farmTrade ?? { sold: 0, bought: 0 };
    const home = c.base.food - sold;
    return foodReference(c.iso3, at(measuring ? baseRealPc : run.household, i),
      (home + bought) / c.pop, home > 0 ? sold * bought / (home * home) : 0);
  });
  const experienceWeight = worldBase.experience / total(each((_, i) => at(baseConsumption, i) * luxury(at(baseRealPc, i))));
  const budgetShares = (food: number, experience: number): Shares => {
    const cap = 1 - P.shelterShare - MIN_GENERAL_BUDGET_SHARE;
    if (food + experience > cap) {
      const k = cap / (food + experience);
      food *= k;
      experience *= k;
    }
    return { food, experience, shelter: P.shelterShare, general: 1 - P.shelterShare - food - experience };
  };

  // ── State ───────────────────────────────────────────────────────────────
  const existingClean = each((c) => c.cleanEnergyTwh);
  const storage = each(() => 0);
  const mines = each(() => new MineBook());
  const foodPlants = each(() => 0);
  const retrofits = each(() => 0);
  let cumulativeEmissions = 0;
  const storageRequired = storageGwhPerTwh(P);
  const wearFactor = 1 - P.energyWear;
  const structures = each((c) => c.capitalStock);
  const renewals = each(() => 0);
  const projects = each((c, i) => {
    const queue = new Projects();
    const flow = c.fixedAssets ? c.gdp * c.fixedAssets.formation :
      c.capitalStock * Math.max(0, c.growth + at(annualWear, i)) / (1 + c.growth);
    queue.inherit(flow, leadTime('structures', P.construction.timeScale, P));
    const replacing = initialDrilling(at(fuelSystem.fields, i), P);
    for (const k of fuels) queue.inherit(replacing[k], leadTime(k, P.construction.timeScale, P), k);
    return queue;
  });
  const preexisting = each((c) => inheritedGrid(c, P));
  const books = each((c, i) => openingBook(c, at(projects, i).pending.structures, P, at(preexisting, i).pending + at(pipeline, i).book, at(projects, i).pending));
  const routes = transmission(inputs, P);
  const network = new Interconnectors(inputs);
  const robots = each(() => 0);
  const compute = each((c) => c.computeGw);
  const solar = each(() => 0);
  const wind = each(() => 0);
  const referenceActivity = referenceDensity(inputs);
  const localLeases = each(() => new SiteLedger());
  const turbines = each((c) => new WindFleet(c.windSites?.sites ?? []));
  const fusion = each(() => 0);
  const geothermal = each(() => 0);
  const heat = each((c) => fields(c, P));
  const survivingHeat = 1 - 1 / P.geothermal.lifetime;
  let drilledGw = 0;
  /** Plant that burns fuel. */
  const fossilCapacity = [...fossilCapacity0];
  const assets = each((c) => c.netForeignAssets);
  let claims: Position[] = each(() => ({ phase: 'clear' as const }));
  const equityFinancing = each((c) => fundingMix(c.iso3).equity);
  const externalDepth = each((c) => foreignDepth(c.iso3).share * P.externalScale);
  const productivity = each(() => 1);
  const programs: UbiProgram[] = each(() => NO_PROGRAM);
  const blocPrograms = new Map<string, UbiProgram>();
  const priceIndex = each(() => 1);
  const realPc = [...baseRealPc];
  const machineShare = each(() => 0);
  /** Share of workers in thinking work; people move toward whichever kind of work pays more. */
  const labor = each(initialLabor);
  const startingEmployment = each((c) => c.laborForce * (1 - c.work.unemployment));
  const physicalBefore = each(() => 0);
  let efficiency = 1;
  let cumulativeRobots = P.robotCostRefUnits;
  let cumulativeSolarGw = P.solar.cumulativeGw;
  let lithiumStocks = each((c, i) => ({ ...openingBatteries(c), capacity: at(pipeline, i).lithiumStart }));
  // Track the actual chemistry of each financed storage cohort.
  const lithiumQueue = each(() => new Projects());
  let factoryDeliveries = each(() => ({ robots: 0, infrastructure: 0 }));
  let priorMarkup = 1;
  let previousLithium = lithiumBenchmark.reference;
  let previousCells = initialLi.grid;
  let previousOther = total(initialLi.ordinary) * P.lithium.competing;
  let storedMetals: Lots | undefined;
  let oreDemand: OreDemand = { ordinary: P.worldMetalSales, equipment: 0, bill: 0, credit: 0, scrap: 0, conventional: P.worldMetalSales };
  /** Share of each country's normal saving that finds something to fund. */
  let placed = each(() => 1);
  /** Matched financing for each portfolio of paid contracts. */
  let matchedCredit = each(() => 1);
  let primaryPerPerson: number[] | undefined;
  const debt = each((c) => c.publicDebtShare * c.gdp);
  const initialBorrowing = each((c, i) => Math.min(Math.max(0, -c.budgetBalanceShare) * c.gdp,
    financingLimit(c, at(debt, i), c.gdp, 0, P).limit));
  // National saving is already net of the initial public deficit. Add the
  // bond-financed part back once, then subtract actual issuance each year.
  const grossSavingRate = each((c, i) => c.savingsRate + at(initialBorrowing, i) / c.gdp);
  let ordinaryScale = measuring ? 1 : run.scale;
  let prevShares: Shares[] | undefined;
  let prevPrices = { food: 1, fuel: 1, mineral: 1, experience: 1 };
  const prevShelterPrice = each(() => 1);
  let shelterBase: number[] | undefined;

  const countries: Record<string, CountryYear[]> = {};
  for (const c of inputs) countries[c.iso3] = [];
  const world: WorldYear[] = [];
  const weights = marketWeights(inputs);
  const creditPath = borrowingPath(P.rates, years, P.publicFinance.refinancingHalfLife);
  const baseValuations = inputs.map((c) => assumptionsFor(c, P.equity));
  const dollar = inputs.findIndex((c) => c.iso3 === 'USA');
  const histories = each((c) => countries[c.iso3]!);

  for (const year of years) {
    const dt = year - P.startYear;
    const borrowing = creditPath[dt]!;
    const extraCost = borrowing.treasury + borrowing.spread;
    const requiredReturn = P.requiredReturn + extraCost;
    const hurdle = extraCost ? baseHurdle.map((r) => r + extraCost) : baseHurdle;
    const incrementalClaims = claims.map(position);
    const foreignBids = prospects(histories.map((r) => r.at(-1)), incrementalClaims, hurdle, P.requiredReturn, externalDepth);
    const valuations = borrowing.valuation ? baseValuations.map((v) => reprice(v, borrowing.valuation)) : baseValuations;
    const { circuits, imported, domestic, transmitted, hosted, remoteSource, foreign: abroad, loss,
      plannedExports, plannedRemote, plannedLoss } = network.opening();
    const mineStarts = pipeline.map((x) => x.at(dt));
    const inherited = preexisting.map((x) => x.schedule.get(year + 1) ?? noProjects);
    const pending = projects.map((q) => ({ ...q.pending }));
    const thinkingTasks = each((c) => capability('office', year, c.readiness, P));
    const thinkingTasksNext = each((c) => capability('office', year + 1, c.readiness, P));
    const physicalTasks = each((c) => capability('physical', year, c.readiness, P));
    const frontier = capability('physical', year, 1, P);
    const { kwPerAiWorker, kwNext, computeCost, windCost, fusionCostPerWatt } = technology(P, dt);
    const robotWork = robotPerformance(year, P);
    const design = equipmentDesign(designPrice, priorMarkup, fabricationKwh * efficiency, P);
    const assemblyCharge = design.adjustment * metalUnit;
    const standardRobot = wrightCost(P.robotCost, P.robotCostRefUnits, cumulativeRobots, P.robotLearning, P.robotCostFloor);
    const robotCost = standardRobot + P.robotMetal * assemblyCharge;
    const chipCostAtOne = computeCost + 1e6 * P.computeMetalPerKw * assemblyCharge;
    const panelCost = wrightCost(P.solar.costPerWatt, P.solar.cumulativeGw, cumulativeSolarGw, P.solar.learning, P.solar.floor);
    const storageCost = Math.max(P.storage.floor, P.storage.costPerKwh * Math.pow(1 - P.storage.decline, dt));
    const fusionOn = each((c) => P.toggles.fusion && year >= P.fusion.year + P.physicalLagMax * (1 - c.readiness));
    const ipShare = lerp(P.aiIpShareStart, P.aiIpShareEnd, dt / Math.max(1, P.aiIpShareEndYear - P.startYear));
    const carbonWarming = P.climate.tcre * cumulativeEmissions / 1000;
    const previousHeat = world.at(-1)?.heat;
    const warming = carbonWarming + (previousHeat?.nextSurface ?? 0);
    const climate = each((c, i) => climateEffects(c, warming, P, histories[i]!.at(-1)?.heat.nextLocal));
    const lastMetalPrices = componentPrices.map((p) => p * prevPrices.mineral);
    const conventional = industry.map((sector, i) =>
      existingMines(sector, at(oldExtraction, i), lastMetalPrices, P, at(mineStarts, i).copperReady));
    const legacyMix = conventional.map((o, i) => o.production > 0
      ? o.volumes.map((x) => x / o.production) : conventionalMix(at(inputs, i)));
    const legacyRel = legacyMix.map((mix) => value(mix, componentPrices));
    const scrap = inventory.map((x) => scrapByMetal(x, P));
    const recyclingPower = scrap.map((s, i) => s.lots.reduce((twh, x, j) =>
      twh + x.available * at(industry, i).recycling[j]! / 1e9, 0));
    const benchmark = normalPrices(world, P.windfall.years);
    if (storedMetals) oreDemand.inventory = {
      stock: value(storedMetals.available, componentPrices), price: unitCost(ordinaryMix, benchmark.metals, P.metalMix.substitution),
    };
    const mining = oreContracts(each((c, i) => {
      const previous = histories[i]!.at(-1);
      const tariff = (previous?.energy.newSupplyCostPerMwh ?? 0) / 1e3;
      const charge = at(hurdle, i);
      const mineTime = leadTime('mines', P.construction.timeScale / at(constructionSpeed, i), P);
      const miningCapital = priorMarkup * (1 + at(importCost, i)) / 2 * P.processing.mineCapital;
      const newGeneration = previous?.energy.newSupplyCapitalPerKwh ?? 0;
      const cash = fundingEstimate(at(foreignBids, i), previous?.gni ?? c.gdp, previous?.windfall.rate ?? c.savingsRate, previous);
      const recent = histories[i]!.slice(-Math.ceil(P.construction.years.mines));
      const proposed = recent.reduce((s, r) => s + r.materials.mineRequests, 0);
      const started = recent.reduce((s, r) => s + r.projects.paid.mines, 0);
      return {
        country: c, position: at(mines, i).opening, productivity: at(constructionSpeed, i),
        cash, plant: miningCapital, gridPerKwh: newGeneration, tariff: tariff / metalUnit,
        annualPlant: miningCapital * (charge + P.processing.wear) * capitalDelay(mineTime, charge) / metalUnit,
        fill: proposed > 0 ? Math.min(1, started / proposed) : 1,
        power: previous?.energy.powered.expansion ?? 1,
      };
    }), componentPrices, oreDemand, P);
    const miningWanted = mining.map((x) => x.run);
    const activeMix = mining.map((x) => x.running);
    const grade = mining.map((x) => x.grade);
    const newRel = activeMix.map((mix) => value(mix, componentPrices));

    // ── People ────────────────────────────────────────────────────────────
    const population = each((_, i) => at(at(demographics, i), dt));
    const pop = population.map((d) => d.pop);
    // Before electricity is allocated, operating plants compete against
    // last year's harvest updated for known population and trend growth.
    // Income and local power costs are the latest observable values.
    const foodBudgets = each((_, i) => at(pop, i) * at(realPc, i) * at(priceIndex, i));
    const foodForecast = {
      bids: each((_, i) => foodBid(at(foodBase, i), at(pop, i), at(foodBudgets, i))),
      income: foodBudgets, travel: each((_, i) => prevShares?.[i]?.experience ?? 0),
      shelter: P.shelterShare, elasticity: P.supplyElasticity.food, prior: prevPrices.food,
    };
    const syntheticWanted = !foodPlants.some(q => q > 0) ? foodPlants : clearPlants({
      ...foodForecast, harvest: total(histories.map((h) => {
        const last = h.at(-1)!;
        return last.food.production - last.materials.syntheticFood;
      })) * (1 + P.foodTrendGrowth) / prevPrices.food ** P.supplyElasticity.food, committed: 0,
    }, foodPlants.map((capacity, i) => ({ capacity, cost: histories[i]!.at(-1)!.foodProject.power })));
    const potential = population.map((d) => d.laborForce);
    const serviceIndex = each((_, i) => {
      const age = (1 + P.olderServicePremium * at(population, i).olderShare) /
        (1 + P.olderServicePremium * at(at(demographics, i), 0).olderShare);
      return age * Math.pow(Math.max(1, at(realPc, i) / (countries[inputs[i]!.iso3]![0]?.realConsumptionPerPerson ?? at(baseRealPc, i))), P.serviceIncomeElasticity);
    });
    const limits = each((c, i) => financingLimit(c, at(debt, i), countries[c.iso3]!.at(-1)?.gdp ?? c.gdp, dt, P, borrowing.coupon));
    const jobs = each((c, i) => jobAccount(c, at(labor, i), at(potential, i), P.jobChoice, P.trainingExposure));
    const laborForce = jobs.map((x) => x.potential - x.inactive);
    const employed = jobs.map((x) => x.employed);
    const thinkerShare = labor.map(({ people }) => people.office / (people.office + people.physical));
    const officePeople = each((_, i) => at(thinkerShare, i) * at(employed, i) * at(jobs, i).officeSchedule);
    const physicalPeople = each((_, i) => (1 - at(thinkerShare, i)) * at(employed, i) * at(jobs, i).physicalSchedule);
    const humanWork = each((_, i) => at(officePeople, i) + at(physicalPeople, i));
    const hoursShare = jobs.map((x, i) => x.physicalSchedule + at(thinkerShare, i) * (x.officeSchedule - x.physicalSchedule));
    const thinkers = units.office.map((u, i) => u.perPerson * at(officePeople, i) * at(jobs, i).officeFit);
    const makers = units.physical.map((u, i) => u.perPerson * at(physicalPeople, i) * at(jobs, i).physicalFit);

    // ── 1. Energy: can the machines run? ──────────────────────────────────
    const liWork = lithiumWork(inputs, lithiumStocks, previousCells, previousOther, P, dt === 0);
    const robotEnergy = each((_, i) => (at(robots, i) * P.robotKwhPerYear) / 1e9);
    // Only the opening equipment uses the calibrated baseline load factor.
    const computeEnergy = each((c, i) => at(compute, i) * P.computeTwhPerGw
      - c.computeGw * (1 - P.depreciation.compute) ** dt * (P.computeTwhPerGw - at(computeLoad, i)));
    const robotBuildEnergy = factoryDeliveries.map((x) => x.robots);
    const homeEnergy = each((c, i) => householdEnergy(at(homeEnergy0, i), at(pop, i) / c.pop,
      at(employed, i) / at(startingEmployment, i), at(hoursShare, i), at(realPc, i) / at(baseRealPc, i), efficiency, at(climate, i).coolingLoad, P));
    const physicalMix = (i: number, u: number): TaskMix => combineTasks(robotWork * at(robots, i) * u, at(makers, i), at(physicalTasks, i));
    const districts = each((c, i) => {
      const currentFarms = Math.max(0, at(solar, i) - at(localLeases, i).opening().roofs) + at(hosted, i);
      const connected = at(transmitted, i) + at(loss, i);
      return district(c, at(structures, i), at(renewals, i), farmArea(c, currentFarms), terminalArea(connected, P), P, at(fusion, i));
    });
    const nameplateScale = each((c, i) => at(grossOutput0, i) * at(productivity, i) * Math.pow(at(districts, i).productive / c.capitalStock, a));
    const unmodified = each((_, i) => ({
      inherited: at(productionEnergy0, i),
      standard: standardIntensity * at(grossOutput0, i),
      surviving: (1 - at(annualWear, i)) ** dt,
      efficiency: 1,
    }));
    // Size drives and heat recovery for the physical plant on site. A
    // paid order only changes this schedule after commissioning.
    const retrofit = each((_, i) => {
      const site = at(unmodified, i);
      const full = physicalLoad(site, at(nameplateScale, i) / at(grossOutput0, i),
        at(makers, i), at(makers0, i), at(physicalTasks, i), robotWork, P)(at(robots, i));
      const curve = retrofitCurve(full.production, P);
      const intensity = curve.intensity(at(retrofits, i));
      return { curve, intensity, price: expectedElectricity(at(histories, i), P) };
    });
    const industryLoad = unmodified.map((site, i) => ({ ...site, efficiency: efficiency * at(retrofit, i).intensity }));
    const physicalLoads = each((_, i) => physicalLoad(at(industryLoad, i), at(nameplateScale, i) /
      at(grossOutput0, i), at(makers, i), at(makers0, i), at(physicalTasks, i), robotWork, P));
    const windFleet = turbines.map((fleet) => fleet.opening());
    const variableCapacity = each((_, i) => at(solar, i) + at(wind, i) + at(transmitted, i));
    const storageCoverage = each((_, i) => {
      const need = (at(variableCapacity, i) + at(loss, i)) * storageRequired;
      return need > 0 ? Math.min(1, at(storage, i) / need) : 1;
    });
    const cleanCapacity = each((_, i) => at(existingClean, i) + at(fusion, i) + at(geothermal, i) + at(variableCapacity, i) * at(storageCoverage, i));
    // Quote the value of a full shift using known capacity and tasks.
    // These are bids. The rental market is settled below on powered hours.
    const allHands = each((_, i) => physicalMix(i, 1).effective / at(makers0, i));
    const fullCompute = clearCompute(each((_, i) => demandCurve(
      at(thinkers, i), at(thinkers0, i), at(allHands, i), at(nameplateScale, i),
      at(payrollWeight, i), P.taskSubstitution, a, at(thinkingTasks, i), at(importCost, i),
    )), total(computeEnergy) * 1e6 / P.computeTwhPerGw / kwPerAiWorker);
    const computeValue = fullCompute.price * (1 - ipShare) * 1e6 / P.computeTwhPerGw / kwPerAiWorker;
    const offerVolume = each((_, i) => ({
      primary: at(conventional, i).production * at(legacyRel, i),
      expansion: at(miningWanted, i) * at(newRel, i),
      recycling: at(scrap, i).lots.reduce((s, x, j) => s + x.available * componentPrices[j]!, 0),
    }));
    const loadAtFull = each((c, i) => {
      const minds = combineTasks(at(fullCompute.workers, i), at(thinkers, i), at(thinkingTasks, i));
      const bundle = combineWork(minds.effective / at(thinkers0, i), at(allHands, i), at(payrollWeight, i), P.taskSubstitution);
      const receipts = at(nameplateScale, i) * bundle.total ** (1 - a);
      const aiBill = fullCompute.price * at(fullCompute.workers, i) * at(importCost, i);
      const mine = at(conventional, i);
      const unit = metalUnit * prevPrices.mineral;
      const offer = at(offerVolume, i);
      return powerMarket({
        homes: at(homeEnergy, i).homes, robots: at(robotEnergy, i),
        robotBuilding: at(robotBuildEnergy, i), infrastructure: at(factoryDeliveries, i).infrastructure,
        productionAt: (u) => at(physicalLoads, i)(u * at(robots, i)).production,
        outputAt: (u, twh) => productionServed(at(industryLoad, i), at(physicalLoads, i)(u * at(robots, i)).scale, twh),
        industryRevenue: receipts - aiBill,
        compute: { twh: at(computeEnergy, i), revenue: at(computeEnergy, i) * computeValue },
        food: { twh: at(syntheticWanted, i) * P.foodKwhPerDollar / 1e9, revenue: at(syntheticWanted, i) * prevPrices.food },
        lithium: { twh: at(liWork, i).twh, revenue: at(liWork, i).quantity * previousLithium },
        primary: { twh: mine.twh, revenue: unit * offer.primary },
        expansion: {
          twh: at(mining, i).runningKwh / 1e9,
          revenue: unit * offer.expansion,
        },
        recycling: { twh: at(recyclingPower, i), revenue: unit * offer.recycling },
        essentialIndustry: at(pop, i) / c.pop * at(industryLoad, i).efficiency * at(productionEnergy0, i) * P.essential.industry,
        essentialHomes: at(pop, i) / c.pop * efficiency * at(homeEnergy0, i) * P.essential.homes,
      });
    });
    const seasons = loadAtFull.map((x, i) => seasonalSupply(x, inputs, i, at(circuits, i),
      at(solar, i), at(cleanCapacity, i), at(storageCoverage, i), at(fossilCapacity, i), P,
      windSurplus(at(inputs, i).windSites, at(windFleet, i).capacity, at(storageCoverage, i), P)));
    const requestedFuel = seasons.map((x) => x.fuel);
    const priorityFuel = seasons.map((x) => x.priority);
    const fuelRun = extractFuels(fuelSystem, requestedFuel, P, priorityFuel);
    const installed = cleanCapacity.map((x, i) => x + at(seasons, i).additional + at(fuelRun.used, i));
    const { energyUse, price: powerBidPrice } = minePower(seasons, fuelRun.used, offerVolume, oreDemand,
      prevPrices.mineral, mining[0]!.operatingPrice, P, dt === 0);
    const recovery = energyUse.map((e) => e.powered.recycling);
    const utilisation = energyUse.map((e) => e.utilisation);
    const scale = each((_, i) => at(nameplateScale, i) * at(energyUse, i).industry *
      lerp(at(climate, i).humanProductivity, 1, at(physicalBefore, i)));
    const syntheticFood = each((_, i) => at(syntheticWanted, i) * at(energyUse, i).powered.food);
    const secondary = each((_, i) => at(miningWanted, i) * at(energyUse, i).powered.expansion);
    const recovered = scrap.map((x, i) => x.available * at(recovery, i));
    const fossilUse = fuelRun.used;
    const emissions = each((c, i) => {
      // Preserve the reported national baseline and adjust the emissions
      // factor as the fuel mix changes. Process emissions are included.
      const carbon = (oil: number, gas: number, coal: number) => 73.3 * oil + 56.1 * gas + 94.6 * coal;
      const initial = at(fuelSystem.basePlants, i);
      const base = carbon(initial.oil, initial.gas, initial.coal);
      const row = at(fuelRun.country, i);
      const intensity = base > 0 ? c.emissionsMt / base : 0.0036 / P.electricEquivalent;
      return intensity * carbon(row.oil.used, row.gas.used, row.coal.used);
    });
    const emissionsGt = total(emissions) / 1000;
    // Hosts are paid for every MWh their farms deliver abroad.
    const exportUse = each((_, i) => at(cleanCapacity, i) > 0 ? at(storageCoverage, i) *
      Math.min(1, at(energyUse, i).total / at(cleanCapacity, i)) : 0);

    // ── 2. AI: the world's compute goes to whoever values it most ─────────
    const physical = each((_, i) => physicalMix(i, at(utilisation, i)));
    const physicalWork = each((_, i) => at(physical, i).effective / at(makers0, i));
    const produce = (i: number, aiWorkers: number, tasks: number) => {
      const c = inputs[i] as CountryInput;
      const thinking = combineTasks(aiWorkers, at(thinkers, i), tasks);
      const work = combineWork(thinking.effective / at(thinkers0, i), at(physicalWork, i), at(payrollWeight, i), P.taskSubstitution);
      return { thinking, work, output: at(scale, i) * Math.pow(work.total, 1 - a) };
    };
    const curves = (tasks: number[]) => each((c, i) => demandCurve(
      at(thinkers, i), at(thinkers0, i), at(physicalWork, i), at(scale, i),
      at(payrollWeight, i), P.taskSubstitution, a, at(tasks, i), at(importCost, i),
    ));
    const nextCurves = curves(thinkingTasksNext);
    const computeRunning = each((_, i) => at(computeEnergy, i) / P.computeTwhPerGw * at(energyUse, i).powered.compute);
    const activeCompute = total(computeRunning);
    const aiSupply = (activeCompute * 1e6) / kwPerAiWorker;
    const { price: aiPrice, workers: aiWorkers } = clearCompute(curves(thinkingTasks), aiSupply);
    const aiRevenue = aiPrice * total(aiWorkers);
    const hostShare = each((_, i) => (activeCompute > 0 ? at(computeRunning, i) / activeCompute : 0));
    const aiIncome = each((c, i) => aiRevenue * ((1 - ipShare) * at(hostShare, i) + ipShare * c.aiModelShare));

    // ── 3. Production ─────────────────────────────────────────────────────
    const made = each((_, i) => produce(i, at(aiWorkers, i), at(thinkingTasks, i)));
    const output = each((_, i) => at(made, i).output);
    const aiCost = each((_, i) => aiPrice * at(importCost, i) * at(aiWorkers, i));
    // Value a firm block against domestic production after paying for
    // compute. Idle installations cannot earn a second share of output
    // already supporting the occupied part of the same fleet.
    const valuePerTwh = each((_, i) => (at(output, i) - at(aiCost, i)) /
      Math.max(at(energyUse, i).total, at(variableCapacity, i)));
    const activeSites = localLeases.map((s, i) => s.opening(at(valuePerTwh, i)));
    const { royalties, links, rents: lineRents } = network.settle(exportUse, P, seasons.map((x) => x.sales), valuePerTwh);
    // Electricity site leases are a cost of the whole production chain.
    // Once the externally priced compute service is settled, workers,
    // robots and physical capital divide the remaining value added.
    const currentLeases = each((_, i) => {
      const current = at(activeSites, i), line = at(lineRents, i);
      return siteAccount(current, { roofs: 0, solar: 0, wind: 0, offshore: 0 }, line.hosted, line.imported, line.remote, at(valuePerTwh, i));
    });
    const retained = each((_, i) => 1 - at(currentLeases, i).paid / (at(output, i) - at(aiCost, i)));
    const thinkingPay = each((_, i) => (1 - a) * at(output, i) * (made[i] as (typeof made)[number]).work.thinkingShare);
    const physicalPay = each((_, i) => ((1 - a) * at(output, i) - at(thinkingPay, i)) * at(retained, i));
    const robotPay = each((_, i) => at(physicalPay, i) * at(physical, i).machineShare);
    const payThinking = each((_, i) => Math.max(0, at(thinkingPay, i) - at(aiCost, i)) * at(retained, i) / at(officePeople, i));
    const payPhysical = each((_, i) => (at(physicalPay, i) - at(robotPay, i)) / at(physicalPeople, i));
    const wages = each((_, i) => at(payThinking, i) * at(officePeople, i) + at(payPhysical, i) * at(physicalPeople, i));
    const employeeGross = each((c, i) => employeeEarnings(c, at(thinkerShare, i), at(payThinking, i) * at(jobs, i).officeSchedule,
      at(payPhysical, i) * at(jobs, i).physicalSchedule, countries[c.iso3]![0]?.payPhysical ?? at(payPhysical, i), 1));
    const directTax = each((c, i) => payroll(c, at(payBasis, i), at(employeeGross, i),
      at(thinkerShare, i) * at(employed, i), (1 - at(thinkerShare, i)) * at(employed, i),
      at(payThinking, i) * at(officePeople, i), at(payPhysical, i) * at(physicalPeople, i)));
    const displacement = each(
      (c, i) => c.cognitiveShare * (made[i] as (typeof made)[number]).thinking.machineShare + (1 - c.cognitiveShare) * at(physical, i).machineShare,
    );

    // UBI programmes react to this year's displacement
    const blocDisplacement = new Map<string, { pop: number; displaced: number }>();
    for (let i = 0; i < n; i++) {
      const c = inputs[i] as CountryInput;
      programs[i] = stepUbiProgram(programs[i] as UbiProgram, year, at(displacement, i), ubiRule);
      for (const bloc of c.blocs) {
        const b = blocDisplacement.get(bloc) ?? { pop: 0, displaced: 0 };
        b.pop += at(pop, i);
        b.displaced += at(pop, i) * at(displacement, i);
        blocDisplacement.set(bloc, b);
      }
    }
    if (P.toggles.blocPooling) {
      for (const [bloc, b] of blocDisplacement) blocPrograms.set(bloc, stepUbiProgram(blocPrograms.get(bloc) ?? NO_PROGRAM, year, b.displaced / b.pop, ubiRule));
    }
    const pooledBloc = each((c) => (P.toggles.blocPooling ? c.blocs[0] : undefined));
    const payout = each((_, i) => {
      const bloc = pooledBloc[i];
      return ubiPayoutFraction(bloc ? (blocPrograms.get(bloc) as UbiProgram) : (programs[i] as UbiProgram), ubiRule);
    });

    // A prototype at the frontier doesn't work on a farm. Automated
    // capacity depends on machines actually employed, plus local expertise.
    const deployed = each((_, i) =>
      (0.25 * at(made, i).thinking.machineShare + 0.75 * at(physical, i).machineShare) / P.automatableMax);
    // Scarce-goods capacity
    const foodCapacity = each((c, i) => {
      const productivity = at(climate, i).cropYield * (1 + P.foodAutomationGain * at(deployed, i)) *
        Math.sqrt(at(energyUse, i).industry);
      if (measuring && productivity > 0) farmProductivity[i] = productivity;
      return c.base.food * (1 + P.foodTrendGrowth) ** dt * productivity / at(farmProductivity, i);
    });
    const { receipts: fuelReceipts, purchases: fuelCosts, price: fuelPrice } = fuelRun;
    const mineralCapacity = conventional.map((o, i) => o.production * metalUnit * at(energyUse, i).powered.primary);
    const experienceCapacity = each(
      (c, i) => (c.base.experience * (1 + P.experienceAutomationGain * at(deployed, i)) + c.experienceLatent * at(deployed, i)) * Math.pow(1 + P.experienceGrowth, dt),
    );
    // Consumption shifts towards less material-intensive services as real
    // output per person increases. Do not apply that discount to hardware.
    const ordinaryMineralNeed = each((c, i) => {
      const populationScale = at(pop, i) / c.pop;
      const realGrowth = at(output, i) / at(grossOutput0, i) / populationScale;
      return ordinaryScale * mineralPerOutput * at(grossOutput0, i) * populationScale * Math.pow(realGrowth, P.materialOutputElasticity);
    });

    const gridServices = each((_, i) => at(royalties, i) - at(lineRents, i).hosted + at(lineRents, i).imported);
    const capitalProceeds = each((_, i) => a * at(output, i) * at(retained, i) + Math.min(0, at(gridServices, i)));
    const materialBids = each((_, i) => materialBid(at(ordinaryMineralNeed, i), at(capitalProceeds, i) - at(fuelCosts, i)));
    const retirements = books.map((b, i) => retirement(b, P, at(annualWear, i)));
    const depreciationAllowance = retirements.map((b) => b.machines);

    // ── 4. Bid for projects ───────────────────────────────────────────────
    // Size plant against current productive work. An existing paid order
    // counts in the pipeline, but does not work before it is commissioned.
    const crew = each((c, i) => at(made, i).work.total / (at(humanWork, i) / at(startingEmployment, i)));
    const factors = crew.map((x) => timeFactor(x, P));
    const trendFactor = remainingTrend(dt, P.trendHalfLife);
    const structuresPlan = each((c, i) => {
      // The starting capital pipeline reflects observed historical growth.
      // Later builders can observe the change in labor supply to date.
      const working = at(demographics, i);
      const trend = !dt || c.ordinaryGrowth === undefined ? c.growth * trendFactor :
        Math.exp(c.ordinaryGrowth * trendFactor) * at(working, dt).laborForce / at(working, dt - 1).laborForce - 1;
      // Preserve the opening marginal product. For a given output the
      // optimal capital stock is inversely proportional to its user cost.
      const time = leadTime('structures', at(factors, i), P);
      const baseTime = leadTime('structures', P.construction.timeScale, P);
      const cost = (at(hurdle, i) + at(annualWear, i)) * capitalDelay(time, at(hurdle, i));
      const demand = (at(baseHurdle, i) + at(annualWear, i)) * capitalDelay(baseTime, at(baseHurdle, i)) / cost;
      return buildingPlan(at(structures, i), at(pending, i).structures,
        c.capitalStock * at(output, i) / at(grossOutput0, i) * demand, trend, time, P, at(annualWear, i));
    });
    const workshop = each((c, i) => c.manufacturing * Math.pow(at(physicalWork, i), 1 - a) *
      at(scale, i) / at(grossOutput0, i));

    // Guarantee the embodied energy of accepted orders even if every other
    // new project is delayed. Use surviving capacity after retirement,
    // declining fuel supply and cell wear. Basic services take priority.
    const upstream = planFields(fuelSystem, fuelRun, pending, inherited,
      sought, factors, hurdle, importCost.map((x) => priorMarkup * (1 + x) / 2), { ...P, requiredReturn });
    const { thermalRoom } = upstream;
    const powerRoom = each((c, i) => {
      const batteryNeed = (at(variableCapacity, i) + at(loss, i)) * wearFactor * storageRequired;
      const renewable = batteryNeed > 0 ? at(variableCapacity, i) * wearFactor *
        Math.min(1, at(storage, i) * (1 - P.storage.wear) / batteryNeed) : 0;
      const sure = renewable + survivingHeat * at(geothermal, i) + wearFactor * (at(existingClean, i) + at(fusion, i)) + at(upstream.firm, i);
      const basic = at(pop, i) / c.pop * efficiency * (at(homeEnergy0, i) * P.essential.homes + at(productionEnergy0, i) * P.essential.industry * at(retrofit, i).intensity);
      return Math.max(0, sure - basic);
    });
    // Prior commitments, including projects still being built, retain
    // their sites after this year's retirements. The remaining area can
    // host local panels, export farms, fusion plants or new receiving terminals.
    const committed = each((c, i) => {
      const q = at(pending, i);
      const roofs = at(localLeases, i).reservedRoofs(wearFactor);
      const local = Math.max(0, wearFactor * at(solar, i) + q.solar - roofs);
      const farms = local + at(hosted, i) * wearFactor + at(plannedExports, i);
      const lines = (at(transmitted, i) + at(loss, i)) * wearFactor + q.transmitted + at(plannedLoss, i);
      const capital = at(structures, i) * (1 - at(annualWear, i)) + q.structures;
      const years = at(renewals, i) + renewalYears(q.structures, at(structures, i), at(annualWear, i));
      return district(c, capital, years, farmArea(c, farms), terminalArea(lines, P), P, wearFactor * at(fusion, i) + q.fusion);
    });
    const grid: GridState[] = each((c, i) => {
      const q = at(pending, i);
      return {
        plots: openPlots(c, at(committed, i), P),
        roofs: at(localLeases, i).reservedRoofs(wearFactor),
        solar: at(solar, i) * wearFactor + q.solar, wind: at(wind, i) * wearFactor + q.wind + q.offshore,
        thermal: at(fuelRun.country, i).gas.plant * wearFactor + q.thermal + at(inherited, i).thermal,
        coalPlant: at(fuelRun.country, i).coal.plant * wearFactor + q.coalPlant + at(inherited, i).coalPlant, fusion: at(fusion, i) * wearFactor + q.fusion,
        geothermal: survivingHeat * at(geothermal, i) + q.geothermal,
        hosted: at(hosted, i) * wearFactor + at(plannedExports, i),
        remoteSource: at(remoteSource, i) * wearFactor + at(plannedRemote, i),
        transmitted: at(transmitted, i) * wearFactor + q.transmitted, storage: at(storage, i) * (1 - P.storage.wear) + q.storage,
      };
    });
    const lithiumLots = each((c, i) => {
      const field = at(lithiumStocks, i), run = at(liWork, i), power = at(energyUse, i).powered.lithium;
      const extracted = run.quantity * power;
      const recycled = recycle(field, P);
      const residents = at(pop, i) / c.pop;
      const growth = at(output, i) / at(grossOutput0, i) / residents;
      const wanted = initialLi.ordinary[i]! * P.lithium.competing * residents * Math.pow(growth, P.materialOutputElasticity);
      return { extracted, recycled, wanted, miningTwh: run.twh * power,
        primary: extracted + field.primaryStock, reclaimed: recycled + field.recoveredStock };
    });
    const feedstock = batteryAvailability(lithiumLots);
    const basePack = packInputs(storageCost, P);
    const expectedCells = cellQuotes(equipmentEstimates);
    const pack = priceCollectors(basePack, expectedCells, metalUnit, design.intensity, P);
    const prefersSodium = previousLithium > pack.switchPrice || pack.relative < 0;
    const chemicalQuote = prefersSodium ? pack.alternate : previousLithium * P.lithium.tonnesPerGwh / 1e6;
    const localCost = importCost.map((x) => 0.5 + 0.5 * x);
    const savedFuel = replacementDemand(fuelSystem, fuelRun, dt, P);
    const premiumsAt = (prices: number[]) => byAsset(prices.map((x, k) => (x - 1) * metalUnit * (k < scalableKinds.length ? design.intensity : 1)));
    const mineralPremium = premiumsAt(equipmentEstimates);
    if (prefersSodium) mineralPremium.storage = (expectedCells.sodium - 1) * metalUnit * design.intensity;
    const menuPremium = byAsset(materialKinds.map((k, j) => mineralPremium[k] + (j < scalableKinds.length ? priorMarkup * assemblyCharge : 0)));
    const spareSites = inputs.flatMap((c, i) => powerSites(c, at(grid, i)));
    const drilling = drillingCost(drilledGw, P);
    const openings = turbines.map((s) => s.offers(P.energyWear));
    const activity = each((c, i) => at(output, i) / c.landKm2 / referenceActivity);
    const menus = (terms: SiteTerms[]) => each((c, i) => generationMenu(c, at(grid, i), {
      time: at(factors, i), hostTimes: factors,
      panel: panelCost, wind: windCost, cell: pack.assembly + chemicalQuote / (at(localCost, i) * priorMarkup), fusion: fusionCostPerWatt, fuel: upstream.offered.gas, coal: upstream.offered.coal,
      metalPremium: menuPremium, workshop: priorMarkup, imports: at(importCost, i), charge: at(hurdle, i),
    }, at(fusionOn, i), P, at(routes, i), spareSites, at(heat, i), drilling, at(openings, i),
      { local: at(terms, i), all: terms }));
    const survivingRobots = each((_, i) => (1 - P.depreciation.robots) * at(robots, i) + at(pending, i).robots);
    const survivingCompute = each((_, i) => (1 - P.depreciation.compute) * at(compute, i) + at(pending, i).compute);
    // National bids reserve funds for a whole working project, including
    // new power to run it. Budget estimates do not create cash. Actual
    // settlement at current prices is below, with unfunded bids cancelled.
    const trendSaving = each((_, i) => {
      const rate = at(grossSavingRate, i);
      return lerp(rate, Math.max(P.machineSavingsRate, rate), at(machineShare, i));
    });
    const credit = each((c, i) => {
      const previous = histories[i]!.at(-1);
      // A mineral exporter can invest the proceeds from last year's
      // sales. General output alone misses much of its taxable income.
      const gross = previous ? Math.max(at(output, i), previous.gni + at(output, i) - previous.grossGeneralOutput) : c.gdp;
      const share = previous?.windfall.rate ?? at(trendSaving, i);
      return fundingEstimate(at(foreignBids, i), gross, share, previous);
    });
    const processingMetal = (q: Quantities, i: number) => processingCapital(q, at(grade, i), P) * P.processPlant.metal;
    const machineCost = (q: Quantities, i: number) => ({
      robots: q.robots * (standardRobot * at(importCost, i) + P.robotMetal * assemblyCharge),
      compute: q.compute * (computeCost * (0.3 + 0.7 * at(importCost, i)) + 1e6 * P.computeMetalPerKw * assemblyCharge),
      processing: at(localCost, i) * processingCapital(q, at(grade, i), P) + processingMetal(q, i) * assemblyCharge,
    });
    const machineMetal = (q: Quantities, i: number) =>
      q.robots * P.robotMetal + q.compute * P.computeMetalPerKw * 1e6 + processingMetal(q, i);
    const machineBid = (q: Quantities, i: number) => priorMarkup * total(Object.values(machineCost(q, i))) +
      mineralPremium.robots * q.robots * P.robotMetal + mineralPremium.compute * q.compute * P.computeMetalPerKw * 1e6 +
      mineralPremium.mines * processingMetal(q, i);
    const upgrades = retrofit.map(({ curve, price }, i) => {
      const unit = emptyProjects();
      unit.retrofit = 1;
      const carry = capitalDelay(leadTime('retrofit', at(factors, i), P), at(hurdle, i));
      return curve.bid(at(retrofits, i), at(pending, i).retrofit, price, efficiency, machineBid(unit, i) * carry, at(hurdle, i));
    });
    const availableGrid = grid.map((g, i) => wearFactor * at(existingClean, i) + at(inherited, i).clean + g.solar + g.wind + g.transmitted + g.fusion + g.geothermal + at(upstream.planned, i));
    const pricePerGw = priorMarkup * chipCostAtOne + mineralPremium.compute * 1e6 * P.computeMetalPerKw;
    const installedAi = total(survivingCompute) * 1e6 / kwNext;
    const valueNextAi = installedAi > 0 ? clearCompute(nextCurves, installedAi).price :
      Math.max(...nextCurves.map((x) => x.maxPrice));

    // A customer can leave the connection unbuilt. Value the average kWh
    // across the customer's whole load, including motors, computing and
    // fabrication. The cost of buying out a particular industrial shift
    // below still uses its narrower production margin.
    const powerBid = valuePerTwh.map((x) => x / 1e9);
    const powerValue = each((_, i) => at(output, i) / Math.max(1, at(energyUse, i).demand.production * 1e9));
    const outlook: FoodOutlook = {
      ...foodForecast, harvest: total(foodCapacity) * (1 + P.foodTrendGrowth),
      committed: total(syntheticFood) * (1 - P.processing.wear) + total(pending.map(q => q.food)),
    };
    const plantQuote = each((_, i) => machineBid({ ...emptyProjects(), food: 1 }, i));
    const procurement = (energyQuote: ConnectionPrice[], energySources: ReturnType<typeof menus>) => {
      const firmPrice = energyQuote.map((q) => Math.max(0, q.yearly));
      const lead = (kind: 'robots' | 'compute' | 'food' | 'lithium', i: number) => {
        const gridLead = at(energyQuote, i).years ?? leadTime(at(energyQuote, i).key, at(factors, i), P);
        return Math.max(leadTime(kind, at(factors, i), P), gridLead);
      };
      // Buyers price an order at its expected delivery date. A new task
      // can activate the existing fleet too, so count those motors and the
      // extra production they enable before promising power to a new one.
      const throughput = each((c, i) => {
        const delay = lead('robots', i);
        // A connection must remain useful over the life of a machine.
        // The discounted mean age follows from survival and the local
        // hurdle rate. The forecast commits no future tax or income.
        const meanAge = (1 - P.depreciation.robots) / (at(hurdle, i) + P.depreciation.robots);
        const tasks = capability('physical', year + delay + meanAge, c.readiness, P);
        const work = robotPerformance(year + delay + meanAge, P);
        const capital = at(committed, i).productive;
        const scale = at(productivity, i) * Math.pow(capital / c.capitalStock, a);
        const load = physicalLoad(at(industryLoad, i), scale, at(makers, i), at(makers0, i), tasks, work, P);
        const stock = at(survivingRobots, i);
        const baseline = load(stock);
        return { work, now: baseline.total, perRobot: baseline.marginal,
          unserved: baseline.total - load(Math.min(stock, at(robots, i) * at(utilisation, i))).total,
          extra: (q: number) => load(stock + q).total - baseline.total };
      });
      // The same CES marginal product used for AI rentals also values
      // physical workers. Capital replaces a task only when its work pays.
      const robotCapital = each((_, i) =>
        (priorMarkup * (standardRobot * at(importCost, i) + assemblyCharge * P.robotMetal) + mineralPremium.robots * P.robotMetal) *
        ((at(hurdle, i) + P.depreciation.robots) * capitalDelay(lead('robots', i), at(hurdle, i)) -
          P.depreciation.robots * at(machineRate, i)));
      const robotBids = each((_, i) => {
        // Buyers will underwrite tasks a prototype can already perform.
        // Higher capability before delivery still enters their power bill.
        const tasks = at(physicalTasks, i);
        const work = at(throughput, i).work;
        const net = 1 - at(machineRate, i);
        if (tasks <= 0 || net <= 0) return { order: 0, first: 0, cost: at(robotCapital, i) };
        const curve = demandCurve(at(makers, i), at(makers0, i), at(made, i).thinking.effective / at(thinkers0, i),
          at(scale, i) * at(retained, i), 1 - at(payrollWeight, i), P.taskSubstitution, a, tasks, 1);
        const annualCost = at(robotCapital, i)
          + at(throughput, i).perRobot * 1e9 * at(firmPrice, i);
        const fleet = at(survivingRobots, i);
        const quantityAtPremium = (extra: number) =>
          Math.max(0, curve.demand((annualCost + extra) / (work * net)).workers / work - fleet);
        return { order: quantityAtPremium(0), quantityAtPremium,
          first: work * net * curve.marginal(fleet * work), cost: annualCost };
      });
      const robotWant = robotBids.map((x) => x.order);

      // Compute is sold globally. Include the price of powering a new
      // facility, the model owner's license, and any market-power premium.
      // When grids are full, a data centre can lease an existing industrial
      // connection. Its bid must cover the value of the work it displaces.
      const contestedPrice = each((_, i) => {
        const use = at(energyUse, i);
        const variable = use.demand.production + use.demand.compute + use.demand.robots;
        const unused = Math.max(0, at(installed, i) - use.total);
        const cost = at(output, i) * (1 - a) / (Math.max(1e-9, variable) * 1e9);
        const contested = use.unserved / Math.max(1e-9, use.unserved + unused + variable);
        return at(firmPrice, i) + cost * contested;
      });
      const computeCharge = each((_, i) => (at(hurdle, i) + P.depreciation.compute) *
        capitalDelay(lead('compute', i), at(hurdle, i)));
      const computeAppeal = each((c, i) => {
        const capital = at(computeCharge, i);
        const cost = computeCost * capital * at(importCost, i) + at(contestedPrice, i) * P.computeTwhPerGw * 1e9;
        return at(output, i) * c.readiness * (1 - at(machineRate, i)) / cost;
      });
      const hosting = total(computeAppeal);
      const computeMix = computeAppeal.map((x) => hosting > 0 ? x / hosting : 0);
      const computePowerPrice = total(each((_, i) => at(computeMix, i) * at(contestedPrice, i)));
      const computeYearly = pricePerGw * total(each((_, i) => at(computeMix, i) * at(computeCharge, i))) + P.computeTwhPerGw * 1e9 * computePowerPrice;
      const breakEven = computeYearly * kwNext / 1e6 / (1 - ipShare) * (P.toggles.aiPremium ? 1 + P.aiPricePremium : 1);
      const computeTarget = total(nextCurves.map((c) => c.demand(breakEven).workers)) * kwNext / 1e6;
      const computeGrowth = Math.max(0, computeTarget - total(survivingCompute));
      const computeWant = computeMix.map((f) => f * computeGrowth);

      // Forward orders see measured reserves, equipment already funded
      // and the electricity price offered to this particular operation.
      const unitLi = { ...emptyProjects(), lithium: 1 };
      const lithium = lithiumProjects(each((c, i) => ({
        deposit: c.lithium, opening: at(lithiumStocks, i), pending: at(pending, i).lithium + at(mineStarts, i).committed,
        mined: at(lithiumLots, i).extracted, price: machineBid(unitLi, i) * capitalDelay(lead('lithium', i), at(hurdle, i)),
        powerPerKwh: at(contestedPrice, i), hurdle: at(hurdle, i),
      })), feedstock.competing, previousCells / P.lithium.tonnesPerGwh, feedstock.recycled, pack, P);
      const foodOffers = foodProjects(outlook, each((_, i) => {
        const rate = at(hurdle, i);
        const price = at(plantQuote, i);
        return {
          equipment: price * (P.processing.wear + rate) * capitalDelay(lead('food', i), rate),
          power: at(contestedPrice, i) * P.foodKwhPerDollar,
          affordable: at(credit, i) / (price + at(energyQuote, i).purchase * P.foodKwhPerDollar * P.energyMargin),
        };
      }), P.toggles.energyToCalories);
      const requested = each((c, i) => {
        const q = emptyProjects();
        q.robots = at(robotWant, i);
        q.compute = at(computeWant, i);
        q.food = at(foodOffers, i).order;
        q.mines = at(mining, i).order;
        q.lithium = at(lithium, i).order;
        q.retrofit = at(upgrades, i).order;
        for (const k of fuels) q[k] = at(upstream.proposals, i)[k].order;
        return q;
      });
      const incremental = (q: Equipment, i: number, fraction = 1) => at(throughput, i).extra(q.robots * fraction)
        + fraction * (q.lithium * at(lithium, i).twh + q.compute * P.computeTwhPerGw + (q.food * P.foodKwhPerDollar + q.mines * at(mining, i).orderKwh) / 1e9);
      const coreLoad = each((_, i) => at(homeEnergy, i).homes + at(throughput, i).now
        + at(survivingCompute, i) * P.computeTwhPerGw
        + at(conventional, i).twh + at(recyclingPower, i) + at(liWork, i).twh
        + (at(mining, i).runningKwh + at(mining, i).pendingKwh + at(syntheticWanted, i) * P.foodKwhPerDollar) / 1e9
        + incremental({ ...at(pending, i), robots: 0, compute: 0, lithium: 0, mines: 0 }, i) + at(lithium, i).pendingTwh
        + at(factoryDeliveries, i).robots + at(factoryDeliveries, i).infrastructure);
      const generation = energyQuote.map(x => x.purchase * P.energyMargin);
      const projects = each((_, i): Valuations => {
        const quote = at(generation, i) * 1e9;
        const price = (key: keyof Equipment, first: number, cost: number, twh: number) => {
          const unit = emptyProjects();
          unit[key] = 1;
          return { first, cost, twh, cash: machineBid(unit, i) + twh * quote };
        };
        const robot = at(robotBids, i), leg = at(throughput, i);
        const robotTwh = robot.order > 0 ? leg.extra(robot.order) / robot.order : leg.perRobot;
        const mine = at(mining, i);
        const chip = (1 - ipShare) * 1e6 / kwNext;
        return {
          ...perFuel((k) => {
            const field = at(upstream.proposals, i)[k];
            return price(k, field.first, field.cost, 0);
          }),
          retrofit: price('retrofit', at(upgrades, i).first, at(upgrades, i).cost, 0),
          robots: { ...price('robots', robot.first, robot.cost, robotTwh || leg.perRobot),
            ...(robot.quantityAtPremium ? { quantityAtPremium: robot.quantityAtPremium } : {}) },
          compute: price('compute', valueNextAi * chip, breakEven * chip, P.computeTwhPerGw),
          lithium: price('lithium', at(lithium, i).first, at(lithium, i).cost, at(lithium, i).twh),
          mines: { ...price('mines', mine.forward * metalUnit, mine.marginalCost * metalUnit, mine.orderKwh / 1e9),
            quantityAtPremium: extra => mine.quantityAtPremium(extra / metalUnit) },
          food: price('food', at(foodOffers, i).first, at(foodOffers, i).equipment + at(foodOffers, i).power, P.foodKwhPerDollar / 1e9),
        };
      });
      const growthNeed: number[] = [];
      const retirementNeed: number[] = [];
      const proposals = each((_, i) => {
        const order = at(requested, i);
        const values = at(projects, i);
        // Smaller awards cover the most productive uses first. Estimate
        // electricity for this actual batch at every budget trial. Scaling
        // down the average load of the full proposal would underprice it.
        const unit = machineBid({ ...emptyProjects(), robots: 1 }, i);
        const running = at(throughput, i);
        const connection = at(generation, i) * 1e9;
        const upfront = (x: Equipment) => x.robots * unit + running.extra(x.robots) * connection + x.compute * values.compute.cash +
          x.lithium * values.lithium.cash + x.retrofit * values.retrofit.cash + x.mines * values.mines.cash + x.food * values.food.cash +
          x.oil * values.oil.cash + x.gas * values.gas.cash + x.coal * values.coal.cash;
        const feasible = allocateProjects(order, values, 'cash', at(credit, i), upfront);
        const q = { ...order, ...feasible };
        const futureLoad = at(coreLoad, i) + incremental(q, i);
        const margin = (P.energyMargin - 1) * Math.max(0, futureLoad - inputs[i]!.energyTwh);
        const needed = Math.max(0, futureLoad + margin - at(availableGrid, i));
        growthNeed.push(needed);
        retirementNeed.push(Math.max(0, Math.min(at(fossilUse, i), at(grid, i).thermal + at(grid, i).coalPlant + at(fuelRun.country, i).oil.plant * wearFactor) - needed));
        return q;
      });
      const award = siteGrid(inputs, energySources, grid, proposals, growthNeed, retirementNeed, thermalRoom, savedFuel, powerBid);
      return { robotWant, foodOffers, award, growthNeed, proposals, throughput, incremental, coreLoad, robotCapital, lithium, values: projects, generation };
    };
    const startingMenu = menus(siteMarket(inputs, grid, openings, P, activity));
    const enquiry = procurement(startingMenu.map((menu) => menu[0]!), startingMenu);
    // Price the entire block being sought. The second round can switch
    // locations or technologies. Only paid orders eventually sign leases.
    const expectedTerms = siteMarket(inputs, grid, openings, P, activity, {
      solar: enquiry.proposals, lines: enquiry.award.lines, links: enquiry.award.links, turbines: enquiry.award.turbines,
    });
    // Replacement machines can reuse connections released by retiring
    // stock. Quote the plant price first, then price the remaining gap
    // against the marginal industrial customer in the power auction.
    const { robotWant, foodOffers, award, proposals, throughput, incremental, coreLoad, robotCapital, lithium, values, growthNeed, generation } =
      procurement(enquiry.award.prices, menus(expectedTerms));
    const market = award.prices.map((q, i) => connectionValue(q, at(growthNeed, i), at(award.forGrowth, i),
      at(powerValue, i)));
    const { forGrowth, desiredGrid, lines } = award;
    sought = {
      oil: 0,
      gas: Math.max(0, award.fuelRequests.gas - total(proposals.map((q) => q.thermal))),
      coal: Math.max(0, award.fuelRequests.coal - total(proposals.map((q) => q.coalPlant))),
    };
    const replacement = each((_, i) => {
      const g = at(grid, i);
      return Math.max(0, (g.solar + g.wind + g.transmitted + at(loss, i) * wearFactor + at(plannedLoss, i)) * storageRequired - g.storage);
    });
    const costsOf = (q: Quantities, i: number) => {
      const hardware = machineCost(q, i);
      const power = at(award.capital, i) * 1e9;
      // Site bids included the expected chemistry cost for the paired
      // storage. The chemical itself clears separately on paid quantities.
      const storageCharge = 1e6 * (pack.assembly * at(localCost, i) * at(replacement, i) -
        (q.storage - at(replacement, i)) * chemicalQuote / priorMarkup);
      const gridMetal = metalContent(inputs[i]!, P, q, at(grade, i), at(lines, i)) - machineMetal(q, i);
      return { ...hardware, energy: power + storageCharge + gridMetal * assemblyCharge };
    };

    // Metal offered this year comes from operating extraction and actual
    // retirements. Higher prices attract orders for future capacity.
    const offers = metalOffers(inputs, mineralCapacity.map((x) => x / metalUnit), secondary, scrap, recovery, legacyMix, activeMix);
    const metalSales = total(offers.available) * metalUnit;
    const fuelGain = fuelRun.country.map((x) => fuelWindfall(x, benchmark.fuel, fuelSystem.prices));
    const depot = warehouse(offers, storedMetals, benchmark.metals, P.metalStockDays);
    const grossMetal = depot.gross.available.map((q) => q * metalUnit);

    const metalFactor = metalUnit * design.intensity;
    const sparePower = each((_, i) => {
      const load = at(energyUse, i);
      const running = load.wanted - load.demand.robotBuilding - load.demand.infrastructure;
      return Math.min(at(powerRoom, i), Math.max(0, wearFactor * at(installed, i) - running));
    });
    const sites = each((_, i) => ({
      output: at(workshop, i), availableTwh: at(powerRoom, i), unusedTwh: at(sparePower, i),
      opportunityCost: at(output, i) * (1 - a),
    }));

    // Indicative and binding quotes use identical prices and capacity
    // curves. Only purchases from the latter enter anyone's accounts.
    const bidsFor = (proposals: Quantities[]) => {
      const costs = proposals.map(costsOf);
      const bidFraction = costs.map((bill, i) => {
        const ask = priorMarkup * total(Object.values(bill)) + chemicalQuote * 1e6 * at(proposals, i).storage +
          invoice(componentMetal(inputs[i]!, P, at(proposals, i), at(grade, i), at(lines, i)), mineralPremium);
        return ask > 0 ? Math.min(1, at(credit, i) / ask) : 1;
      });
      const bids = proposals.map((q, i) => scaleOrder(q, at(bidFraction, i)));
      const spendBids = total(costs.map((bill, i) => total(Object.values(bill)) * at(bidFraction, i)));
      const requestedTwh = total(each((c, i) => equipmentEnergy(c, P, at(bids, i), at(grade, i), design, at(lines, i)).total));
      const { auction, shares: makerShares } = clearWorkshops(spendBids, requestedTwh, sites, P.construction.entryElasticity, priorMarkup);
      const quote = auction.multiplier;
      const plans = bids.map((q) => scaleOrder(q, auction.volume));
      const planCost = costs.map((cost, i) => {
        const f = at(bidFraction, i) * auction.volume * quote;
        return { structures: at(structuresPlan, i), robots: cost.robots * f,
          compute: cost.compute * f, processing: cost.processing * f, energy: cost.energy * f };
      });
      const machinesPlan = planCost.map((plan) => plan.robots + plan.compute + plan.energy + plan.processing);
      // At the calibration date current manufacturing income is already
      // included in measured output and taxes.
      const premium = dt > 0 ? (quote - 1) / quote : 0;
      const chipRentsPerOrder = planCost.map((plan) => premium * plan.compute);
      const workshopRentsPerOrder = planCost.map((plan, i) => premium * (at(machinesPlan, i) - plan.compute));
      const bills = each((c, i) => componentMetal(c, P, at(plans, i), at(grade, i), at(lines, i)));
      const hardwareMinerals = bills.map((q) => metalUnit * metalTotal(q, design.intensity));
      const expectedBids = each((_, i) => at(machinesPlan, i) + at(plans, i).storage * chemicalQuote * 1e6);
      const machineBidCeiling = bills.map((q, i) => at(expectedBids, i) + invoice(q, mineralPremium));
      return { auction, quote, bids, plans, bidFraction, planCost, machinesPlan, makerShares, bills, hardwareMinerals,
        expectedBids, machineBidCeiling, workshopRentsPerOrder, chipRentsPerOrder };
    };
    proposals.forEach((q, i) => {
      q.storage = at(replacement, i) + storageRequired * (q.solar + q.wind + q.offshore + q.transmitted * at(lines, i).sent);
    });
    // Before reserving electricity, price the uncurtailed proposals in
    // today's workshops and the available metal stock. Buyers know the
    // previous relative prices, the available tonnage and their credit
    // lines, but not final incomes, alloy choices or the loans they win.
    const offer = bidsFor(proposals);
    const unit = materialKinds.map((_, j) => unitCost(recipes[j]!, componentPrices, P.metalMix.substitution));
    const priorRates = byAsset(unit);
    if (prefersSodium) priorRates.storage = unitCost(recipes.at(-1)!, componentPrices, P.metalMix.substitution);
    const hardware = offer.bills.map((q, i) => offer.hardwareMinerals[i]! > 0 ?
      metalUnit * invoice(q, priorRates, design.intensity) / offer.hardwareMinerals[i]! : 1);
    const estimate = !dt ? 1 : clearMetal({
      ordinary: materialBids, tonnesAtReferencePrices: offer.hardwareMinerals, hardware,
      buildings: structuresPlan, bids: offer.machineBidCeiling, fabrication: offer.expectedBids,
      supply: metalSales, elasticity: P.demandElasticity.mineral,
      warehouses: { gross: grossMetal, strike: depot.strike, relative: componentPrices },
    }, credit, powerBidPrice);
    const forecast = each((_, i) => {
      const expected = settleOrder(offer.expectedBids[i]!, offer.hardwareMinerals[i]!, structuresPlan[i]!,
        offer.machineBidCeiling[i]!, estimate * hardware[i]!);
      const invest = expected.cost > 0 ? Math.min(1, credit[i]! / expected.cost) : 1;
      const ask = machineBid(proposals[i]!, i) + award.purchase[i]! * 1e9;
      const creditOnly = ask > 0 ? Math.min(1, credit[i]! / ask) : 1;
      const fill = offer.bidFraction[i]! * offer.auction.volume * expected.fraction * invest;
      const requested = gridOutput(proposals[i]!);
      return { fill, grid: { requested, creditOnly: requested * creditOnly, expected: requested * fill } };
    });
    const tenderCapacity = (all: Quantities[]) => total(all.map((q, i) => at(mining, i).capacity(q.mines)));
    const affordableMines = tenderCapacity(proposals);
    const priority = proposals.map(noPower);
    const affordableRobots = proposals.map(q => q.robots);
    proposals.forEach((q, i) => {
      // Clear any existing power deficit first. New projects and their
      // power contracts scale together when finance or factories are tight.
      const load = incremental(q, i);
      const surplus = at(availableGrid, i) - at(coreLoad, i);
      const supply = Math.min(at(forGrowth, i), gridOutput(q));
      const expectedFill = forecast[i]!.fill;
      const room = surplus + supply * expectedFill;
      const supported = allocateProjects(q, at(values, i), 'twh', room, (x) => incremental(x, i, expectedFill));
      const existing = at(energyUse, i).demand;
      const basicIndustry = at(productionEnergy0, i) * at(pop, i) / inputs[i]!.pop * at(industryLoad, i).efficiency * P.essential.industry;
      const exchangeable = Math.max(0, existing.production - basicIndustry);
      const full = { ...q };
      for (const key of productive) q[key] = supported[key];
      if (exchangeable > 0 && load > 0 && productive.some((k) => q[k] < full[k]) && at(utilisation, i) > 0) {
        const hours = at(utilisation, i), powered = at(energyUse, i).powered;
        const net = 1 - at(machineRate, i);
        const fleet = at(physical, i), load = at(throughput, i);
        const value = at(physicalPay, i) * fleet.marginal / fleet.effective * load.work * net;
        const revenue = aiPrice * (1 - ipShare) * 1e6 / kwNext * net;
        const chipCost = pricePerGw * ((P.depreciation.compute + at(hurdle, i)) *
          capitalDelay(leadTime('compute', at(factors, i), P), at(hurdle, i)) - P.depreciation.compute * at(machineRate, i));
        const repay = (k: 'food' | 'lithium' | 'mines') => (P.processing.wear + at(hurdle, i)) *
          capitalDelay(leadTime(k, at(factors, i), P), at(hurdle, i));
        const extraction = at(mining, i).orderKwh;
        // A more expensive connection first brings existing idle units
        // online. A new owner cannot outbid an identical sunk asset at
        // the same location just by submitting another order.
        const idle = {
          robots: load.unserved,
          compute: Math.max(0, at(survivingCompute, i) * P.computeTwhPerGw - existing.compute),
          lithium: at(liWork, i).twh * (1 - powered.lithium) + at(lithium, i).pendingTwh,
          mines: Math.max(0, (at(mining, i).runningKwh * (1 - powered.expansion) + at(mining, i).pendingKwh) / 1e9),
          food: Math.max(0, (at(syntheticWanted, i) * (1 - powered.food) + at(pending, i).food) * P.foodKwhPerDollar / 1e9),
        };
        const robotBase = load.extra(q.robots);
        const lithiumBid = at(values, i).lithium;
        // The extra line has to buy out the lost throughput. When an
        // industrial kWh is binding, cutting one kWh costs a proportional
        // amount of output. Counting just its fuel would invite a loop
        // where factories were displaced to supply their own expansion.
        const forgone = at(output, i) / (existing.production * 1e9);
        const trades = leaseConnections(exchangeable, at(award.prices, i).yearly + forgone, forgone, [
          { kind: 'compute', twh: idle.compute + (full.compute - q.compute) * P.computeTwhPerGw,
            value: (revenue - chipCost / powered.compute) / (P.computeTwhPerGw * 1e9) },
          { kind: 'robots', twh: idle.robots + load.extra(full.robots) - robotBase,
            value: (value - at(robotCapital, i) / hours) / (load.perRobot * 1e9) },
          { kind: 'lithium', twh: idle.lithium + (full.lithium - q.lithium) * lithiumBid.twh,
            value: lithiumBid.twh && powered.lithium ? (lithiumBid.first - machineBid({ ...emptyProjects(), lithium: 1 }, i) *
              repay('lithium') / powered.lithium) / (lithiumBid.twh * 1e9) : 0 },
          { kind: 'mines', twh: idle.mines + (full.mines - q.mines) * extraction / 1e9,
            value: (at(mining, i).forward * metalUnit - P.processing.mineCapital * at(grade, i) * repay('mines') / powered.expansion) / extraction },
          { kind: 'food', twh: idle.food + (full.food - q.food) * P.foodKwhPerDollar / 1e9,
            value: powered.food > 0 ? (at(foodOffers, i).first - at(plantQuote, i) * repay('food') / powered.food) / P.foodKwhPerDollar : 0 },
        ]);
        for (const key of ['compute', 'robots', 'food', 'mines', 'lithium'] as const) {
          trades[key] = Math.max(0, trades[key] - idle[key]);
        }
        priority[i] = trades;
        if (trades.robots > 0) q.robots = full.robots * supportedShare((x) => load.extra(full.robots * x), robotBase + trades.robots);
        q.compute += trades.compute / P.computeTwhPerGw;
        if (lithiumBid.twh > 0) q.lithium += trades.lithium / lithiumBid.twh;
        q.mines += trades.mines * 1e9 / extraction;
        q.food += trades.food * 1e9 / P.foodKwhPerDollar;
      }
    });
    const { auction, quote, bids, plans, planCost, machinesPlan, makerShares, bills, hardwareMinerals,
      machineBidCeiling, workshopRentsPerOrder, chipRentsPerOrder } = bidsFor(proposals);
    const metalMarket = {
      ordinary: materialBids, tonnesAtReferencePrices: hardwareMinerals,
      buildings: structuresPlan, bids: machineBidCeiling, elasticity: P.demandElasticity.mineral,
    };

    // ── 5. Markets ────────────────────────────────────────────────────────
    // Solve the current cost of living and transfers together with budgets
    // and prices so that housing and services use actual local expenditure.
    const buildingSupply = each((c, i) => {
      const stock = at(districts, i).productive / c.capitalStock;
      const developedLand = Math.pow(Math.max(1, stock), P.landUnlock * at(physicalBefore, i));
      return Math.pow(stock, 1 - c.landShare) * Math.pow(developedLand, c.landShare);
    });
    const returns = ownership.phase === 'inception' ? undefined : ownership.investors.annual(
      claims, baseValuations.map((v) => Math.min(1, v.pe * v.yield)),
      histories.map((rows) => rows.at(-1)!.stock.shares),
    );
    let currentIndex = [...priceIndex];
    let pooling = each(() => 0);
    const settleEquipment = (credit: number[], pm: number, raw = referenceHardware) => {
      const collectors = cellQuotes(raw);
      const spotPack = priceCollectors(basePack, { lfp: pm * collectors.lfp, sodium: pm * collectors.sodium },
        metalUnit, design.intensity, P);
      const uses = byAsset(raw);
      // Express a whole order in the first design's units until the
      // switch has cleared. At indifference both designs cost the same.
      const metals = bills.map((q) => metalUnit * invoice(q, uses, design.intensity));
      const rate = hardwareMinerals.map((q, i) => pm * metals[i]! - q);
      const volume = (chemical: number) => {
        let gwh = 0;
        for (let i = 0; i < n; i++) {
          const storage = plans[i]!.storage;
          if (!storage || !credit[i]) continue;
          const full = machinesPlan[i]! + storage * chemical * 1e6 + rate[i]!;
          const fraction = full > 0 ? Math.min(full, machineBidCeiling[i]!) / full : 1;
          gwh += storage * credit[i]! * fraction;
        }
        return gwh;
      };
      const cells = clearLithium(feedstock, volume, spotPack, P);
      const delta = metalFactor * (1 - cells.lithiumShare) * (collectors.sodium - collectors.lfp);
      const buyerCost = bills.map((q, i) => hardwareMinerals[i]! > 0
        ? (metals[i]! + delta * q.storage) / hardwareMinerals[i]! : 1);
      const fabrication = each((_, i) => at(machinesPlan, i) + at(plans, i).storage * cells.chemical * 1e6);
      const commitments = each((_, i) => settleOrder(at(fabrication, i), at(hardwareMinerals, i),
        at(structuresPlan, i), at(machineBidCeiling, i), pm * buyerCost[i]!));
      const fund = commitments.map((x, i) => x.fraction * credit[i]!);
      return { cells, fabrication, commitments, fund, buyerCost, spotPack };
    };
    const evaluate = (price: typeof prevPrices, placedNow: number[], credit: number[]) => {
      const pf = price.food;
      const pm = price.mineral;
      const px = price.experience;
      const mineralResponse = Math.pow(pm, 1 - P.demandElasticity.mineral);
      const foodSupply = each((_, i) => at(foodCapacity, i) * Math.pow(pf, P.supplyElasticity.food) + at(syntheticFood, i));
      const experienceSupply = each((_, i) => at(experienceCapacity, i) * Math.pow(px, P.supplyElasticity.experience));
      // Only the benchmark pass infers demand from measured throughput
      // at reference prices. All projected purchases must clear.
      const openingOrders = measuring ? settleEquipment(credit, 1) : undefined;
      if (openingOrders) {
        const equipment = splitBatteries(materialOrders(bills, openingOrders.fund, 1, design.intensity), openingOrders.cells.lithiumShare);
        ordinaryScale = (metalSales - total(equipment) * metalUnit) / total(ordinaryMineralNeed);
        ordinaryMix = ordinaryRecipe(offers.available, recipes, equipment);
        mixShare = equipment.map((q) => q * metalUnit / metalSales);
        if (!(ordinaryScale > 0)) throw new RangeError('2026 hardware would exhaust all measured metal production');
      }
      const ordinaryMineral = measuring ? ordinaryMineralNeed.map((x) => x * ordinaryScale) :
        materialBids.map((bid) => productionMetal(bid, pm, mineralResponse));

      const priceMaterials = (weights: number[]) => priceMix(depot.gross.available, ordinaryMix, recipes, weights,
        P.metalMix.substitution, { level: pm, strike: depot.strike });
      const { rawMix, order } = openingOrders ? { rawMix: priceMaterials(mixShare), order: openingOrders } :
        clearCollectors(mixShare, P.metalMix.substitution, priceMaterials, (raw) => settleEquipment(credit, pm, raw));
      const { cells, fabrication, commitments, fund, buyerCost, spotPack } = order;
      const mix = blendBatteries(rawMix, cells.lithiumShare);
      const normalCosts = replacementCosts(mix.ordinary, mix.recipes, benchmark);
      const mineralSupply = depot.gross.supply.map((row) => value(row, mix.receipts) * metalUnit);
      const secondaryMetal = depot.gross.processing.map((row) => value(row, mix.receipts) * metalUnit);
      const normalReceipts = benchmark.metals.map((q, j) => q * mix.release[j]!);
      const revalued = depot.gross.supply.map((q) => value(q, normalReceipts) * metalUnit);

      // Premiums paid to robot and chip makers on what actually gets funded
      const robotRents = total(each((_, i) => at(fund, i) * at(workshopRentsPerOrder, i)));
      const chipRents = total(each((_, i) => at(fund, i) * at(chipRentsPerOrder, i)));

      const li = lithiumLots.map((x, i) => allocateLithium(x, feedstock, cells, plans[i]!.storage * fund[i]!, P));
      const processingSales = each((_, i) => pf * at(syntheticFood, i) + pm * at(secondaryMetal, i) +
        at(li, i).recoveredSold * cells.price);
      const rents = each((_, i) => P.rentShare.food * pf * (at(foodSupply, i) - at(syntheticFood, i)) +
        at(currentLeases, i).received + P.rentShare.fuel * (at(fuelReceipts, i) + Math.max(0, at(gridServices, i))) +
        P.rentShare.mineral * (pm * (at(mineralSupply, i) - at(secondaryMetal, i)) + at(li, i).primarySold * cells.price));
      const structureIncome = each((_, i) => at(capitalProceeds, i) - at(fuelCosts, i) - pm * at(ordinaryMineral, i) - at(li, i).other * cells.price);
      const operating = each((_, i) => at(structureIncome, i) + at(processingSales, i) - at(retirements, i).business);
      const foreign = !returns ? openingReturns : returns(each((c, i) => {
        const net = at(operating, i);
        const owners = at(robotPay, i) + at(aiIncome, i) + at(makerShares, i) * robotRents + c.chipShare * chipRents;
        const machines = owners - at(depreciationAllowance, i);
        return net - at(businessRate, i) * Math.max(0, net) + machines
          - at(machineRate, i) * Math.max(0, machines) + at(rents, i) * (1 - c.fiscalCapacity * P.tax.resourceRent);
      }));
      const sovereignIncome = foreign.sovereign;
      const income: IncomeBySource[] = [];
      const revenue: RevenueBySource[] = [];
      const gni: number[] = [];
      const consumption: number[] = [];
      const borrowed: number[] = [];
      const windfall: ResourceSaving[] = [];
      const savings: number[] = [];
      const publicSpending: number[] = [];
      const potential: number[] = [];
      for (let i = 0; i < n; i++) {
        const c = inputs[i] as CountryInput;
        const inc: IncomeBySource = {
          human: at(wages, i),
          structures: at(structureIncome, i),
          robots: at(robotPay, i),
          ai: at(aiIncome, i),
          makers: at(makerShares, i) * robotRents + c.chipShare * chipRents,
          food: pf * at(foodSupply, i),
          fuel: at(fuelReceipts, i) + Math.max(0, at(gridServices, i)),
          sites: at(currentLeases, i).received,
          mineral: pm * at(mineralSupply, i) + at(li, i).sales,
          experience: px * at(experienceSupply, i),
          shelter: 0,
          foreign: at(foreign.income, i),
        };
        const exShelter = inc.human + inc.structures + inc.robots + inc.ai + inc.makers + inc.food + inc.fuel + inc.sites + inc.mineral + inc.experience + inc.foreign;
        const natural = at(rents, i);
        const tauO = at(payBasis, i).ordinary;
        const wagesTax = at(directTax, i);
        const rev: RevenueBySource = {
          ordinary: wagesTax.personal + tauO * (inc.human - wagesTax.covered + inc.food + inc.fuel +
            inc.sites + inc.mineral - natural - at(processingSales, i) + inc.experience),
          business: at(businessRate, i) * Math.max(0, at(operating, i)),
          machines: at(machineRate, i) * Math.max(0, inc.robots + inc.ai + inc.makers - at(depreciationAllowance, i)),
          resourceRent: c.fiscalCapacity * P.tax.resourceRent * natural,
          foreignIncome: c.fiscalCapacity * P.tax.foreignIncome * Math.max(0, inc.foreign - at(sovereignIncome, i)),
          sovereignFund: at(sovereignIncome, i),
        };
        const fixedRevenue = rev.ordinary + rev.business + rev.machines + rev.resourceRent + rev.foreignIncome + rev.sovereignFund;

        const h = P.shelterShare;
        const limit = at(limits, i);
        const netLi = at(li, i).sales - at(li, i).purchases;
        const netMetal = netLi + pm * (at(mineralSupply, i) - at(ordinaryMineral, i) - at(buyerCost, i) * at(hardwareMinerals, i) * at(fund, i));
        const normalMetal = (dt && cells.price > 0 ? netLi * previousLithium / cells.price : netLi) + at(revalued, i) - at(ordinaryMineral, i) * normalCosts.ordinary -
          invoice(at(bills, i), normalCosts.equipment, design.intensity) * metalUnit * at(fund, i);
        const plan = resourceSaving(netMetal, normalMetal, at(fuelGain, i),
          exShelter, at(trendSaving, i), P.windfall.saving);
        windfall.push(plan);
        const savingRate = plan.rate;
        let obligations: number;
        if (primaryPerPerson) {
          obligations = at(primaryPerPerson, i) * at(pop, i) * at(currentIndex, i) * at(serviceIndex, i) + limit.interest;
        } else {
          // Reproduce the observed balance at the start without declaring
          // every country balanced by construction.
          const propensity = 1 - at(placedNow, i) * savingRate;
          const openingConsumption = (propensity * exShelter + at(placedNow, i) * at(initialBorrowing, i)) / (1 - propensity * h);
          obligations = fixedRevenue + tauO * h * openingConsumption - c.budgetBalanceShare * c.gdp;
        }
        const allocation = allocateIncome({
          income: exShelter, revenue: fixedRevenue, housingShare: h, ordinaryTax: tauO, obligations,
          borrowingLimit: limit.limit, savingRate, placed: at(placedNow, i), payoutRate: at(payout, i) * P.ubiShareOfSurplus,
          transfer: at(pooling, i),
        });
        const cons = allocation.consumption;
        if (!(cons > 0) || !Number.isFinite(cons)) throw new InfeasibleTrial(`Insufficient consumption in ${c.iso3} for ${year} at metal price ${pm.toPrecision(4)}`);
        inc.shelter = h * cons;
        rev.ordinary += tauO * inc.shelter;
        const y = exShelter + inc.shelter;
        const surplus = Math.max(0, fixedRevenue + tauO * inc.shelter - obligations);
        income.push(inc);
        revenue.push(rev);
        gni.push(y);
        consumption.push(cons);
        borrowed.push(allocation.borrowed);
        savings.push(Math.max(0, y + at(pooling, i) - cons));
        publicSpending.push(obligations);
        potential.push(P.ubiShareOfSurplus * surplus);
      }

      // UBI: each country's own, or one amount per person across a pooling bloc
      const ubiPool = each((_, i) => at(potential, i) * at(payout, i));
      const ubiPotential = [...potential];
      const transfers = each(() => 0);
      if (P.toggles.blocPooling) {
        const blocs = new Map<string, { pop: number; potential: number }>();
        for (let i = 0; i < n; i++) {
          const bloc = pooledBloc[i];
          if (!bloc) continue;
          const b = blocs.get(bloc) ?? { pop: 0, potential: 0 };
          b.pop += at(pop, i);
          b.potential += at(potential, i);
          blocs.set(bloc, b);
        }
        for (let i = 0; i < n; i++) {
          const bloc = pooledBloc[i];
          if (!bloc) continue;
          const b = blocs.get(bloc) as { pop: number; potential: number };
          const share = (b.potential * at(pop, i)) / b.pop;
          ubiPotential[i] = share;
          transfers[i] = (share - at(potential, i)) * at(payout, i);
          ubiPool[i] = share * at(payout, i);
        }
      }

      // Issue final contracts against actual saving only. A high-return
      // destination can attract investment even when every country has
      // more proposals than its own savers could finance.
      const cost = commitments.map((x) => x.cost);
      const domestic = each((_, i) => Math.max(0, at(gni, i) - at(foreign.income, i)));
      const { investment, scarcity, sought } = matchSaving(foreignBids, domestic, cost, savings);
      const wanted = total(sought);
      const financed = each((_, i) => at(cost, i) > 0 ? at(investment, i) / at(cost, i) : 1);
      const fundNow = commitments.map((x, i) => x.fraction * at(financed, i));
      const normalSaving = each((_, i) => {
        const rate = at(windfall, i).rate;
        const retained = at(gni, i) - at(potential, i) * at(payout, i);
        return Math.max(0, rate * retained - at(borrowed, i));
      });
      const spareNormal = each((_, i) => Math.max(0, at(normalSaving, i) - at(cost, i)));
      const lendable = total(spareNormal);
      const lendShare = lendable > 0 ? Math.min(1, wanted / lendable) : 1;
      const placedTarget = each((_, i) => {
        const normal = at(normalSaving, i);
        return normal > 0 ? 1 - at(spareNormal, i) / normal * (1 - lendShare) : 1;
      });

      const realNow = each((_, i) => at(consumption, i) / (at(pop, i) * at(currentIndex, i)));
      const foodBids = each((_, i) => measuring
        ? { factor: at(foodBase, i).farmSpend * at(pop, i), fixed: 1, variable: 0 }
        : foodBid(at(foodBase, i), at(pop, i), at(consumption, i)));
      const foodShares = foodBids.map((bid, i) => foodQuantity(bid, pf) * pf / consumption[i]!);
      const travelWeight = realNow.map((x) => experienceWeight * luxury(x));
      const travelShares = travelWeight.map((w) => w * px ** (1 - P.experienceSubstitution));
      const shares = each((_, i) => budgetShares(at(foodShares, i), at(travelShares, i)));
      const shelterPrices = income.map((inc, i) => shelterBase ? inc.shelter / (at(shelterBase, i) * at(buildingSupply, i)) : 1);
      const costTarget = shares.map((sh, i) => {
        if (!prevShares) return 1;
        const before = at(prevShares, i);
        const dlog =
          0.5 * (sh.food + before.food) * Math.log(pf / prevPrices.food) +
          0.5 * (sh.experience + before.experience) * Math.log(px / prevPrices.experience) +
          P.shelterShare * Math.log(at(shelterPrices, i) / at(prevShelterPrice, i));
        return at(priceIndex, i) * Math.exp(dlog);
      });
      const foodDemand = each((_, i) => (at(consumption, i) * (shares[i] as Shares).food) / pf);
      const experienceDemand = each((_, i) => (at(consumption, i) * (shares[i] as Shares).experience) / px);
      const hardwareMineral = each((_, i) => at(fundNow, i) * at(hardwareMinerals, i));
      const mineralDemand = each((_, i) => at(ordinaryMineral, i) + at(buyerCost, i) * at(hardwareMineral, i));
      const orders = materialOrders(bills, fundNow, metalUnit, design.intensity);
      const mixTarget = mix.weight(total(ordinaryMineral), orders);

      return {
        foreign, mix, rawHardware: rawMix.hardware, orders, buyerCost, mixTarget, cells, spotPack, li, fabrication, processingSales, rents, foodSupply, mineralSupply, experienceSupply, ordinaryMineral, mineralDemand, income, revenue, gni,
        consumption, savings, windfall, borrowed, publicSpending, costTarget, cost, scarcity, sought, shelterPrices, ubiPool, ubiPotential, transfers, investment, fundNow, financed, placedTarget, normalSaving, realNow, shares, foodDemand, foodBids, foodShares, travelWeight, travelShares,
        experienceDemand,
      };
    };

    // Prices that would clear each market on its own, holding incomes fixed
    const clearingPrices = (price: typeof prevPrices, ev: ReturnType<typeof evaluate>) => {
      const food = clearFood(ev.foodBids, ev.consumption, ev.travelShares, P.shelterShare,
        total(foodCapacity), P.supplyElasticity.food, total(syntheticFood), price.food);
      const experience = householdPrice(ev.consumption, P.shelterShare, ev.travelWeight, ev.foodShares, 1,
        P.experienceSubstitution, P.supplyElasticity.experience, total(experienceCapacity));
      const fuel = fuelPrice;
      const mineral = measuring ? 1 : clearMetal({
        ...metalMarket, fabrication: ev.fabrication, hardware: ev.buyerCost, supply: ev.mix.value * metalUnit,
        warehouses: { gross: grossMetal, strike: depot.strike, relative: ev.mix.relative },
      }, ev.investment, price.mineral);
      return { food, fuel, mineral, experience };
    };

    const solver = new MarketSolver();
    const pool = P.toggles.blocPooling;
    const transferScale = histories.map((h, i) => h.at(-1)?.gni ?? inputs[i]!.gdp);
    const vector = (prices: typeof prevPrices, saving: number[], cost: number[], orders: number[], transfer: number[], mix: number[]) => {
      const v = new Float64Array(3 + mix.length + (pool ? 4 : 3) * n);
      v.set(mix, v.length - mix.length);
      v[0] = Math.log(prices.food);
      v[1] = Math.log(prices.mineral);
      v[2] = Math.log(prices.experience);
      for (let i = 0; i < n; i++) {
        v[3 + i] = saving[i]!;
        v[3 + n + i] = Math.log(cost[i]!);
        v[3 + 2 * n + i] = orders[i]!;
        if (pool) v[3 + 3 * n + i] = transfer[i]! / transferScale[i]!;
      }
      return v;
    };
    let price = { ...prevPrices, fuel: fuelPrice };
    const tryPoint = (v: Float64Array) => {
      mixShare = recipes.map((_, k) => Math.max(0, v[v.length - recipes.length + k]!));
      // An extrapolated trial may leave the unit simplex. Preserve a
      // positive ordinary basket while the solver moves back inside.
      const all = total(mixShare);
      if (all >= 1) mixShare = mixShare.map((x) => x / (all + 1e-10));
      price = { food: Math.exp(v[0]!), fuel: fuelPrice, mineral: Math.exp(v[1]!), experience: Math.exp(v[2]!) };
      for (let i = 0; i < n; i++) {
        placed[i] = Math.min(1, Math.max(0, v[3 + i]!));
        currentIndex[i] = Math.exp(v[3 + n + i]!);
        matchedCredit[i] = Math.min(1, Math.max(0, v[3 + 2 * n + i]!));
        if (pool) pooling[i] = v[3 + 3 * n + i]! * transferScale[i]!;
      }
      return evaluate(price, placed, matchedCredit);
    };
    let ev = evaluate(price, placed, matchedCredit);
    let iterations = 0;
    let residual = Infinity;
    for (; iterations < SOLVER_MAX_ITERATIONS; iterations++) {
      const target = clearingPrices(price, ev);
      let gap = 0;
      for (let i = 0; i < n; i++) {
        gap = Math.max(
          gap,
          Math.abs(at(ev.financed, i) - at(matchedCredit, i)),
          Math.abs(at(ev.placedTarget, i) - at(placed, i)),
          Math.abs(at(ev.costTarget, i) / at(currentIndex, i) - 1),
          Math.abs(at(ev.transfers, i) - at(pooling, i)) / at(ev.gni, i),
        );
      }
      residual = Math.max(
        Math.abs(Math.log(target.food / price.food)),
        Math.abs(Math.log(target.mineral / price.mineral)), ...mixShare.map((x, k) => Math.abs(ev.mixTarget[k]! - x)),
        Math.abs(Math.log(target.experience / price.experience)),
        gap,
      );
      if (residual < SOLVER_TOLERANCE) break;
      const point = vector(price, placed, currentIndex, matchedCredit, pooling, mixShare);
      const delta = vector(target, ev.placedTarget, ev.costTarget, ev.financed, ev.transfers, ev.mixTarget);
      for (let i = 0; i < delta.length; i++) delta[i] = delta[i]! - point[i]!;
      ev = solver.step(point, delta, residual, tryPoint);
    }
    const converged = residual < 1e-7;
    // The iterate is a price-solver estimate. Only the final matched
    // financing is an invoice. In particular a buyer with zero cash
    // must commission exactly zero equipment, even at sub-cent residuals.
    matchedCredit = ev.financed;
    const funded = ev.fundNow;
    const closedMetals = depot.close(ev.mix.release);
    storedMetals = closedMetals;
    componentPrices = ev.mix.relative;
    const lastEquipmentPrices = ev.mix.hardware.map((x) => x * price.mineral);
    const machineryPrice = total(ev.orders) > 0 ? value(ev.orders, lastEquipmentPrices) / total(ev.orders) : price.mineral;
    const paidPremium = premiumsAt(lastEquipmentPrices);
    const retiredMix = inventoryRecipe(ev.mix);
    const useMass = byAsset(ev.mix.equipmentMass);
    const robotPrice = robotCost * quote + P.robotMetal * paidPremium.robots;

    const foodSales = total(ev.foodSupply);
    const farmOnlyPrice = total(syntheticFood) === 0 ? price.food : clearFood(ev.foodBids, ev.consumption,
      ev.travelShares, P.shelterShare, total(foodCapacity), P.supplyElasticity.food, 0, price.food);

    if (!shelterBase) shelterBase = each((_, i) => (ev.income[i] as IncomeBySource).shelter);
    if (!primaryPerPerson) primaryPerPerson = each((_, i) =>
      Math.max(0, at(ev.publicSpending, i) - at(limits, i).interest) / at(pop, i));

    // Separate the factory-gate transactions from the general good.
    // Count only fabrication here. Minerals are already in the metals
    // account, installation and the local import wedge remain domestic.
    const robotFabrication = each((_, i) => at(funded, i) * at(plans, i).robots * Math.max(0, robotCost - metalUnit * design.intensity * P.robotMetal));
    const chipFabrication = each((_, i) => at(funded, i) * at(plans, i).compute * Math.max(0, chipCostAtOne - metalUnit * design.intensity * P.computeMetalPerKw * 1e6));
    const factoryRoom = workshop.map((x, i) => Math.min(x, at(output, i)));
    const robotSales = allocateWithCaps(total(robotFabrication), makerShares, factoryRoom);
    const chipSales = allocateWithCaps(total(chipFabrication), inputs.map((c) => c.chipShare), factoryRoom.map((x, i) => x - at(robotSales, i)));
    // Include any domestic assembly beyond internationally tradable capacity
    // in the general good on both sides.
    const robotTrade = total(robotSales) / Math.max(1, total(robotFabrication));
    const chipTrade = total(chipSales) / Math.max(1, total(chipFabrication));
    // Each invoice is final before the order enters the construction queue.
    const paid = each((_, i) => {
      const q = scaleOrder(at(plans, i), at(funded, i));
      if (!(at(funded, i) >= 0 && at(funded, i) <= 1 + 1e-8)) throw new Error(`Invalid project funding for ${inputs[i]!.iso3} in ${year}`);
      q.structures = at(ev.financed, i) * at(structuresPlan, i);
      return q;
    });
    // Each winning fraction pays for the same equipment and connection
    // as originally bid. Higher-grade blocks yield more tonnes per dollar.
    const signedMines = paid.map((q, i) => {
      const tender = at(mining, i);
      const project = tender.settle(q.mines);
      const twh = q.mines * tender.orderKwh / 1e9;
      grade[i] = project.grade;
      q.mines = project.capacity;
      return { twh, mix: project.mix };
    });
    const purchases = lineOrders(award.links, paid, factors, P);
    const windOrders = each((c, i) => fundedWind(c.windSites, at(award.turbines, i), at(paid, i)));
    const signedSites = siteMarket(inputs, grid, openings, P, activity, { solar: paid, lines, links: purchases, turbines: windOrders });
    signLines(signedSites, purchases);
    const storageBuilt = total(paid.map((q) => q.storage));
    const finalCells = clearLithium(feedstock, storageBuilt, ev.spotPack, P);
    const ledger = each((_, i) => {
      const q = at(paid, i);
      const robotPower = (x: number) => at(throughput, i).extra(q.robots * x);
      const demand = {
        robots: robotPower(1), compute: q.compute * P.computeTwhPerGw, food: q.food * P.foodKwhPerDollar / 1e9,
        mines: at(signedMines, i).twh, lithium: q.lithium * at(lithium, i).twh,
      };
      const connection = { demand, reserved: at(priority, i), surplus: at(availableGrid, i) - at(coreLoad, i),
        gas: upstream.expected.gas, coal: upstream.expected.coal, robotPower };
      return commitProjects(at(projects, i), q, at(factors, i), at(purchases, i), connection, storageRequired, P,
        (gwh, delay) => at(lithiumQueue, i).schedule('storage', gwh * P.lithium.tonnesPerGwh * finalCells.lithiumShare, delay),
        (capacity, delay) => at(mines, i).schedule(capacity, delay, at(signedMines, i).mix));
    });
    const deliveries = ledger.map((x) => x.completed);
    const mineLots = each((_, i) => at(mines, i).close(at(mining, i).proposed,
      at(activeMix, i).map(share => share * at(secondary, i)), P.processing.wear));
    const lithiumYears = each((c, i) => {
      const field = at(lithiumStocks, i), lot = at(lithiumLots, i);
      const sold = allocateLithium(lot, feedstock, finalCells, at(paid, i).storage, P);
      const start = at(mineStarts, i).commission.lithium * (c.lithium?.cost ?? 0);
      const addition = developLithium(c.lithium, field, lot.extracted, at(deliveries, i).lithium + start, P);
      const delivered = at(lithiumQueue, i).advance().storage;
      return { ...field, ...sold, ...addition, delivered, extracted: lot.extracted,
        recycled: lot.recycled, miningTwh: lot.miningTwh };
    });
    const connected = network.advance(purchases, wearFactor, valuePerTwh);

    // ── Books for the year ────────────────────────────────────────────────
    const yearRows: Omit<CountryYear, 'stock' | 'issuer' | 'heat'>[] = [];
    for (let i = 0; i < n; i++) {
      const c = inputs[i] as CountryInput;
      const inc = ev.income[i] as IncomeBySource;
      const sh = ev.shares[i] as Shares;
      const cons = at(ev.consumption, i);
      const gni = at(ev.gni, i);
      const paidShare = at(funded, i);
      const plan = at(planCost, i);
      const use = at(energyUse, i);

      // Spending on hardware splits into general output and metal bought at the mineral price
      const hardwareMetal = paidShare * at(hardwareMinerals, i);
      const investmentTotal = at(ev.investment, i);
      const li = at(ev.li, i);
      const investmentGeneral = investmentTotal - price.mineral * at(ev.buyerCost, i) * hardwareMetal - li.grid * ev.cells.price;
      const foodDemand = at(ev.foodDemand, i);
      const mineralDemand = at(ev.mineralDemand, i);
      const generalConsumption = cons * (1 - sh.food - sh.experience) - inc.shelter;
      // An AI worker costs `importCost` units of local output but only one reaches the seller.
      const aiWedge = aiPrice * (at(importCost, i) - 1) * at(aiWorkers, i);
      const generalUses = generalConsumption + investmentGeneral + aiWedge;
      const hardwareSales = at(robotSales, i) + at(chipSales, i) + inc.makers;
      const hardwarePurchases = robotTrade * at(robotFabrication, i) + chipTrade * at(chipFabrication, i) +
        paidShare * (at(workshopRentsPerOrder, i) + at(chipRentsPerOrder, i));
      const hardware = hardwareSales - hardwarePurchases;
      const netExports: Record<Good, number> = {
        general: at(output, i) + inc.makers - generalUses - hardware,
        hardware,
        power: at(royalties, i),
        food: price.food * (at(ev.foodSupply, i) - foodDemand),
        fuel: at(fuelReceipts, i) - at(fuelCosts, i),
        mineral: price.mineral * (at(ev.mineralSupply, i) - mineralDemand) + li.sales - li.purchases,
        experience: price.experience * (at(ev.experienceSupply, i) - at(ev.experienceDemand, i)),
        ai: inc.ai - aiPrice * at(aiWorkers, i),
      };
      // In a closed market, the final solver tolerance is not a
      // tradable financial asset. Keep the two sides identical.
      const settledSaving = P.externalScale ? at(ev.savings, i) : investmentTotal;
      const currentAccount = settledSaving - investmentTotal;
      const machineSpend = investmentTotal - at(paid, i).structures;
      // Charge each buyer for the actual metal embodied in that product.
      // Sharing that bill by nominal cost wrongly puts most of a solar
      // farm's metal scarcity premium on expensive neighboring computers.
      const robotSpend = paidShare * plan.robots + at(paid, i).robots * P.robotMetal * paidPremium.robots;
      const computing = paidShare * plan.compute + at(paid, i).compute * 1e6 * P.computeMetalPerKw * paidPremium.compute;
      const processing = paidShare * plan.processing + processingMetal(at(paid, i), i) * paidPremium.mines;

      const fiscal = settleBudget(at(debt, i), at(limits, i).interest, at(ev.publicSpending, i), total(Object.values(at(ev.revenue, i))),
        at(ev.borrowed, i), at(ev.ubiPool, i) - at(ev.transfers, i));
      const shelterPrice = at(ev.shelterPrices, i);
      priceIndex[i] = at(currentIndex, i);
      const deflator = at(pop, i) * at(priceIndex, i);
      const realConsumption = cons / deflator;

      // Energy: clean sources are used first, in proportion; fossil covers the rest
      const cleanUsed = Math.min(use.total, at(cleanCapacity, i));
      const cleanShare = at(cleanCapacity, i) > 0 ? cleanUsed / at(cleanCapacity, i) : 0;
      const landPerTwh = solarLandPerTwh(c.solarCapacityFactor, c.solarOverbuild, c.solarDensity);
      const addition = at(deliveries, i);
      const plantBill = processingCapital(at(paid, i), at(grade, i), P);
      const upgradeSpending = plantBill ? processing * (at(paid, i).retrofit / plantBill) : 0;
      const upgrade = at(retrofit, i);
      const energy: EnergyAccount = {
        retrofit: {
          stock: at(retrofits, i), referenceTwh: upgrade.curve.referenceTwh, intensity: upgrade.intensity,
          avoidedTwh: use.demand.production * (1 / upgrade.intensity - 1), investment: upgradeSpending,
          expectedPerMwh: upgrade.price * 1000,
        },
        demand: use.demand,
        regime: use.regime,
        season: use.season,
        unservedTwh: use.unserved,
        essentialTwh: at(loadAtFull, i).firm,
        powered: use.powered,
        essentialShortfallTwh: use.shortfall,
        travelSavedTwh: at(homeEnergy, i).saved,
        travelPausedTwh: at(homeEnergy0, i) * efficiency * P.workEnergyShare * at(jobs, i).inactive / c.laborForce,
        industrialUtilisation: use.industry,
        storageCoverage: at(storageCoverage, i),
        turbines: { ...at(windFleet, i), starts: at(windOrders, i) },
        geothermalRemaining: at(heat, i).reduce((s, f) => s + f.remaining, 0),
        fusionStarted: at(paid, i).fusion,
        fusionUnderConstruction: at(pending, i).fusion,
        storageGwh: at(storage, i),
        storageBuiltGwh: at(paid, i).storage,
        inherited: at(inherited, i),
        additions: {
          existingClean: at(inherited, i).clean, solar: addition.solar, wind: addition.wind + addition.offshore, remote: at(connected.domestic, i), imported: at(connected.imported, i),
          fusion: addition.fusion, geothermal: addition.geothermal, fossil: addition.thermal + addition.coalPlant + at(inherited, i).thermal + at(inherited, i).coalPlant,
        },
        supply: {
          existingClean: at(existingClean, i) * cleanShare, solar: at(solar, i) * at(storageCoverage, i) * cleanShare + use.season.direct,
          wind: at(wind, i) * at(storageCoverage, i) * cleanShare + use.season.windDay + use.season.windNight, fusion: at(fusion, i) * cleanShare, geothermal: at(geothermal, i) * cleanShare,
          remote: at(domestic, i) * at(storageCoverage, i) * cleanShare + use.season.remote,
          imported: at(imported, i) * at(storageCoverage, i) * cleanShare + use.season.imported, fossil: at(fossilUse, i),
        },
        capacity: { existingClean: at(existingClean, i), solar: at(solar, i), wind: at(wind, i), fusion: at(fusion, i), geothermal: at(geothermal, i), remote: at(domestic, i), imported: at(imported, i), fossil: at(fossilCapacity, i) },
        hostedTwh: at(abroad, i), remoteSourceTwh: at(remoteSource, i), links: at(links, i),
        lineOrders: scaledRating(at(lines, i).rating ?? emptyRating(), at(paid, i).transmitted),
        lineStarts: at(purchases, i).map(({ route, delivered, years, rent }) => ({ from: inputs[route.host]!.iso3, remote: route.remote, delivered, years, rent: rent ?? 0 })),
        sites: { ...at(currentLeases, i), signed: at(signedSites, i).order },
        energyRoyalties: at(royalties, i),
        machineUtilisation: at(utilisation, i),
        solarLandKm2: (Math.max(0, at(solar, i) - at(activeSites, i).roofs) + at(hosted, i) + at(remoteSource, i)) * landPerTwh,
        newSupplyCostPerMwh: at(market, i).yearly * 1000,
        gridOrders: at(forecast, i).grid,
        newSupplyYears: at(market, i).years ?? 1,
        newSupplyCarryPerMwh: (at(market, i).carry ?? 0) * 1000,
        projectReturn: at(hurdle, i),
        scarcityPerMwh: at(market, i).scarcity * 1000,
        newSupplyCapitalPerKwh: at(market, i).purchase,
      };

      const uses = {
        consumption: cons,
        structures: at(paid, i).structures,
        // Hardware spending includes what its metal costs at this year's mineral price.
        robots: robotSpend, compute: computing, processing,
        energy: Math.max(0, machineSpend - robotSpend - computing - processing),
        netExports: Object.values(netExports).reduce((s, x) => s + x, 0),
      };
      const book = at(books, i);
      const wear = at(retirements, i).wear;
      const business = operatingAccount(book, wear, uses, inc, at(ev.revenue, i), at(ev.rents, i), at(ev.processingSales, i), c);
      const drillingSpend = perFuel((k) => plantBill ? processing * (at(paid, i)[k] / plantBill) : 0);
      books[i] = rollBook(book, wear, uses, at(ledger, i), c, pack.assembly * quote * at(localCost, i) + ev.cells.chemical + P.storage.metalPerKwh * (paidPremium.storage + quote * assemblyCharge), at(inherited, i).book, drillingSpend, upgradeSpending, at(mineStarts, i).commission.book);
      const salary = realPay(at(employeeGross, i), at(priceIndex, i));
      const career = careerPaths(countries[c.iso3]!, { year, salary, jobs: at(jobs, i), thinkerShare: at(thinkerShare, i) });
      yearRows.push({
        year,
        pop: at(pop, i),
        laborForce: at(laborForce, i), jobs: at(jobs, i),
        olderShare: at(population, i).olderShare,
        hoursShare: at(hoursShare, i),
        additionalSurvivors: at(population, i).additionalSurvivors,
        cognitiveAdoption: at(thinkingTasks, i),
        physicalAdoption: at(physicalTasks, i),
        officeTaskShare: at(made, i).work.thinkingShare,
        officeAutomated: at(made, i).thinking.machineShare,
        physicalAutomated: at(physical, i).machineShare,
        cognitiveRegime: (made[i] as (typeof made)[number]).thinking.regime,
        physicalRegime: at(physical, i).regime,
        displacement: at(displacement, i),
        robots: at(robots, i),
        robotOrders: {
          desired: at(robotWant, i), affordable: at(affordableRobots, i), powered: at(proposals, i).robots,
          bid: at(bids, i).robots, contracted: at(plans, i).robots,
          machine: machineBid({ ...emptyProjects(), robots: 1 }, i), generation: at(generation, i),
          demandTwh: at(throughput, i).extra(at(affordableRobots, i)), spareTwh: at(availableGrid, i) - at(coreLoad, i),
        },
        aiWorkers: at(aiWorkers, i),
        computeGw: at(compute, i),
        capitalStock: at(structures, i),
        constructionInProgress: at(pending, i).structures,
        projects: at(ledger, i),
        productivity: at(productivity, i),
        wage: at(wages, i) / at(employed, i),
        thinkerShare: at(thinkerShare, i),
        payThinking: at(payThinking, i) * at(jobs, i).officeSchedule,
        payPhysical: at(payPhysical, i) * at(jobs, i).physicalSchedule,
        ordinaryTax: at(payBasis, i).ordinary,
        salary, career, payBands: countryBands(c.pay.profile, salary, at(directTax, i)),
        payroll: { ...at(directTax, i), net: realPay(at(directTax, i).net, at(priceIndex, i)) },
        gdp: gni - inc.foreign,
        gni,
        consumption: cons,
        foodProject: at(foodOffers, i),
        food: foodAccount(at(foodBase, i), at(ev.foodBids, i), price.food, at(priceIndex, i), foodDemand, at(ev.foodSupply, i)),
        savings: settledSaving, windfall: at(ev.windfall, i),
        investment: investmentTotal,
        income: inc,
        grossGeneralOutput: at(output, i),
        district: at(districts, i),
        afterLeases: at(retained, i),
        uses,
        business,
        netExports, hardwareSales, hardwarePurchases,
        foreignIncome: inc.foreign, crossBorder: at(ev.foreign.accounts, i),
        transfers: at(ev.transfers, i),
        currentAccount,
        financing: { ...at(foreignBids, i), budget: at(credit, i), position: at(claims, i), revaluation: 0,
          scarcity: ev.scarcity, requested: at(ev.cost, i), sought: at(ev.sought, i) },
        netForeignAssets: at(assets, i),
        energy,
        lithium: at(lithiumYears, i), fuels: at(fuelRun.country, i), emissionsMt: at(emissions, i),
        materials: {
          mineRequests: at(mining, i).order, mineLots: at(mineLots, i),
          conventional: at(mineralCapacity, i) / metalUnit, conventionalCapacity: at(conventional, i).capacity,
          conventionalTwh: at(conventional, i).twh * use.powered.primary, conventionalExtracted: total(at(oldExtraction, i)),
          scheduledTonnes: at(conventional, i).volumes.map((q, j) => q / usdPerTonne[j]!),
          legacyTonnes: at(conventional, i).volumes.map((q, j) => q * use.powered.primary / usdPerTonne[j]!),
          capacityTonnes: at(conventional, i).nameplate.map((q, j) => q / usdPerTonne[j]!),
          inherited: at(mineStarts, i).commission,
          warehouseOpen: total(at(depot.opening.supply, i)), warehouseClose: total(at(closedMetals.supply, i)),
          inUse: at(scrap, i).inUse, awaitingRecovery: at(scrap, i).waiting, scrapAvailable: at(scrap, i).available,
          equipmentRetired: at(scrap, i).retired,
          installedMetal: at(scrap, i).installed, metalInProgress: at(scrap, i).pending,
          minePrice: price.mineral * value(at(legacyMix, i), componentPrices),
          expansionPrice: price.mineral * value(at(activeMix, i), componentPrices),
          ordinaryUse: at(ev.ordinaryMineral, i) * ev.mix.ordinaryMass / metalUnit,
          equipmentUse: paidShare * invoice(at(bills, i), useMass, design.intensity),
          recyclingTwh: at(recyclingPower, i) * use.powered.recycling,
          recovered: at(recovered, i), secondary: at(secondary, i), syntheticFood: at(syntheticFood, i),
          mineCapacity: total(at(mineLots, i).active), foodCapacity: at(foodPlants, i), foodScheduled: at(syntheticWanted, i), mineAdditions: addition.mines, foodAdditions: addition.food,
          grade: at(grade, i), cumulativeExtraction: total(at(mineLots, i).extracted),
        },
        priceIndex: at(priceIndex, i),
        shelterPrice,
        realConsumptionPerPerson: realConsumption,
        revenue: ev.revenue[i] as RevenueBySource,
        publicSpending: at(ev.publicSpending, i),
        budget: fiscal.account,
        serviceShortfall: fiscal.shortfall,
        depreciationAllowance: at(depreciationAllowance, i),
        ubiProgram: pooledBloc[i] ? (blocPrograms.get(pooledBloc[i] as string) as UbiProgram) : (programs[i] as UbiProgram),
        ubiPool: at(ev.ubiPool, i),
        ubiPerPerson: at(ev.ubiPool, i) / deflator,
        ubiPotentialPerPerson: at(ev.ubiPotential, i) / deflator,
      });
      realPc[i] = realConsumption;
      prevShelterPrice[i] = shelterPrice;

    }

    const temperatures = heatAccounts(inputs, yearRows, climate, previousHeat, carbonWarming, P);
    const localBooks = yearRows.map((row) => row.business);
    if (ownership.phase === 'inception') ownership = { phase: 'trading', investors: investorBase(openingReturns, localBooks) };
    const issuers = ownership.investors.issuers(localBooks);
    const marketRows = yearRows.map((row, i) => ({ ...row, issuer: issuers[i]!, heat: temperatures.country[i]! }));
    const { index, closed } = closeMarket(dt === 0 ? { phase: 'inception' } : {
      phase: 'trading', histories, prior: world[dt - 1]!.stock,
      priorDeflator: histories[dollar]?.[dt - 1]?.priceIndex ?? 1,
    }, marketRows, weights, yearRows[dollar]?.priceIndex ?? 1, valuations);
    // Each country's broad-market price tracks the value of its new
    // external equity claims. Translate real USD back into the general
    // good before pooling gains. Starting claims remain in the calibrated
    // ownership matrix, separate from the newly financed positions.
    const dollarPrice = closed[dollar]?.priceIndex ?? 1;
    const usdChange = dollarPrice / (histories[dollar]?.at(-1)?.priceIndex ?? 1);
    const settled = closeClaims(claims, closed.map((r) => r.currentAccount), closed.map((r, i) => {
      const first = histories[i]![0] ?? r;
      const residual = Math.max(0, first.business.earnings + first.foreignIncome);
      const prior = histories[i]!.at(-1)?.stock.price ?? r.stock.price;
      return {
        stock: at(equityFinancing, i), rate: at(hurdle, i),
        relative: r.stock.price / prior * usdChange,
        value: residual * at(baseValuations, i).pe * r.stock.capitalization * dollarPrice,
      };
    }));
    claims = settled.updated;
    for (const [i, row] of closed.entries()) {
      row.financing.revaluation = settled.revaluation[i]!;
      histories[i]!.push(row);
    }
    const worldGdp = total(yearRows.map((r) => r.gdp));
    const robotsBuilt = total(paid.map((q) => q.robots));
    const computeBuilt = total(paid.map((q) => q.compute));
    const energyBuilt = total(paid.map(gridOutput));
    const normalSaving = total(ev.normalSaving);
    const batteryYear = summarizeBatteries(lithiumYears, finalCells, P);
    lithiumStocks = lithiumYears.map((x) => deliverBatteries(x, initialLi.cellShare, P));
    const buildEnergy = each((c, i) => equipmentEnergy(c, P, at(paid, i), at(grade, i), design, at(lines, i)));
    const buildTwh = total(buildEnergy.map((e) => e.total));
    const robotEnergyShare = buildTwh > 0 ? total(buildEnergy.map((e) => e.robots)) / buildTwh : 0;
    // Cancellations reduce each site's contracted fabrication load in
    // proportion. Paid invoices use the same sites as the winning bids.
    factoryDeliveries = makerShares.map((share) => ({
      robots: share * buildTwh * robotEnergyShare, infrastructure: share * buildTwh * (1 - robotEnergyShare),
    }));
    const research = researchGain(P, total(aiWorkers), total(thinkers));
    const orders = {
      desired: total(robotWant), affordable: total(affordableRobots), powered: total(proposals.map(q => q.robots)),
      bid: total(bids.map(q => q.robots)), contracted: total(plans.map(q => q.robots)), ordered: robotsBuilt,
      delivered: total(deliveries.map(q => q.robots)),
    };
    const gaps = robotGaps(orders, robotsBuilt);
    const desired = total(desiredGrid);
    const sited = total(proposals.map(gridOutput));
    const gridBid = total(bids.map(gridOutput));
    const gridOffered = total(plans.map(gridOutput));
    const gridDelivery = total(deliveries.map(gridOutput));
    const equipmentLimit = auction.constraint === 'fabrication_power' || auction.constraint === 'no_power' ? 'fabrication_power' : 'workshops';
    const robotConstraint = mainConstraint<RobotConstraint>(frontier <= 0 ? 'capability' :
      orders.desired <= 0 ? 'unprofitable' : 'demand', [
        ['power', gaps.power], ['finance', gaps.capital + gaps.bids + gaps.settlement],
        [equipmentLimit, gaps.manufacturing], ['construction', robotsBuilt - orders.delivered],
      ]);
    const gridConstraint = mainConstraint<GridConstraint>('adequate', [
      ['land_and_fuel', desired - sited], ['finance', sited - gridBid + gridOffered - energyBuilt],
      [equipmentLimit, gridBid - gridOffered], ['construction', energyBuilt - gridDelivery],
    ]);
    const volume = total(secondary);
    const mineDemand = total(mining.map((x) => x.order));
    const poweredMines = tenderCapacity(proposals);
    const mineBid = tenderCapacity(bids);
    const mineOffered = tenderCapacity(plans);
    const mineOrders = total(paid.map((q) => q.mines));
    const mineDelivered = total(deliveries.map((q) => q.mines));
    const primary = total(mineralCapacity) / metalUnit;
    const oreCost = total(each((c, i) => c.mineralPotential * at(grade, i))) * P.mineralBackstop;
    const mineConstraint = mainConstraint<BuildReport['metals']['constraint']>(
      price.mineral >= oreCost ? 'ore_grade' : total(recovered) > primary + volume ? 'recycling' : 'conventional',
      [['power', total(miningWanted) - volume + affordableMines - poweredMines],
       ['finance', mineDemand - affordableMines + poweredMines - mineBid + mineOffered - mineOrders],
       [equipmentLimit, mineBid - mineOffered], ['construction', mineOrders - mineDelivered]]);
    const build: BuildReport = {
      frontier, auction, buildTwh, rents: total(ev.income.map((x) => x.makers)),
      robots: { constraint: robotConstraint, ...orders },
      grid: { constraint: gridConstraint, desired, sited, bid: gridBid, ordered: energyBuilt, delivered: gridDelivery },
      metals: { constraint: mineConstraint, primary, lowGrade: volume, recycled: total(recovered), orders: mineOrders,
        desired: mineDemand, affordable: affordableMines, powered: poweredMines, bid: mineBid,
        contracted: mineOffered, commissioned: mineDelivered, oreCost,
        operatingPrice: mining[0]!.operatingPrice, powerBidPrice, forwardPrice: mining[0]!.clearing },
    };

    world.push({
      year, borrowing, stock: index, payBands: globalBands(inputs, yearRows),
      prices: { ...price }, farmOnlyPrice, equipmentMetalPrice: machineryPrice,
      metals: metalSalesByType(offers, ev.mix, price.mineral, total(ev.ordinaryMineral) / metalUnit,
        ev.orders.map((x) => x / metalUnit), { opening: depot.opening.available, closing: closedMetals.available }),
      backstopShare: {
        food: foodSales > 0 ? total(syntheticFood) / foodSales : 0, fuel: 0,
        mineral: metalSales > 0 ? metalUnit * total(secondary) / metalSales : 0,
      },
      recyclingShare: metalSales > 0 ? metalUnit * total(recovered) / metalSales : 0,
      fuels: fuelRun.market, extractionLimitTwh: fuelRun.available,
      remainingFuelTwh: fuelTotal(perFuel((k) => fuelRun.market[k].reserves + fuelRun.market[k].resources)),
      emissionsGt, cumulativeEmissionsGt: cumulativeEmissions, warmingSinceStart: warming, heat: temperatures.global,
      gdp: worldGdp,
      pop: total(pop),
      design, robotCost,
      robotPrice,
      robotsBuilt,
      build,
      robotWork,
      aiPrice,
      computeKwPerWorker: kwPerAiWorker,
      computeBuiltGw: computeBuilt,
      chipPricePerGw: chipCostAtOne * quote + P.computeMetalPerKw * 1e6 * paidPremium.compute,
      energyBuiltTwh: energyBuilt,
      solarCostPerWatt: panelCost,
      storageCostPerKwh: storageCost,
      storageBuiltGwh: storageBuilt,
      batteries: batteryYear,
      researchGain: research,
      processIntensity: efficiency,
      savingsPlaced: normalSaving > 0 ? total(ev.investment) / normalSaving : 1,
      energyPerDollar: (total(energyUse.map((e) => e.total)) * 1e9) / worldGdp,
      solver: { status: converged ? 'converged' : 'not_converged', iterations, residual },
    });

    // ── Advance state to next year ────────────────────────────────────────
    // The frontier: output per worker where the best-equipped twentieth of the world's workers are.
    // Catch-up can close a know-how gap. It cannot confer ownership of
    // another country's robots, power plants, buildings or minerals.
    const perWorker = each((c, i) => at(grossOutput0, i) * at(productivity, i) / at(startingEmployment, i));
    const ranked = perWorker.map((q, i) => ({ q, workers: at(employed, i) })).sort((x, y) => y.q - x.q);
    let counted = 0;
    let productivityFrontier = (ranked[0] as (typeof ranked)[number]).q;
    for (const r of ranked) {
      productivityFrontier = r.q;
      counted += r.workers;
      if (counted >= 0.05 * total(employed)) break;
    }
    for (let i = 0; i < n; i++) {
      const c = inputs[i] as CountryInput;
      const built = at(deliveries, i);
      const row = at(yearRows, i);
      const inc = ev.income[i] as IncomeBySource;

      renewals[i]! += renewalYears(built.structures, at(structures, i), at(annualWear, i));
      structures[i] = (1 - at(annualWear, i)) * at(structures, i) + built.structures;
      robots[i] = (1 - P.depreciation.robots) * at(robots, i) + built.robots;
      compute[i] = (1 - P.depreciation.compute) * at(compute, i) + built.compute;
      foodPlants[i] = (1 - P.processing.wear) * at(foodPlants, i) + built.food;
      retrofits[i] = (1 - P.processing.wear) * at(retrofits, i) + built.retrofit;
      inventory[i] = closeInventory(at(inventory, i), at(scrap, i), at(recovery, i),
        at(ev.ordinaryMineral, i) / metalUnit, at(ledger, i),
        componentMetal(c, P, at(paid, i), at(grade, i), at(lines, i)), design, retiredMix, P);
      const accumulated = at(oldExtraction, i), extracted = at(conventional, i).volumes;
      for (let j = 0; j < accumulated.length; j++) {
        accumulated[j] = accumulated[j]! + extracted[j]! * at(energyUse, i).powered.primary;
      }
      constructionSpeed[i] = P.construction.timeScale / at(factors, i);
      existingClean[i] = wearFactor * at(existingClean, i) + at(inherited, i).clean;
      storage[i] = (1 - P.storage.wear) * at(storage, i) + built.storage;
      solar[i] = wearFactor * at(solar, i) + built.solar;
      at(localLeases, i).advance(at(signedSites, i).order, at(factors, i), P, at(valuePerTwh, i));
      at(turbines, i).advance(at(windOrders, i), at(factors, i), P);
      wind[i] = wearFactor * at(wind, i) + built.wind + built.offshore;
      fusion[i] = wearFactor * at(fusion, i) + built.fusion;
      geothermal[i] = survivingHeat * at(geothermal, i) + built.geothermal;
      reserveFields(at(award.fields, i), at(paid, i).geothermal);
      drilledGw += built.geothermal / (8.76 * P.geothermal.capacityFactor);
      fossilCapacity[i] = wearFactor * at(fossilCapacity, i) + row.energy.additions.fossil;
      cumulativeSolarGw += built.solar * solarGwPerTwh(c.solarCapacityFactor, c.solarOverbuild);
      assets[i] = at(assets, i) + row.currentAccount;
      debt[i] = row.budget.debt + row.budget.borrowed - row.budget.repaid;
      // With AI doing the thinking, know-how stops being what holds a country back; how well it is run still does.
      const sharedExpertise = at(exposures, i).reduce((s, weight, j) => s + weight * at(made, j).thinking.machineShare, 0);
      const domestic = at(made, i).thinking.machineShare;
      const expertise = domestic + 0.25 * Math.max(0, sharedExpertise - domestic) * c.readiness;
      const catchUp = P.knowHowCatchUp * (expertise / P.automatableMax) * (0.25 + 0.75 * c.fiscalCapacity) * Math.max(0, Math.log(productivityFrontier / at(perWorker, i)));
      productivity[i] = at(productivity, i) * Math.exp(at(trendProductivity, i) * trendFactor + research * (0.4 + 0.6 * c.readiness) + catchUp);
      machineShare[i] = Math.min(1, Math.max(0, (inc.robots + inc.ai + inc.makers) / at(ev.gni, i)));
      const history = countries[c.iso3]!;
      labor[i] = advanceLabor(c, at(labor, i), row, history[0]!, history[dt - 1], P);

      physicalBefore[i] = at(physical, i).machineShare;
    }
    cumulativeSolarGw += connected.panelsGw;
    efficiency = P.processIntensityFloor + (efficiency - P.processIntensityFloor) * Math.exp(-(P.efficiencyTrend + P.efficiencyFromResearch * research));
    const nextFuels = closeFuels(fuelRun, deliveries, inherited, P);
    fuelSystem.fields = nextFuels.fields;
    fuelSystem.plants = nextFuels.plants;
    cumulativeEmissions += emissionsGt;
    // Learn from completed equipment, never the order book.
    cumulativeRobots += orders.delivered;
    // Tooling decisions amortize a sequence of observed prices. A
    // one-year spot shock never rewrites older machines' material bills.
    designPrice = updateQuote(designPrice, machineryPrice, P.materialDesign.reviewYears);
    equipmentEstimates = equipmentEstimates.map((previous, j) =>
      updateQuote(previous, at(ev.rawHardware, j) * price.mineral, P.materialDesign.reviewYears));
    priorMarkup = updateQuote(priorMarkup, quote, P.materialDesign.reviewYears);
    previousLithium = updateQuote(previousLithium, Math.max(finalCells.price, Number.EPSILON), P.materialDesign.reviewYears);
    previousCells = storageBuilt * P.lithium.tonnesPerGwh;
    previousOther = finalCells.other;
    oreDemand = {
      ordinary: total(ordinaryMineralNeed) * (measuring ? ordinaryScale : 1) / metalUnit, equipment: value(hardwareMinerals, ev.buyerCost) / metalUnit,
      bill: (total(ev.fabrication) + total(structuresPlan) + value(hardwareMinerals, ev.buyerCost) - total(hardwareMinerals)) / metalUnit, credit: total(ev.investment) / metalUnit,
      scrap: value(offers.recycled, componentPrices), conventional: value(offers.primary, componentPrices),
    };
    prevShares = ev.shares;
    prevPrices = { ...price };
    onYearComplete?.(year);
  }

  const result: SimulationResult = { params, years, inputs, countries, world, issues: [] };
  if (!measuring) result.issues = checkInvariants(result);
  return { result, opening: { scale: ordinaryScale, mix: ordinaryMix, order: mixShare, household: realPc, farmProductivity } };
}
