import { position } from './claims';
import { foodSource, openingPrice } from '../data/food';
import { personalRate } from './payroll';
import type { EarningsBands } from './pay-bands';
import { checkBatteries } from './battery-checks';
import { checkHeat } from './heat-checks';
import { calendarMean } from './solar';
/**
 * Accounting and physical checks on a finished simulation.
 *
 * These are not re-statements of how the engine computes things: trade by good
 * is derived from production minus use, so "trade balance + income from abroad
 * = net lending" only holds if every flow was booked consistently; energy
 * supplied is compared with energy used; stocks are compared with the flows
 * that should have built them.
 */
import { sodiumCell, sodiumMetalRatio } from '../data/equipment';
import { lithiumBenchmark } from '../data/lithium';
import { metals, usdPerTonne } from '../data/metals';
import { baskets, byAsset, invoice, newDeposits, unitCost, value } from './metal-mix';
import { minePipeline } from './mining';
import { checkWindFarms } from './wind-checks';
import { checkInterconnections } from './grid-checks';
import { materialKinds, lineTonnes } from './line-metals';
import { roles } from './employment';
import { initialTenure, nextTenure, stages, inField } from './learning';
import { careerYears } from './career';
import { checkFuels } from './fuel-checks';
import { checkMarkets } from './market-checks';
import { assets, leadTime } from './construction';
import { gridOutput, robotStages } from './workshops';
import { loads } from './power-dates';
import { reserveYears } from '../data/deposits';
import { blockGrade, mineEndowments } from './mine-projects';
import { kwhByMetal, scrapAccount, openingMetalStock } from './extraction';
import { componentMetal, equipmentEnergy, metalTotal, processingCapital } from './materials';
import { saleFraction } from './warehouses';
import { normalPrices } from './windfall';
import { borrowingPath } from './borrowing';
import { financingLimit } from './budget';
import { ubiPayoutFraction } from './ubi-program';
import { GOODS, type CountryYear, type ModelIssue, type SimulationResult } from './types';

const REL_TOL = 1e-6;

export function checkInvariants(result: SimulationResult): ModelIssue[] {
  const issues: ModelIssue[] = [];
  const isoList = result.inputs.map((c) => c.iso3);
  const legacyMines = result.inputs.map((c) => minePipeline(c, result.params));
  const P = result.params;
  const mineEnergy = kwhByMetal(P.metalMwhPerTonne);
  const deposits = result.inputs.map(c => mineEndowments(c, P));
  const err = (code: string, year: number, message: string, iso3?: string) => issues.push({ level: 'error', code, year, iso3, message });
  const warn = (code: string, year: number, message: string, iso3?: string) => issues.push({ level: 'warn', code, year, iso3, message });
  const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

  const invalidDistribution = (x: EarningsBands, year: number, iso?: string) => {
    if ([x.all, x.office, x.physical].some(b => !(b.p10 >= 0 && b.p10 <= b.median && b.median <= b.p90 &&
      Number.isFinite(b.p90) && b.gini >= 0 && b.gini <= 1))) {
      err('pay-bands', year, 'employee pay percentiles or Gini are out of range', iso);
    }
  };
  const rates = borrowingPath(P.rates, result.years, P.publicFinance.refinancingHalfLife);
  const bills = checkInterconnections(result, err);
  checkWindFarms(result, bills, err);
  checkHeat(result, err);
  checkBatteries(result, err);
  result.years.forEach((year, t) => {
    const world = result.world[t];
    if (!world) {
      err('missing-year', year, 'no world record');
      return;
    }
    const rows = isoList.map((iso3) => (result.countries[iso3] as CountryYear[])[t] as CountryYear);
    invalidDistribution(world.payBands, year);
    const worldGdp = sum(rows.map((r) => r.gdp));

    const expectedRates = rates[t]!;
    if (expectedRates.phase !== world.borrowing.phase ||
        !(['treasury', 'spread', 'coupon', 'valuation'] as const).every((k) => world.borrowing[k] === expectedRates[k]) ||
        !(P.requiredReturn + world.borrowing.treasury + world.borrowing.spread > 0)) {
      err('borrowing-cost', year, 'credit conditions or the debt refinancing schedule do not match the scenario');
    }
    checkMarkets(result, rows, t, err);
    if (world.solver.status !== 'converged') {
      err('solver', year, `world prices did not converge (residual ${world.solver.residual.toExponential(2)} after ${world.solver.iterations} iterations)`);
    }
    for (const [good, price] of Object.entries(world.prices)) {
      if (!(price > 0 || (good === 'fuel' && price === 0 && rows.every((r) => !r.energy.supply.fossil))) || !Number.isFinite(price)) err('price', year, `price of ${good} is ${price}`);
    }
    for (const [good, share] of Object.entries(world.backstopShare)) {
      if (share < -1e-9 || share > 1) err('backstop', year, `backstop share of ${good} is ${share}`);
    }
    // Fuel is an energy source, so it cannot be conjured from other output.
    if (world.backstopShare.fuel > 1e-9) err('free-energy', year, `${(world.backstopShare.fuel * 100).toFixed(1)}% of fuel burned was not extracted by anyone`);
    for (const [name, x] of Object.entries({ robotCost: world.robotCost, robotPrice: world.robotPrice, aiPrice: world.aiPrice, kw: world.computeKwPerWorker, savingsPlaced: world.savingsPlaced })) {
      if (!Number.isFinite(x) || x < 0) err('not-finite', year, `world ${name} is ${x}`);
    }

    // World markets: what one country exports another imports.
    for (const good of GOODS) {
      const net = sum(rows.map((r) => r.netExports[good]));
      if (Math.abs(net) > 1e-5 * worldGdp) {
        err('market-clearing', year, `world net exports of ${good} are ${((net / worldGdp) * 100).toExponential(2)}% of world GDP instead of 0`);
      }
    }
    for (const [name, value] of Object.entries({
      'income from abroad': sum(rows.map((r) => r.foreignIncome)),
      'current accounts': sum(rows.map((r) => r.currentAccount)),
      'UBI transfers between countries': sum(rows.map((r) => r.transfers)),
      'net foreign assets': sum(rows.map((r) => r.netForeignAssets)),
      'new claims at market prices': sum(rows.map((r) => position(r.financing.position))),
      'international price gains': sum(rows.map((r) => r.financing.revaluation)),
    })) {
      if (Math.abs(value) > 1e-5 * worldGdp) err('world-sum', year, `world ${name} sum to ${((value / worldGdp) * 100).toExponential(2)}% of world GDP, not 0`);
    }
    if (world.savingsPlaced < -REL_TOL || world.savingsPlaced > 1 + 1e-5) err('savings', year, `${(world.savingsPlaced * 100).toFixed(3)}% of savings were invested`);

    const domesticFood = sum(rows.map((r) => r.food.production));
    const factoryFood = sum(rows.map((r) => r.materials.syntheticFood));
    if (!(domesticFood > 0) || Math.abs(domesticFood - sum(rows.map((r) => r.food.quantity))) > REL_TOL * domesticFood ||
        Math.abs(factoryFood - world.backstopShare.food * domesticFood) > REL_TOL * domesticFood ||
        world.farmOnlyPrice + REL_TOL * world.prices.food < world.prices.food) {
      err('food-clearing', year, 'world food production and purchases disagree');
    }
    const builtStorage = sum(rows.map((r) => r.energy.storageBuiltGwh));
    if (Math.abs(builtStorage - world.storageBuiltGwh) > REL_TOL * Math.max(1, builtStorage)) {
      err('storage-capacity', year, 'battery invoices disagree with world production');
    }
    checkFuels(result, rows, t, err);
    const beforeWorld = result.world[t - 1];
    const close = (x: number, y: number) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) <= REL_TOL * Math.max(1, Math.abs(y));
    const reactorStarts = sum(rows.map((r) => r.energy.fusionStarted));
    if (!P.toggles.fusion && reactorStarts > 0) err('reactor-limit', year, 'reactors ordered with fusion disabled');
    const accumulated = beforeWorld ? beforeWorld.cumulativeEmissionsGt + beforeWorld.emissionsGt : 0;
    if (!close(world.emissionsGt * 1000, sum(rows.map((r) => r.emissionsMt))) || !close(world.cumulativeEmissionsGt, accumulated) ||
        !close(world.heat.carbonWarming, accumulated * P.climate.tcre / 1000)) err('carbon', year, 'carbon flow and warming disagree');
    if (!close(world.pop, sum(rows.map((r) => r.pop))) || !close(world.gdp, worldGdp)) err('world-total', year, 'country populations or GDP do not sum to world totals');
    if (world.computeKwPerWorker + 1e-10 < P.computeFloorKw || world.processIntensity < P.processIntensityFloor || world.researchGain > P.researchBoost * P.researchSaturation) {
      err('technology', year, 'efficiency or research exceeds the configured bound');
    }
    if (beforeWorld) {
      const previous = isoList.map((iso) => result.countries[iso]![t - 1]!);
      const stock = (key: 'robots' | 'computeGw', wear: number, built: number) => {
        const expected = sum(previous.map((r) => r[key])) * (1 - wear) + built;
        if (Math.abs(sum(rows.map((r) => r[key])) - expected) > REL_TOL * Math.max(1, expected)) {
          err('stock-flow', year, `${key} stock disagrees with last year's stock, retirements and orders`);
        }
      };
      stock('robots', P.depreciation.robots, sum(previous.map((r) => r.projects.completed.robots)));
      stock('computeGw', P.depreciation.compute, sum(previous.map((r) => r.projects.completed.compute)));
      const fabrication = sum(rows.map((r) => r.energy.demand.robotBuilding));
      const required = beforeWorld.robotsBuilt * (P.robotBuildKwh + beforeWorld.design.kwh * beforeWorld.design.rework * P.robotMetal) / 1e9;
      if (Math.abs(fabrication - required) > REL_TOL * Math.max(1, required)) err('fabrication', year, 'robot deliveries lack matching manufacturing electricity');
      const expected = sum(previous.map((r, i) => equipmentEnergy(result.inputs[i]!, P, r.projects.paid, r.materials.grade, beforeWorld.design, bills[t - 1]![i]!).total));
      const actual = fabrication + sum(rows.map((r) => r.energy.demand.infrastructure));
      if (!close(actual, expected) || !close(actual, beforeWorld.build.buildTwh)) err('equipment-energy', year, 'equipment invoices and supplied power disagree');
    }
    const produced = sum(rows.map((r) => r.materials.conventional + r.materials.secondary + r.materials.recovered));
    const used = sum(rows.map((r) => r.materials.ordinaryUse + r.materials.equipmentUse));
    const warehouseOpen = sum(rows.map((r) => r.materials.warehouseOpen));
    const warehouseClose = sum(rows.map((r) => r.materials.warehouseClose));
    if (!close(produced + warehouseOpen, used + warehouseClose)) err('material-balance', year, 'physical metal supply and demand disagree');
    if (!t && !close(sum(rows.map((r) => r.materials.inUse)), openingMetalStock(P.worldMetalSales, P))) {
      err('initial-material', year, 'inconsistent in-use stock');
    }
    const a = world.build.auction;
    const reported = world.build.robots;
    if (robotStages.some(k => !close(reported[k], sum(rows.map(r => r.robotOrders[k])))) ||
        !close(reported.ordered, world.robotsBuilt) || !close(reported.delivered, sum(rows.map(r => r.projects.completed.robots)))) {
      err('robot-totals', year, 'world robot contracts disagree with national decisions');
    }
    const previousAuction = result.world[t - 1]?.build.auction;
    const weight = 1 / P.materialDesign.reviewYears;
    const forecast = previousAuction ?
      Math.exp(weight * Math.log(previousAuction.multiplier) + (1 - weight) * Math.log(previousAuction.expected)) : 1;
    if (!close(a.expected, forecast) || a.volume * a.multiplier > a.expected * (1 + REL_TOL)) {
      err('workshop-budget', year, 'fabrication quantity exceeds the quoted budget or uses future information');
    }
    if (a.bids * a.volume > a.workshops * (1 + REL_TOL) + 1e-6 || world.build.buildTwh > a.availableTwh * (1 + REL_TOL) + 1e-8 ||
        !close(world.robotsBuilt, sum(rows.map((r) => r.projects.paid.robots))) ||
        !close(world.computeBuiltGw, sum(rows.map((r) => r.projects.paid.compute))) ||
        !close(world.build.rents, sum(rows.map((r) => r.income.makers)))) {
      err('equipment', year, 'manufacturing, energy or payments do not cover the orders');
    }
    const metalUnit = sum(result.inputs.map((c) => c.base.mineral)) / P.worldMetalSales;
    const normalMetal = normalPrices(result.world.slice(Math.max(0, t - P.windfall.years), t), P.windfall.years).metals;
    const quoteVector = world.metals.map((x) => x.price);
    const recipes = baskets(P), sigma = P.metalMix.substitution;
    const pricesByKind = byAsset(recipes.map((a) => unitCost(a, quoteVector, sigma)));
    const billsByKind = rows.map((r, i) => componentMetal(result.inputs[i]!, P, r.projects.paid, r.materials.grade, bills[t]![i]!));
    const sodium = unitCost(sodiumCell.weights, quoteVector, sigma);
    const usedLi = world.storageBuiltGwh > 0 ? world.batteries.lithiumGwh / world.storageBuiltGwh : 0;
    const dose = (j: number) => {
      const rate = quoteVector[j]!;
      const gram = byAsset(recipes.map((a, k) => a[j]! * (pricesByKind[materialKinds[k]!] / rate) ** sigma));
      const alternate = sodiumCell.weights[j]! * sodiumMetalRatio * (sodium / rate) ** sigma;
      gram.storage = usedLi * gram.storage + (1 - usedLi) * alternate;
      return gram;
    };
    const byMetal = metals.map((_, j) => dose(j));
    const masses = byAsset(materialKinds.map((a) => sum(byMetal.map((v) => v[a]))));
    const saving = P.storage.metalPerKwh * metalUnit *
      ((pricesByKind.storage - sodium * sodiumMetalRatio) * world.design.intensity - (1 - sodiumMetalRatio));
    const threshold = Math.max(0, lithiumBenchmark.reference + (world.storageCostPerKwh * P.lithium.alternativePremium - saving)
      * 1e6 / P.lithium.tonnesPerGwh);
    const delta = world.storageCostPerKwh * P.lithium.alternativePremium - saving
      + (lithiumBenchmark.reference - world.batteries.pricePerTonne) * P.lithium.tonnesPerGwh / 1e6;
    if (!close(world.batteries.switchPrice, threshold) || !close(world.batteries.collectorSaving, saving) ||
        !close(world.batteries.sodiumPremium, delta) || (world.batteries.alternativeGwh > 1e-6 && delta > 1e-6) ||
        (world.batteries.lithiumGwh > 1e-6 && delta < -1e-6)) {
      err('cell-quote', year, 'storage choice ignores actual collector prices');
    }
    const ordered = sum(billsByKind.map(x => metalTotal(x, world.design.intensity)));
    const wires = rows.map(r => lineTonnes(r.energy.lineOrders));
    const lineTotals = [sum(wires.map(x => x.steel)), sum(wires.map(x => x.aluminium)),
      sum(wires.map(x => x.copper)), 0, sum(wires.map(x => x.lead)), 0, 0];
    let proceeds = 0, metalByEquipment = 0;
    if (!close(warehouseOpen, value(world.metals.map((q) => q.openingInventory), usdPerTonne)) ||
        !close(warehouseClose, value(world.metals.map((q) => q.closingInventory), usdPerTonne))) {
      err('warehouse', year, 'national metal stocks disagree with the global inventories');
    }
    for (const [j, x] of world.metals.entries()) {
      const feedstock = x.primary + x.expansion + x.recycled;
      if (!close(x.primary, sum(rows.map((r) => r.materials.legacyTonnes[j]!))) ||
          !close(x.expansion, sum(rows.map(r => r.materials.mineLots.produced[j]!)) / usdPerTonne[j]!)) {
        err('metal-output', year, x.name + ' output differs from operating mines');
      }
      const opening = t ? result.world[t - 1]!.metals[j]!.closingInventory : feedstock * P.metalStockDays / 365;
      if (x.name !== metals[j] || !(x.price > 0) || !close(x.usdPerTonne, usdPerTonne[j]! * x.price) ||
          !close(x.openingInventory, opening) ||
          !close(feedstock + x.openingInventory, x.ordinary + x.equipment + x.closingInventory) ||
          Math.min(x.openingInventory, x.closingInventory, x.primary, x.expansion, x.recycled, x.ordinary, x.equipment) < 0 ||
          !close(x.ordinary + x.equipment, (feedstock + opening) *
            saleFraction(x.price, normalMetal[j]! * P.metalStockDays / 365))) err('metal-tonnes', year, `${x.name} sources, prices and uses do not reconcile`);
      proceeds += x.usdPerTonne * (x.ordinary + x.equipment);
      metalByEquipment += x.usdPerTonne * x.equipment;
      const grams = byMetal[j]!;
      const embodied = sum(billsByKind.map((q) => invoice(q, grams, world.design.intensity)));
      for (const [component, amount] of Object.entries(x.equipmentByUse)) {
        if (!(amount >= 0 && Number.isFinite(amount))) err('metal-use', year, x.name + ' invalid amount in ' + component);
      }
      if (!close(lineTotals[j]!, x.equipmentByUse.transmission)) err('line-materials', year, x.name + ' purchases disagree with line and transformer masses');
      if (!close(sum(Object.values(x.equipmentByUse)), x.equipment)) err('metal-use', year, x.name + ' equipment uses disagree');
      if (!close(embodied, x.equipment * usdPerTonne[j]!)) err('metal-orders', year, `${x.name} embodied in projects disagrees with purchases`);
    }
    if (world.metals.length !== metals.length || !close(metalUnit * proceeds + sum(rows.map((r) => r.lithium.sales)), sum(rows.map((r) => r.income.mineral))) ||
        !close(metalByEquipment, world.equipmentMetalPrice * ordered)) {
      err('metal-receipts', year, 'component sales, machinery orders and mine income disagree');
    }
    const robotQuote = world.robotCost * a.multiplier + P.robotMetal * (pricesByKind.robots - 1) * metalUnit * world.design.intensity;
    if (!close(world.robotPrice, robotQuote)) err('robot-price', year, 'metal and workshop quote do not add to selling price');
    const royalties = sum(rows.map((r) => r.energy.energyRoyalties));
    if (Math.abs(royalties) > 1e-6 * worldGdp) err('energy-trade', year, 'payments for energy made abroad do not sum to zero');
    // AI workers cannot outnumber what the running compute can host.
    const aiWorkers = sum(rows.map((r) => r.aiWorkers));
    const hostable = (sum(rows.map((r) => r.computeGw * r.energy.powered.compute)) * 1e6) / world.computeKwPerWorker;
    if (aiWorkers > hostable * (1 + 1e-5)) err('compute', year, `${aiWorkers.toExponential(3)} AI workers, compute for ${hostable.toExponential(3)}`);

    rows.forEach((r, i) => {
      const iso3 = isoList[i] as string;
      const c = result.inputs[i] as (typeof result.inputs)[number];
      const { legacyTonnes, scheduledTonnes, capacityTonnes, inherited, mineLots, ...materials } = r.materials;
      const numbers = [
        r.pop, r.gdp, r.gni, r.consumption, r.priceIndex, r.ubiPool, r.ubiPerPerson, r.robots, r.aiWorkers, r.computeGw, r.capitalStock, r.currentAccount,
        r.hoursShare, r.energy.travelSavedTwh, r.constructionInProgress, r.budget.debt, r.budget.interest, r.budget.borrowed, r.budget.repaid,
        r.realConsumptionPerPerson, r.wage, r.savings, r.investment, r.publicSpending, r.netForeignAssets, r.productivity,
        ...Object.values(r.income), ...Object.values(r.revenue), ...Object.values(r.energy.demand), ...Object.values(r.energy.supply), ...Object.values(r.uses),
        r.hardwareSales, r.hardwarePurchases, r.emissionsMt, ...Object.values(materials), ...legacyTonnes, ...scheduledTonnes, ...capacityTonnes,
        ...Object.values(inherited), ...Object.values(mineLots).flat(), r.laborForce, r.olderShare, r.additionalSurvivors, r.ubiPotentialPerPerson, r.energy.storageGwh, r.energy.storageCoverage, r.energy.unservedTwh,
        ...Object.values(r.energy.retrofit), ...Object.values(r.energy.capacity), ...Object.values(r.energy.additions), ...Object.values(r.netExports),
      ];
      if (numbers.some((x) => !Number.isFinite(x))) {
        err('not-finite', year, 'a number is NaN or infinite', iso3);
        return;
      }
      if (r.pop <= 0 || r.gni <= 0 || r.consumption <= 0 || r.priceIndex <= 0 || r.capitalStock <= 0) err('non-positive', year, 'population, income, consumption, prices and capital must be positive', iso3);
      if (r.robots < 0 || r.aiWorkers < 0 || r.computeGw < 0 || r.wage < 0 || r.investment < -REL_TOL * r.gni) err('negative-stock', year, 'robots, AI workers, compute, wages and investment cannot be negative', iso3);
      const maxPhysical = P.toggles.earlyRobots ? 0.99 : P.automatableMax;
      const ceiling = c.cognitiveShare * r.cognitiveAdoption + (1 - c.cognitiveShare) * r.physicalAdoption;
      if (!(r.officeAutomated >= 0 && r.officeAutomated <= r.cognitiveAdoption + 1e-9 &&
        r.physicalAutomated >= 0 && r.physicalAutomated <= r.physicalAdoption + 1e-9 &&
        close(r.displacement, c.cognitiveShare * r.officeAutomated + (1 - c.cognitiveShare) * r.physicalAutomated))) {
        err('deployment', year, 'actual work must reconcile to each occupation and its capability', iso3);
      }
      if (!(r.cognitiveAdoption >= 0 && r.cognitiveAdoption <= P.automatableMax + 1e-9 &&
        r.physicalAdoption >= 0 && r.physicalAdoption <= maxPhysical + 1e-9 && r.displacement >= 0 &&
        r.displacement <= ceiling + 1e-9)) err('share-range', year, 'tasks performed beyond demonstrated capability', iso3);
      if (Object.values(r.salary).some((n) => !Number.isFinite(n) || n < 0) ||
          (!t && !close(r.salary.mean, c.pay.mean))) err('earnings', year, 'earnings disagree with calibration', iso3);

      const { jobs } = r;
      const counts = (y: CountryYear) => ({
        office: y.jobs.employed * y.thinkerShare / y.jobs.potential,
        physical: y.jobs.employed * (1 - y.thinkerShare) / y.jobs.potential,
        seeking: y.jobs.unemployment * y.laborForce / y.jobs.potential,
        outside: y.jobs.inactive / y.jobs.potential,
      });
      const now = counts(r), beforeJobs = counts(result.countries[iso3]![t - 1] ?? r);
      const lastJob = result.countries[iso3]![t - 1]?.jobs;
      const expectedTenure = lastJob ? nextTenure({
        office: lastJob.training.office.mix, physical: lastJob.training.physical.mix,
      }, jobs.flows, now) : { office: initialTenure(c.work), physical: initialTenure(c.work) };
      for (const role of ['office', 'physical'] as const) {
        const { mix, productivity, relative, tilt, gradient } = jobs.training[role];
        if (!close(inField(mix, tilt), 0) || !(productivity > 0 && productivity <= 1 + REL_TOL && relative > 0) ||
            !(gradient >= 0 && gradient < 1 && Math.abs(r.payroll.netGradient[role]) < 1) ||
            stages.some(stage => !close(mix[stage], expectedTenure[role][stage]) || !(mix[stage] >= -REL_TOL && Math.abs(tilt[stage]) <= 1 + REL_TOL))) {
          err('learning', year, 'hiring, experience or the pay distribution fails to reconcile', iso3);
        }
      }
      if (!(jobs.potential > 0 && jobs.potential <= r.pop && jobs.inactive >= 0 && jobs.inactive < jobs.potential) ||
          !close(r.laborForce + jobs.inactive, jobs.potential) ||
          !close(jobs.employed / r.laborForce + jobs.unemployment, 1) ||
          !(jobs.exposed >= 0 && jobs.exposed <= 1 && jobs.unemployment >= 0 && jobs.unemployment < 1) ||
          !close((jobs.officeFit / jobs.training.office.relative) ** P.jobChoice * r.thinkerShare, c.cognitiveShare) ||
          !close((jobs.physicalFit / jobs.training.physical.relative) ** P.jobChoice * (1 - r.thinkerShare), 1 - c.cognitiveShare) ||
          !close(jobs.officeHours, jobs.officeSchedule * c.work.office) ||
          !close(jobs.physicalHours, jobs.physicalSchedule * c.work.physical) ||
          !close(r.hoursShare, r.thinkerShare * jobs.officeSchedule + (1 - r.thinkerShare) * jobs.physicalSchedule) ||
          [jobs.officeSchedule, jobs.physicalSchedule].some((x) => !(x > 0 && x <= 1)) ||
          (!t && !close(jobs.unemployment, c.work.unemployment)) ||
          roles.some((key) => !close(sum(Object.values(jobs.flows[key])), beforeJobs[key]) ||
            !close(sum(roles.map((source) => jobs.flows[source][key])), now[key]) ||
            roles.some((source) => !(jobs.flows[source][key] >= -1e-12)))) {
        err('job-transitions', year, 'employment, searches, hours or changes of occupation do not reconcile', iso3);
      }
      const origin = result.countries[iso3]![Math.max(0, t - careerYears)]!;
      const ages = year - origin.year;
      const base = counts(origin);
      const career = r.career;
      if (career.from !== origin.year || (['office', 'physical'] as const).some(role => {
        const path = career[role];
        return !close(path.workers, base[role] * origin.jobs.potential) || !close(path.gross, origin.salary[role]) ||
          !close(sum(roles.map(k => path[k])), 1) || roles.some(k => !(path[k] >= -1e-10)) ||
          !(path.uninterrupted >= -1e-10 && path.uninterrupted <= path.office + path.physical + 1e-10) ||
          !(path.yearsPaid >= path.uninterrupted * ages - 1e-8 && path.yearsPaid <= ages + 1e-8) ||
          (['office', 'physical'] as const).some(k => path[k] > 0 && (!close(sum(Object.values(path.tenure[k])), 1) ||
            stages.some(stage => !(path.tenure[k][stage] >= -REL_TOL)))) ||
          (ages === 0 && !close(path[role], 1));
      }) || roles.some(k => base.office * career.office[k] + base.physical * career.physical[k] > now[k] + 1e-8)) {
        err('career-paths', year, 'worker histories disagree with starting or current occupation counts', iso3);
      }
      const grossTasks = r.grossGeneralOutput * (1 - P.capitalShare);
      const localBill = r.grossGeneralOutput - grossTasks * r.officeTaskShare * r.officeAutomated;
      if (!(r.afterLeases > 0 && r.afterLeases <= 1) ||
          !close(localBill * r.afterLeases + r.energy.sites.paid, localBill)) {
        err('lease-income', year, 'site payments do not reconcile to production income', iso3);
      }
      const taskBill = grossTasks * r.afterLeases;
      if (!(r.officeTaskShare > 0 && r.officeTaskShare < 1) ||
          !close(r.payThinking * jobs.employed * r.thinkerShare, taskBill * r.officeTaskShare * (1 - r.officeAutomated)) ||
          !close(r.payPhysical * jobs.employed * (1 - r.thinkerShare), taskBill * (1 - r.officeTaskShare) * (1 - r.physicalAutomated))) {
        err('task-pay', year, 'human payroll does not reconcile to the value and automation of each kind of task', iso3);
      }
      const pay = r.payroll, office = pay.officeEmployees / pay.employees;
      invalidDistribution(r.payBands, year, iso3);
      // Reconstruct take-home pay directly from individual checks, independently
      // of the government's calibrated payroll coverage.
      for (const role of ['office', 'physical'] as const) {
        const profile = c.pay.profile?.[role] ?? [1];
        const expected = profile.reduce((s, factor) => {
          const gross = factor * r.salary[role];
          const rate = c.pay.taxation ? personalRate(gross / (r.salary.mean || 1), c.pay.taxation) : r.ordinaryTax;
          return s + gross * (1 - rate);
        }, 0) / profile.length;
        if (!close(expected, pay.net[role])) err('pay-band-tax', year, 'net pay differs from the employee schedule', iso3);
      }
      if (!(office >= 0 && office <= 1 && pay.employees > 0 && pay.employees <= r.jobs.employed * (1 + REL_TOL)) ||
          !(pay.personal >= 0 && pay.personal <= pay.covered && pay.covered <= r.income.human * (1 + REL_TOL)) ||
          !close(pay.effective * r.income.human, pay.personal + (r.income.human - pay.covered) * r.ordinaryTax) ||
          [r.salary, pay.net].some((x) => !close(x.mean, office * x.office + (1 - office) * x.physical)) ||
          (['office', 'physical', 'mean'] as const).some((k) =>
            !close(pay.net[k], r.salary[k] * (1 - pay.rate[k])) || pay.net[k] < 0 || pay.rate[k] < -1e-10)) {
        err('payroll', year, 'employee counts, earnings or deductions disagree', iso3);
      }

      // Energy: what is used must be supplied, from capacity that exists, on land that exists.
      const e = r.energy;
      const requiredReturn = P.requiredReturn + P.riskPremiumMax * (1 - c.fiscalCapacity) ** 1.5 +
        world.borrowing.treasury + world.borrowing.spread;
      if (!(Number.isFinite(e.newSupplyYears) && e.newSupplyYears >= 1 - 1e-10 &&
            Number.isFinite(e.newSupplyCarryPerMwh) && close(e.projectReturn, requiredReturn)) ||
          e.newSupplyCarryPerMwh * requiredReturn < -1e-8 ||
          (requiredReturn >= 0 && e.newSupplyCostPerMwh + 1e-7 < e.newSupplyCarryPerMwh + e.scarcityPerMwh)) {
        err('project-finance', year, 'connection price misses its construction delay or required return', iso3);
      }
      // The completed efficiency equipment is the only source of these
      // reductions. Reconcile its invoice and its electricity saving.
      const retrofit = e.retrofit;
      const previous = result.countries[iso3]![t - 1];
      const stock = previous ? previous.energy.retrofit.stock * (1 - P.processing.wear) + previous.projects.completed.retrofit : 0;
      const charge = processingCapital(r.projects.paid, r.materials.grade, P);
      const spend = charge ? r.uses.processing * r.projects.paid.retrofit / charge : 0;
      const { elasticity: elasticityE, pricePerKwh } = P.retrofits;
      const shape = elasticityE === 0 ? 0 : (1 - elasticityE) / elasticityE;
      const relativeCost = retrofit.referenceTwh ? stock * (P.processing.wear + P.requiredReturn) / (retrofit.referenceTwh * 1e9 * pricePerKwh) : 0;
      const intensity = shape ? (1 + shape * relativeCost) ** (-1 / shape) : 1;
      if (!close(retrofit.stock, stock) || !close(retrofit.investment, spend) ||
          !(retrofit.intensity > 0 && retrofit.intensity <= 1) || !close(retrofit.intensity, intensity) ||
          !close((e.demand.production + retrofit.avoidedTwh) * intensity, e.demand.production)) {
        err('retrofits', year, 'upgrade spending, commissioning or power savings differ', iso3);
      }
      const used = sum(Object.values(e.demand));
      const supplied = sum(Object.values(e.supply));
      if (Math.abs(used - supplied) > 1e-6 * Math.max(used, 1)) err('energy-balance', year, `uses ${used.toFixed(2)} TWh but supplies ${supplied.toFixed(2)}`, iso3);
      if (Object.values(e.powered).some((x) => !(x >= 0 && x <= 1)) ||
          !close(e.demand.robots, r.robots * e.machineUtilisation * P.robotKwhPerYear / 1e9) ||
          e.demand.compute > r.computeGw * e.powered.compute * P.computeTwhPerGw + 1e-8) {
        err('energy-dispatch', year, 'machine run times disagree with their metered loads', iso3);
      }
      if (e.machineUtilisation < 0 || e.machineUtilisation > 1) err('share-range', year, `machine utilisation ${e.machineUtilisation}`, iso3);
      if (r.laborForce <= 0 || r.laborForce > r.pop || r.olderShare < 0 || r.olderShare > 1 || r.additionalSurvivors < 0) err('population', year, 'invalid workforce or age structure', iso3);
      const saved = P.homeEnergyShare * c.energyTwh * world.processIntensity * P.workEnergyShare *
        jobs.employed / (c.laborForce * (1 - c.work.unemployment)) * (1 - r.hoursShare);
      const paused = P.homeEnergyShare * c.energyTwh * world.processIntensity * P.workEnergyShare * jobs.inactive / c.laborForce;
      if (!(r.hoursShare > 0 && r.hoursShare <= 1) || !close(e.travelSavedTwh, saved) || !close(e.travelPausedTwh, paused) ||
        !close(r.income.human, jobs.employed * r.wage) ||
        !close(r.wage, r.payThinking * r.thinkerShare + r.payPhysical * (1 - r.thinkerShare))) {
        err('work-hours', year, 'hours, travel energy or labor earnings disagree', iso3);
      }
      if ([...Object.values(e.demand), ...Object.values(e.supply), ...Object.values(e.additions), e.storageGwh, e.storageBuiltGwh, e.unservedTwh].some((x) => x < -1e-8)) {
        err('energy-negative', year, 'negative power, storage or installation', iso3);
      }
      for (const key of ['existingClean', 'solar', 'remote', 'wind', 'fusion', 'geothermal', 'imported', 'fossil'] as const) {
        const extra = key === 'solar' ? e.season.direct : key === 'wind' ? e.season.windDay + e.season.windNight : key === 'remote' || key === 'imported' ? e.season[key] : 0;
        if (e.supply[key] > e.capacity[key] * (1 + REL_TOL) + extra + 1e-9) err('energy-capacity', year, `${key} supplies ${e.supply[key].toFixed(2)} TWh from ${e.capacity[key].toFixed(2)} of capacity`, iso3);
      }
      const sent = sum(e.links.map((x) => (x.used - x.daylight) * x.sent / x.delivered));
      const cells = (e.supply.solar - e.season.direct + e.supply.wind - e.season.windDay - e.season.windNight + sent) * 1000 * P.storage.hours / 8760;
      if (cells > e.storageGwh * (1 + REL_TOL) + 1e-9) err('storage-shortfall', year, 'variable generation exceeds installed firming storage', iso3);
      const season = e.season;
      const extra = season.direct + season.remote + season.imported;
      if (extra > season.potential * (1 + REL_TOL) + 1e-8 ||
          !close(sum(e.links.map((x) => x.daylight)), season.remote + season.imported) ||
          season.monthly.length !== 12 || !close(calendarMean(season.monthly) * (e.unservedTwh + supplied), supplied) ||
          !close(season.nightUnservedTwh, (1 - season.night) * (e.unservedTwh + supplied) * P.storage.hours / 24)) {
        err('energy-season', year, 'daytime supply, lines or monthly loads disagree', iso3);
      }
      if (!close(e.essentialShortfallTwh, season.priorityDay + season.priorityNight) ||
          e.essentialShortfallTwh + 1e-6 < Math.max(0, e.essentialTwh - supplied) ||
          e.essentialShortfallTwh > e.unservedTwh + 1e-6 ||
          (e.essentialShortfallTwh > 1e-8 && e.regime !== 'essential_shortfall')) {
        err('energy-priority', year, 'unmet priority loads do not match energy delivered', iso3);
      }
      if (e.regime === 'essential_shortfall') warn('essential-shortfall', year, 'power is rationed even for homes and essential industry', iso3);
      const remote = c.solarSites?.remoteTwh ?? 0;
      const domestic = sum(e.links.filter((x) => x.from === iso3).map((x) => x.sent));
      const local = e.capacity.solar + e.hostedTwh + domestic - e.remoteSourceTwh;
      if (e.remoteSourceTwh > remote * (1 + REL_TOL) + 1e-8 ||
          local > (c.solarPotentialTwh - remote) * (1 + REL_TOL) + 1e-8) {
        err('land', year, 'solar at home or hosted exceeds available sites in its zone', iso3);
      }
      if (e.capacity.wind > c.windPotentialTwh * (1 + REL_TOL) + 1e-9) err('land', year, 'wind capacity exceeds the potential', iso3);
      if (e.solarLandKm2 > (1 + REL_TOL) * c.landKm2) err('land', year, `solar farms cover ${((e.solarLandKm2 / c.landKm2) * 100).toFixed(0)}% of the country`, iso3);
      if (!P.toggles.fusion && e.capacity.fusion > 0) err('fusion', year, 'fusion capacity without the fusion toggle', iso3);

      const prev = result.countries[iso3]![t - 1];
      const available = prev ? prev.energy.geothermalRemaining - prev.projects.paid.geothermal :
        (c.geothermal ?? []).reduce((s, b) => s + b.gw, 0) * P.geothermal.access * P.geothermal.capacityFactor * 8.76;
      if (!close(e.geothermalRemaining, available) || r.projects.paid.geothermal > available + REL_TOL ||
          !close(e.additions.geothermal, r.projects.completed.geothermal)) {
        err('geothermal', year, 'site reservation, potential or commissioning mismatch', iso3);
      }
      const m = r.materials;
      const lots = m.mineLots, previousLots = prev?.materials.mineLots;
      const { wear, oreElasticity } = P.processing;
      let orderCost = 0, orderLoad = 0, mineTwh = 0;
      const mix = newDeposits(c);
      let mismatch = !close(sum(lots.proposed), m.mineRequests) ||
        !close(sum(lots.active), m.mineCapacity) || !close(sum(lots.produced), m.secondary) ||
        !close(sum(lots.extracted), m.cumulativeExtraction) || !close(sum(lots.pending), r.projects.pending.mines) ||
        !close(sum(lots.paid), r.projects.paid.mines) || !close(sum(lots.completed), r.projects.completed.mines);
      for (let j = 0; j < metals.length; j++) {
        const active = lots.active[j]!, pending = lots.pending[j]!, extracted = lots.extracted[j]!;
        const proposed = lots.proposed[j]!, paid = lots.paid[j]!, built = lots.completed[j]!, output = lots.produced[j]!;
        const quantity = r.projects.paid.mines > 0 ? paid : proposed;
        const total = r.projects.paid.mines || m.mineRequests;
        const share = total > 0 ? quantity / total : mix[j]!;
        const reserve = deposits[i]![j]!, offset = extracted / reserveYears[j]!;
        const factor = blockGrade(offset + active * (1 - wear) + pending, quantity, reserve, oreElasticity);
        orderCost += share * factor;
        orderLoad += share * factor * mineEnergy[j]!;
        mineTwh += output * blockGrade(offset, active, reserve, oreElasticity) * mineEnergy[j]! / 1e9;
        if (!(Math.min(active, pending, extracted, proposed, paid, built, output) >= 0) ||
            output > active * e.powered.expansion * (1 + REL_TOL) + 1e-8 ||
            built > (pending + paid) * (1 + REL_TOL) + 1e-8 ||
            paid > proposed * (1 + REL_TOL) + 1e-8 ||
            !close(active, previousLots ? previousLots.active[j]! * (1 - wear) + previousLots.completed[j]! : 0) ||
            !close(extracted, previousLots ? previousLots.extracted[j]! + previousLots.produced[j]! : 0) ||
            !close(pending + (previousLots?.completed[j] ?? 0), previousLots ? previousLots.pending[j]! + previousLots.paid[j]! : 0)) mismatch = true;
      }
      if (mismatch || !close(orderCost, m.grade) || !close(r.projects.connections.mines.need, orderLoad * r.projects.paid.mines / 1e9)) {
        err('mine-lots', year, 'mine construction, ore use or power disagrees with metal-specific contracts', iso3);
      }
      if (!close(m.syntheticFood * P.foodKwhPerDollar / 1e9, e.demand.syntheticFood) || !close(m.conventionalTwh + r.lithium.miningTwh + m.recyclingTwh + mineTwh, e.demand.mining)) {
        err('processing-energy', year, 'mining or food throughput lacks the corresponding electricity', iso3);
      }
      const f = r.foodProject;
      if (!(f.first >= 0 && f.equipment > 0 && f.power >= 0 && f.order >= 0) ||
          !Number.isFinite(f.first + f.equipment + f.power + f.order) ||
          (f.order > 0 && (!P.toggles.energyToCalories || f.equipment + f.power >= f.first)) ||
          r.projects.paid.food > f.order * (1 + REL_TOL) + 1e-7 ||
          !(m.foodScheduled >= 0 && m.foodScheduled <= m.foodCapacity * (1 + REL_TOL)) ||
          !close(m.syntheticFood, m.foodScheduled * e.powered.food) ||
          !close(m.foodCapacity, prev ? prev.materials.foodCapacity * (1 - P.processing.wear) + prev.projects.completed.food : 0)) {
        err('food-investment', year, 'food orders, installed plants or economic bids disagree', iso3);
      }
      if ((!P.toggles.energyToCalories && m.foodCapacity > 0) || m.syntheticFood > m.foodCapacity * (1 + REL_TOL) || m.secondary > m.mineCapacity * (1 + REL_TOL)) {
        err('processing-capacity', year, 'production exceeds funded processing plant', iso3);
      }
      const scrap = P.recoveryRate * m.equipmentRetired;
      const opening = scrapAccount(m.inUse, m.awaitingRecovery, scrap, P);
      if (!close(m.scrapAvailable, opening.available) ||
          !close(m.recovered, opening.available * e.powered.recycling)) err('scrap', year, 'scrap and recovered metal disagree', iso3);
      const delivered = legacyMines[i]!.at(t).commission;
      if (!close(m.inherited.copper, delivered.copper) || !close(m.inherited.lithium, delivered.lithium) ||
          !close(m.inherited.book, delivered.book)) err('mining-pipeline', year, 'pre-existing mining projects did not commission as scheduled', iso3);
      if (!close(value(m.legacyTonnes, usdPerTonne), m.conventional) ||
          !close(value(m.capacityTonnes, usdPerTonne), m.conventionalCapacity) ||
          m.legacyTonnes.length !== metals.length || m.scheduledTonnes.length !== metals.length || m.capacityTonnes.length !== metals.length ||
          m.scheduledTonnes.some((q, j) => !(q >= 0 && q <= m.capacityTonnes[j]! * (1 + REL_TOL) + 1e-8) ||
            !close(q * e.powered.primary, m.legacyTonnes[j]!))) {
        err('mine-output', year, 'production exceeds capacity or differs from component tonnes', iso3);
      }
      const received = sum(m.legacyTonnes.map((q, j) => q * usdPerTonne[j]! * quoteVector[j]!));
      if (!close(m.minePrice * m.conventional, received) ||
          !close(m.expansionPrice * m.secondary, value(lots.produced, quoteVector))) err('mine-quote', year, 'local ore receipts do not reflect local mineral mix', iso3);
      if (m.conventional > m.conventionalCapacity * e.powered.primary * (1 + REL_TOL) ||
          !close(m.equipmentUse, invoice(billsByKind[i]!, masses, world.design.intensity))) err('metal-capacity', year, 'mines or hardware bills disagree', iso3);
      const ledger = r.projects;
      const tender = r.robotOrders;
      const unitCounts = [...robotStages.map(k => tender[k]), ledger.paid.robots];
      if (unitCounts.some((q, j) => !(q >= 0 && Number.isFinite(q)) || (j > 0 && q > unitCounts[j - 1]! * (1 + REL_TOL) + 1e-7)) ||
          !close(tender.contracted, tender.bid * world.build.auction.volume) ||
          !(tender.machine >= 0 && tender.generation >= 0 && tender.demandTwh >= 0) ||
          !Number.isFinite(tender.machine + tender.generation + tender.demandTwh + tender.spareTwh) ||
          tender.machine * tender.affordable + tender.generation * 1e9 * tender.demandTwh >
            r.financing.budget * (1 + REL_TOL) + 1e-5 ||
          tender.demandTwh < ledger.connections.robots.need * (1 - REL_TOL) - 1e-8) {
        err('robot-orders', year, 'robot orders or associated electricity exceed an earlier offer', iso3);
      }
      const completed = ledger.completed;
      const contracts = loads.map(k => ledger.connections[k]);
      const dispatchable = (quantity: number, available: number) => quantity <= available * (1 + REL_TOL) + 1e-8;
      const orders = e.gridOrders;
      if (!(orders.requested >= 0 && orders.creditOnly >= 0 && orders.expected >= 0) ||
          !dispatchable(orders.creditOnly, orders.requested) || !dispatchable(orders.expected, orders.requested) ||
          !dispatchable(gridOutput(ledger.paid), orders.requested)) {
        err('grid-orders', year, 'estimated or actual purchases exceed available power projects', iso3);
      }
      if (contracts.some(x => Object.values(x).some(v => !Number.isFinite(v) || v < 0) ||
          !close(x.need, x.spare + x.ordered + x.earlier + x.leased + x.exposed)) ||
          !dispatchable(sum(contracts.map(x => x.earlier)), gridOutput(ledger.pending)) ||
          !dispatchable(sum(contracts.map(x => x.ordered)), gridOutput(ledger.paid)) ||
          !dispatchable(sum(contracts.map(x => x.leased)), e.demand.production) ||
          !close(ledger.connections.compute.need, ledger.paid.compute * P.computeTwhPerGw) ||
          !close(ledger.connections.food.need, ledger.paid.food * P.foodKwhPerDollar / 1e9) ||
          !close(ledger.robotLead, leadTime('robots', ledger.timeFactor, P) + ledger.connections.robots.wait)) {
        err('project-power', year, 'power sources or dates do not match equipment orders', iso3);
      }
      if (!close(completed.thermal + completed.coalPlant + e.inherited.thermal + e.inherited.coalPlant, e.additions.fossil) ||
          !close(e.additions.existingClean, e.inherited.clean) ||
          !close(ledger.paid.structures, r.uses.structures) || !close(ledger.paid.storage, e.storageBuiltGwh) ||
        !close(completed.fusion, e.additions.fusion) || !close(ledger.paid.fusion, e.fusionStarted)) {
        err('orders', year, 'construction order does not match the invoice or delivery', iso3);
      }
      for (const key of assets) {
        const ready = ledger.completed[key], ordered = ledger.paid[key], wip = ledger.pending[key];
        if (!Number.isFinite(ready + wip + ordered) || Math.min(ready, wip, ordered) < -1e-7 ||
            ready > (ordered + wip) * (1 + REL_TOL) + 1e-7) err('order-stock', year, `invalid ${key} order`, iso3);
        if (leadTime(key, ledger.timeFactor, P) >= 2 && ready > wip * (1 + REL_TOL) + 1e-7) {
          err('early-delivery', year, `premature ${key} delivery`, iso3);
        }
      }
      const food = r.food, source = foodSource(iso3);
      if (!(food.farm > 0 && food.farm < 1 && food.fill >= 0 && food.fill <= 1) ||
          !(food.home >= 0 && food.quantity >= food.home && food.production >= food.home && food.production >= m.syntheticFood) ||
          !close(food.retail, 1 - food.farm + food.farm * world.prices.food) ||
          !close(food.production * world.prices.food, r.income.food) ||
          Math.abs((food.production - food.quantity) * world.prices.food - r.netExports.food) > REL_TOL * r.gni ||
          (source.calories ? !(food.calories && food.calories > 0) : food.calories !== null) ||
          (source.protein ? !(food.protein && food.protein > 0) : food.protein !== null) ||
          (source.basket ? !close((food.cost ?? 0) * r.priceIndex, source.basket.value * openingPrice * food.retail) : food.cost !== null)) {
        err('food-market', year, 'farm income, retail cost and food availability disagree', iso3);
      }
      const funding = r.financing;
      const draw = Math.max(0, -r.currentAccount);
      const issue = funding.position;
      const terms = [funding.budget, funding.yield, funding.hurdle, funding.assets, funding.depth, funding.scarcity,
        funding.requested, funding.sought, r.crossBorder.fundingIn, r.crossBorder.fundingOut];
      if (issue.phase === 'issuing') terms.push(issue.debt, issue.service, issue.equity, issue.share, 1 - issue.share);
      if (issue.phase === 'holding') terms.push(issue.value);
      if (!Number.isFinite(funding.revaluation) || terms.some((x) => !Number.isFinite(x) || x < 0) || funding.hurdle <= 0 ||
          !close(funding.assets, Math.max(0, position(issue))) ||
          (issue.phase !== 'issuing' && r.crossBorder.fundingOut > 0) ||
          (issue.phase !== 'holding' && r.crossBorder.fundingIn > 0) ||
          r.investment > funding.requested + REL_TOL * r.gni || draw > funding.sought + REL_TOL * r.gni ||
          Math.abs(r.savings - r.investment - r.currentAccount) > REL_TOL * r.gni ||
          (!P.externalScale && Math.abs(r.currentAccount) > REL_TOL * r.gni)) {
        err('project-finance', year, 'project cost, domestic saving and cross-border funding do not reconcile', iso3);
      }
      const account = r.uses;
      if (r.investment === 0 && assets.some((kind) => r.projects.paid[kind] !== 0)) {
        err('unfunded-project', year, 'equipment was ordered without financing', iso3);
      }
      if (!close(account.processing + account.compute + account.energy + account.robots + account.structures, r.investment)) err('investment', year, 'investment spending by asset does not sum to total', iso3);
      if (!close(r.netExports.hardware, r.hardwareSales - r.hardwarePurchases) || !close(r.netExports.power, e.energyRoyalties)) err('hardware-trade', year, 'equipment or energy trade disagrees with payments', iso3);
      // Income by source adds up to national income; output is consumed, invested or sold abroad.
      const incomeSum = sum(Object.values(r.income));
      if (Math.abs(incomeSum - r.gni) > REL_TOL * r.gni) err('income-sum', year, `income by source sums to ${incomeSum.toExponential(4)}, GNI is ${r.gni.toExponential(4)}`, iso3);
      const usesGap = r.gdp - (r.consumption + r.investment + r.uses.netExports);
      if (Math.abs(usesGap) > 1e-5 * r.gni) err('uses-of-output', year, `GDP − consumption − investment − net exports = ${((usesGap / r.gni) * 100).toExponential(2)}% of GNI`, iso3);
      const saving = r.windfall;
      const exposed = r.gni - r.income.shelter;
      const response = exposed > 0 ? Math.min(1, saving.shock / exposed) : 0;
      const savingTarget = Math.max(0, saving.base + Math.max(0, P.windfall.saving - saving.base) * response);
      if (!Number.isFinite(saving.shock) || !(saving.rate >= 0 && saving.rate <= 1) ||
          !close(saving.rate, savingTarget) || saving.shock * (saving.rate - saving.base) < 0) {
        err('windfall', year, 'commodity income and saving response disagree', iso3);
      }
      const savingGap = r.gni + r.transfers - r.consumption - r.savings;
      if (Math.abs(savingGap) > 1e-5 * r.gni) err('saving', year, `income − consumption − saving = ${((savingGap / r.gni) * 100).toExponential(2)}% of GNI`, iso3);

      // External accounts: trade + income from abroad + transfers = net lending abroad.
      const tradeBalance = GOODS.reduce((s, g) => s + r.netExports[g], 0);
      const gap = tradeBalance + r.foreignIncome + r.transfers - r.currentAccount;
      if (Math.abs(gap) > 1e-5 * r.gni) err('external-balance', year, `trade balance + foreign income + transfers − current account = ${((gap / r.gni) * 100).toExponential(2)}% of GNI`, iso3);
      if (r.netExports.general > (r.grossGeneralOutput + r.income.makers) * (1 + REL_TOL)) err('export-feasibility', year, 'exports more general output than it produces', iso3);

      // Fiscal: nothing negative, UBI only from a surplus, revenue below income.
      const revenue = sum(Object.values(r.revenue));
      if (Object.values(r.revenue).some((x) => x < 0)) err('negative-revenue', year, 'a revenue line is negative', iso3);
      const surplus = Math.max(0, revenue - r.publicSpending);
      const b = r.budget;
      const before = result.countries[iso3]![t - 1];
      const lastDebt = before ? before.budget.debt + before.budget.borrowed - before.budget.repaid : c.publicDebtShare * c.gdp;
      const financing = financingLimit(c, b.debt, before?.gdp ?? c.gdp, t, P, expectedRates.coupon);
      const cashTolerance = REL_TOL * Math.max(1, r.gdp);
      if (!close(b.debt, lastDebt) || !close(b.interest, financing.interest) || b.debt < 0 ||
          b.borrowed < 0 || b.borrowed > financing.limit + cashTolerance || b.repaid < 0 || b.repaid > b.debt + cashTolerance ||
          b.interest > r.publicSpending + cashTolerance || b.borrowed > Math.max(0, r.publicSpending - revenue) + cashTolerance) {
        err('public-debt', year, 'public debt service, rollover or new borrowing disagrees with the budget', iso3);
      }
      if (Math.abs(r.serviceShortfall - Math.max(0, r.publicSpending - revenue - b.borrowed)) > cashTolerance ||
        Math.abs(r.income.shelter - P.shelterShare * r.consumption) > cashTolerance) {
        err('services', year, 'financed services or housing spending do not reconcile', iso3);
      }
      const rollout = ubiPayoutFraction(r.ubiProgram, { triggerDisplacement: P.ubiTriggerDisplacement, phaseInYears: P.ubiPhaseInYears });
      const contribution = P.ubiShareOfSurplus * rollout * surplus;
      if (Math.abs(r.ubiPool - r.transfers - contribution) > cashTolerance ||
          Math.abs(b.repaid - Math.min(b.debt, surplus - contribution)) > cashTolerance) {
        err('budget-allocation', year, 'debt repayment or UBI contribution exceeds the remaining surplus', iso3);
      }
      if (before) {
        const opening = result.countries[iso3]![0]!;
        const population = r.pop / opening.pop;
        const age = (1 + P.olderServicePremium * r.olderShare) / (1 + P.olderServicePremium * opening.olderShare);
        const serviceGrowth = Math.max(1, before.realConsumptionPerPerson / opening.realConsumptionPerPerson) ** P.serviceIncomeElasticity;
        const target = (opening.publicSpending - opening.budget.interest) * population * r.priceIndex * age * serviceGrowth + b.interest;
        if (Math.abs(r.publicSpending - target) > cashTolerance) err('service-index', year, 'budget misses the indexed cost of public services', iso3);
      }
      if (r.ubiPool - r.transfers > P.ubiShareOfSurplus * surplus + REL_TOL * r.gni ||
          Math.abs(r.ubiPool - r.ubiPerPerson * r.pop * r.priceIndex) > REL_TOL * r.gni) err('ubi-budget', year, 'real payments or net contribution do not reconcile', iso3);
      if (r.ubiPool < 0 || (!P.toggles.blocPooling && r.ubiPool > P.ubiShareOfSurplus * surplus * (1 + REL_TOL) + 1e-6 * r.gni)) {
        err('ubi-unfunded', year, `UBI ${r.ubiPool.toExponential(3)} exceeds ${P.ubiShareOfSurplus} of the budget surplus ${surplus.toExponential(3)}`, iso3);
      }
      if (revenue > r.gni) err('revenue-exceeds-income', year, 'the state collects more than national income', iso3);
      if (r.income.structures < 0) warn('negative-capital-income', year, 'fuel and metal bills exceed what buildings and equipment earn', iso3);

      if (t > 0) {
        const before = (result.countries[iso3] as CountryYear[])[t - 1] as CountryYear;
        const change = r.realConsumptionPerPerson / before.realConsumptionPerPerson - 1;
        if (change < -0.25 || change > 1.5) warn('consumption-jump', year, `real consumption per person changes ${(change * 100).toFixed(0)}% in one year`, iso3);
        const order = { none: 0, phase_in: 1, active: 2 } as const;
        if (order[r.ubiProgram.state] < order[before.ubiProgram.state]) err('ubi-regress', year, `UBI programme went from ${before.ubiProgram.state} to ${r.ubiProgram.state}`, iso3);
        // The flow ledger accumulates saving. Marked claims also reflect
        // a price change on units held before the trade.
        const marked = position(issue) - position(before.financing.position) - before.currentAccount - before.financing.revaluation;
        if (Math.abs(marked) > 1e-6 * r.gni) err('foreign-valuation', year, 'international positions disagree with flows and price gains', iso3);
        const drift = r.netForeignAssets - before.netForeignAssets - before.currentAccount;
        if (Math.abs(drift) > 1e-6 * r.gni) err('foreign-assets', year, 'net foreign assets changed by more than last year\'s current account', iso3);
        for (const key of ['existingClean', 'solar', 'remote', 'wind', 'fusion', 'geothermal', 'imported', 'fossil'] as const) {
          const wear = key === 'geothermal' ? 1 / P.geothermal.lifetime : P.energyWear;
          const expected = before.energy.capacity[key] * (1 - wear) + before.energy.additions[key];
          if (Math.abs(e.capacity[key] - expected) > REL_TOL * Math.max(expected, 1)) err('plant-stock', year, `${key} capacity disagrees with retirements and paid additions`, iso3);
        }
        for (const k of assets) {
          const prior = before.projects;
          const unsettled = prior.pending[k] + prior.paid[k] - prior.completed[k];
          if (Math.abs(ledger.pending[k] - unsettled) > REL_TOL * Math.max(1, unsettled) + 1e-12 * (prior.paid[k] + prior.pending[k])) {
            err('pipeline', year, `unreconciled ${k} orders`, iso3);
          }
        }
        if (!close(r.robots, before.robots * (1 - P.depreciation.robots) + before.projects.completed.robots) ||
            !close(r.computeGw, before.computeGw * (1 - P.depreciation.compute) + before.projects.completed.compute) ||
            !close(m.cumulativeExtraction, before.materials.cumulativeExtraction + before.materials.secondary)) {
          err('asset-stock', year, 'stocks or cumulative extraction inconsistent with deliveries', iso3);
        }
        const previousPlants = before.materials;
        if (!close(m.warehouseOpen, previousPlants.warehouseClose) || m.warehouseClose < 0) {
          err('warehouse', year, 'stored metal did not carry over to the next year', iso3);
        }
        if (!close(m.installedMetal + m.metalInProgress, previousPlants.installedMetal +
            previousPlants.metalInProgress + previousPlants.equipmentUse - previousPlants.equipmentRetired)) {
          err('equipment-metal', year, 'equipment metal stocks do not match purchases and disposals', iso3);
        }
        // The waiting stock is summed across seven metals separately.
        // When almost all scrap is processed, subtracting two large
        // rounded totals loses digits. Allow a few ulps of the inputs
        // while keeping the tighter relative test on the small balance.
        const residue = previousPlants.scrapAvailable - previousPlants.recovered;
        const roundoff = 16 * Number.EPSILON * (previousPlants.scrapAvailable + previousPlants.recovered);
        if (!close(m.inUse, previousPlants.inUse * (1 - 1 / P.ordinaryMetal.life) + previousPlants.ordinaryUse) ||
            !close(m.conventionalExtracted, previousPlants.conventionalExtracted + previousPlants.conventional) ||
            (!close(m.awaitingRecovery, residue) && Math.abs(m.awaitingRecovery - residue) > roundoff)) {
          err('material-stock', year, 'mining, in-use stock and recycling flows disagree', iso3);
        }
        if (!close(m.mineCapacity, previousPlants.mineCapacity * (1 - P.processing.wear) + previousPlants.mineAdditions) ||
          !close(m.foodCapacity, previousPlants.foodCapacity * (1 - P.processing.wear) + previousPlants.foodAdditions)) {
          err('processing-stock', year, 'processing capacity disagrees with investment and retirement', iso3);
        }
        const queued = before.energy.fusionUnderConstruction + before.energy.fusionStarted - before.energy.additions.fusion;
        if (!close(e.fusionUnderConstruction, queued)) err('fusion-queue', year, 'orders and reactor queue disagree', iso3);
        const storageExpected = before.energy.storageGwh * (1 - P.storage.wear) + before.projects.completed.storage;
        if (Math.abs(e.storageGwh - storageExpected) > REL_TOL * Math.max(1, storageExpected)) err('storage-stock', year, 'battery stock disagrees with wear and additions', iso3);
        const buildingSurvival = 1 - (c.fixedAssets?.wear ?? P.depreciation.structures);
        const stockExpected = before.capitalStock * buildingSurvival + before.constructionInProgress + before.uses.structures;
        if (!close(r.capitalStock + r.constructionInProgress, stockExpected) ||
            !close(r.capitalStock, before.capitalStock * buildingSurvival + before.projects.completed.structures)) {
          err('building-stock', year, 'assets and unfinished construction disagree with investment and depreciation', iso3);
        }
      }
    });

    // With pooling the world as a whole must still be funded.
    if (P.toggles.blocPooling) {
      const pool = sum(rows.map((r) => r.ubiPool));
      const surplus = sum(rows.map((r) => Math.max(0, sum(Object.values(r.revenue)) - r.publicSpending)));
      if (pool > P.ubiShareOfSurplus * surplus * (1 + REL_TOL)) err('ubi-unfunded', year, 'pooled UBI exceeds the pooled surplus');
    }
  });

  return issues;
}
