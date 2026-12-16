import type { SolarDispatch } from './seasonal';
import type { SolarSites } from './solar';
import type { Valuation } from '../data/multiples';
import type { FuelBalance, FuelMarket } from './fuel';
import type { ByFuel, FuelReport } from '../data/fuels';
import type { WorkBenchmark } from '../data/work';
import type { JobAccount } from './employment';
import type { RetrofitAccount } from './retrofits';
import type { WindResources, WindReport } from './wind';
import type { ResourceSaving } from './windfall';
import type { Payroll } from './payroll';
import type { ownershipBenchmark } from '../data/ownership';
import type { FoodProject } from './food-plants';
import type { FoodYear } from './food-demand';
import type { Placement } from './international';
import type { CrossBorder } from './finance';
import type { Commissioning } from './inherited';
import type { Connection } from './interconnect';
import type { CountryQuote, Quote } from './equities';
import type { MetalSale } from './metal-mix';
import type { Design } from './materials';
import type { BusinessAccount } from './capital';
import type { BookedProjects } from './construction';
import type { BuildReport } from './workshops';
import type { metalOutput } from '../data/metals';
import type { GeothermalBand } from '../data/geothermal';
import type { ConstructionRecord } from '../data/power';
import type { Careers } from './career';
import type { EarningsBands } from './pay-bands';
import type { PayBenchmark } from '../data/benchmarks';
import type { DispatchRegime, PowerDemand } from './energy';
import type { PublicAccount } from './budget';
import type { BatteryYear } from './batteries';
import type { PopulationPoint } from '../data/demography';
import type { Params } from './params';
import type { TaskRegime } from './tech';
import type { UbiProgram } from './ubi-program';

/**
 * Everything the engine knows about a country at the start (2026).
 * Money is in 2026 international dollars; one unit of any good is the amount
 * that cost one dollar in 2026.
 */
export interface CountryInput {
  iso3: string;
  name: string;
  region: string;
  blocs: string[];
  lon: number;
  lat: number;

  pop: number;
  laborForce: number;
  populationPath?: readonly PopulationPoint[];
  birthRate: number; // per person per year
  deathRate: number;
  netMigration: number; // persons per year

  gdp: number; // PPP
  /** Local price level relative to the US (market-rate GDP / PPP GDP). */
  priceLevel: number;
  /** Recent aggregate GDP growth, for dating the opening accounts. */
  growth: number;
  /** Initial annual log trend of real GDP per working-age adult. */
  ordinaryGrowth?: number;
  savingsRate: number;
  /** Opening capital census and depreciation for conventional productive assets. */
  fixedAssets?: import('../data/fixed-assets').FixedAssets;
  premises?: import('../data/buildings').Premises;
  /** Buildings, machines and infrastructure in place today. */
  capitalStock: number;

  /** Base-year output by sector. They sum to `gdp`. */
  /** Balanced cross-border farm income at opening prices. */
  farmTrade?: { sold: number; bought: number } | undefined;
  base: { general: number; food: number; fuel: number; mineral: number; experience: number; shelter: number };
  /** Share of workers whose work is mostly thinking (white-collar). */
  cognitiveShare: number;
  pay: PayBenchmark;
  work: WorkBenchmark;
  /** Share of starting world equity portfolio. */
  equityWeight: number;
  /** Opening market reference if a same-date local profile is available. */
  valuation?: Valuation;
  corporateRate: number;
  corporateYear: number;
  corporateSource: string;
  /** Output of the broad manufacturing base available to retool (PPP). */
  manufacturing: number;

  /** 0..1 — how quickly the country adopts frontier automation. */
  readiness: number;
  /** 0..1 — share of the statutory tax take the state actually collects and pays out; also its standing with investors. */
  fiscalCapacity: number;
  /** General government revenue as a share of GDP today. */
  revenueShare: number;
  /** Observed fiscal balance, gross debt and positive net interest, relative to GDP. */
  budgetBalanceShare: number;
  publicDebtShare: number;
  interestShare: number;

  /** All energy the economy uses today, as the electricity that would do the same job (TWh a year). */
  energyTwh: number;
  deposits?: ByFuel<FuelReport>;
  emissionsMt: number;
  /** Of which already supplied by low-carbon electricity. */
  cleanEnergyTwh: number;
  /** Generation already under construction in the starting year. */
  powerProjects?: readonly ConstructionRecord[];
  geothermal?: readonly GeothermalBand[];
  /** Firm supply new solar could deliver at home (land and roofs), TWh a year. */
  solarPotentialTwh: number;
  solarSites?: SolarSites;
  /** Of which on rooftops, needing no land. */
  rooftopSolarTwh: number;
  solarCapacityFactor: number;
  /** Extra panels needed to get through the dark season at this latitude. */
  solarOverbuild: number;
  /** MWp of panels per km² of solar farm. */
  solarDensity: number;
  /** Firm supply new onshore and offshore wind could deliver, TWh a year. */
  windPotentialTwh: number;
  windCapacityFactor: number;
  windSites?: WindResources;
  /** Annual mean onshore wind speed at 50 m, in m/s. */
  wind50?: number;
  landKm2: number;

  /** AI data-centre capacity today, GW. */
  computeGw: number;
  /** Shares of world totals; each sums to 1 across countries. */
  makerShare: number; // robots and energy hardware
  chipShare: number;
  aiModelShare: number;
  /** Share of the sample’s metal endowment, at opening prices. */
  mineralPotential: number;
  /** Share of measured ore opportunity represented by the sample. */
  reserveCoverage?: number;
  /** Observed output at 2026 reference prices and underlying tonnes. */
  mining?: ReturnType<typeof metalOutput>;
  lithium?: import('../data/lithium').LithiumDeposit;
  /** Shares of local deposit opportunities, before bids and costs. */
  expansionMix?: number[];
  /** Extra experience capacity that automation can unlock (heritage sites earning below par). */
  experienceLatent: number;

  /** Reported gross positions and investment earnings, where available. */
  ownership?: ReturnType<typeof ownershipBenchmark>;
  /** Net foreign assets today, normalised so the world sums to zero. */
  netForeignAssets: number;
  sovereignFund: number;

  /** Share of housing cost that is land rather than structure. */
  landShare: number;
}

export type Good = 'general' | 'food' | 'fuel' | 'mineral' | 'experience' | 'ai' | 'hardware' | 'power';
export const GOODS: readonly Good[] = ['general', 'food', 'fuel', 'mineral', 'experience', 'ai', 'hardware', 'power'];

export interface IncomeBySource {
  /** Wages of people. */
  human: number;
  /** Buildings, equipment and infrastructure. */
  structures: number;
  /** Robots working in the country. */
  robots: number;
  /** AI services sold: data centres here plus model owners here. */
  ai: number;
  /** Premiums earned by makers of robots and chips while those are scarce. */
  makers: number;
  food: number;
  fuel: number;
  mineral: number;
  experience: number;
  /** Payments to solar and wind site owners. */
  sites: number;
  /** Housing services (structure + land). */
  shelter: number;
  /** Net income from assets abroad (negative when paying foreigners). */
  foreign: number;
}

export interface RevenueBySource {
  /** Today's tax system on wages, buildings, housing and ordinary business. */
  ordinary: number;
  /** Tax on net conventional business income. */
  business: number;
  /** Robots, AI and hardware makers. */
  machines: number;
  resourceRent: number;
  foreignIncome: number;
  sovereignFund: number;
}

export interface EnergyAccount {
  /** TWh a year, electricity-equivalent. */
  demand: PowerDemand;
  regime: DispatchRegime;
  unservedTwh: number;
  /** Minimum household and industrial use plus contracted factory deliveries. */
  essentialTwh: number;
  essentialShortfallTwh: number;
  /** Avoided work-related travel versus a full schedule, not a source of generation. */
  travelSavedTwh: number;
  /** Work travel avoided by nonparticipants, at the baseline job-finding rate. */
  travelPausedTwh: number;
  industrialUtilisation: number;
  storageGwh: number;
  storageBuiltGwh: number;
  storageCoverage: number;
  turbines: WindReport;
  retrofit: RetrofitAccount;
  season: SolarDispatch;
  /** Annual output in TWh of reactors ordered and in the construction queue. */
  fusionStarted: number;
  fusionUnderConstruction: number;
  /** Undeveloped EGS sites at opening, expressed as firm TWh/year. */
  geothermalRemaining: number;
  /** Generation scheduled to enter service next January, including prior starts. */
  additions: { existingClean: number; solar: number; remote: number; wind: number; fusion: number; geothermal: number; imported: number; fossil: number };
  inherited: Commissioning;
  supply: { existingClean: number; solar: number; remote: number; wind: number; fusion: number; geothermal: number; imported: number; fossil: number };
  /**
   * Firm capacity in place (what could be supplied), by source. `imported` is
   * solar built in other countries for this one; `fossil` is plant that burns fuel.
   */
  capacity: { existingClean: number; solar: number; remote: number; wind: number; fusion: number; geothermal: number; imported: number; fossil: number };
  /** TWh a year generated here for other countries. */
  hostedTwh: number;
  /** Gross remote solar capacity here, before domestic and foreign line losses. */
  remoteSourceTwh: number;
  links: Connection[];
  /** Funded purchases, by supplier, in TWh/year at the consumer. */
  lineOrders: import('./line-metals').Rating;
  lineStarts: { from: string; remote: boolean; delivered: number; years: number; rent: number }[];
  sites: import('./siting').SiteAccount;
  /** What this country pays (−) or earns (+) for energy made abroad, $ a year. */
  energyRoyalties: number;
  /** Fractions of requested shifts with physical power. */
  powered: { compute: number; food: number; primary: number; expansion: number; lithium: number; recycling: number };
  /** Powered share of the robotic fleet. */
  machineUtilisation: number;
  /** Land under solar farms, its own and those it hosts for others. */
  solarLandKm2: number;
  /** Cost per MWh of newly selected firm supply, including financing and storage. */
  newSupplyCostPerMwh: number;
  /** Sited generation in firm TWh/year, before and after indicative
   * auction prices. The paid order is in the project ledger. */
  gridOrders: { requested: number; creditOnly: number; expected: number };
  /** Expected delay to the first annual supply, weighted by energy. */
  newSupplyYears: number;
  /** Delay cost included in the annual offer. No separate cash payment. */
  newSupplyCarryPerMwh: number;
  projectReturn: number;
  scarcityPerMwh: number;
  newSupplyCapitalPerKwh: number;
}

export interface UsesOfOutput {
  /** Households and public services. */
  consumption: number;
  structures: number;
  robots: number;
  compute: number;
  energy: number;
  processing: number;
  /** Net sales to the rest of the world (goods, services and AI). */
  netExports: number;
}

export interface Salary { office: number; physical: number; mean: number }

export interface CountryYear {
  year: number;
  pop: number;
  laborForce: number;
  olderShare: number;
  additionalSurvivors: number;
  /** Average of employed workers’ hours relative to the 2026 working schedule. */
  hoursShare: number;

  /** Share of thinking / physical tasks machines can do here this year. */
  cognitiveAdoption: number;
  physicalAdoption: number;
  /** Shares of each occupation's tasks actually performed by machines. */
  officeAutomated: number;
  physicalAutomated: number;
  /** Office fraction of the task bill including machines, before wages. */
  officeTaskShare: number;
  cognitiveRegime: TaskRegime;
  physicalRegime: TaskRegime;
  /** Share of all work tasks done by machines. */
  displacement: number;

  robots: number;
  robotOrders: import('./workshops').RobotOrders;
  /** AI workers employed here (office-worker equivalents). */
  aiWorkers: number;
  computeGw: number;
  capitalStock: number;
  /** Funded major works awaiting completion, outside productive stock. */
  constructionInProgress: number;
  projects: BookedProjects;
  /** Productivity relative to 2026. */
  productivity: number;
  /** Average pay of a human worker, per year. */
  wage: number;
  /** Share of workers doing thinking (office) work, and what each kind of work pays a person a year. */
  thinkerShare: number;
  payThinking: number;
  payPhysical: number;
  /** Mean gross employee earnings at the current job mix and hours.
   * Shown in constant local purchasing power, before tax and before UBI. */
  salary: Salary;
  payBands: EarningsBands;
  payroll: Payroll;
  jobs: JobAccount;
  career: Careers;
  /** Residual ordinary revenue rate after separately modeled deductions. */
  ordinaryTax: number;
  /** Businesses located here and an equity proxy by parent domicile. */
  business: BusinessAccount;
  issuer: BusinessAccount;
  stock: CountryQuote;

  /** All money flows below are nominal, in units of general output (2026 $ of general goods). */
  gdp: number;
  gni: number;
  consumption: number;
  food: FoodYear;
  foodProject: FoodProject;
  savings: number;
  windfall: ResourceSaving;
  investment: number;
  income: IncomeBySource;
  grossGeneralOutput: number;
  district: import('./premises').District;
  /** Share of production income left after annual renewable site rents. */
  afterLeases: number;
  uses: UsesOfOutput;

  /** Net exports by good; they sum to the trade balance. */
  netExports: Record<Good, number>;
  hardwareSales: number;
  hardwarePurchases: number;
  foreignIncome: number;
  crossBorder: CrossBorder;
  /** UBI money received from (+) or paid to (−) bloc partners. */
  transfers: number;
  currentAccount: number;
  financing: Placement;
  netForeignAssets: number;

  energy: EnergyAccount;
  heat: import('./climate').CountryHeat;
  lithium: import('./batteries').LithiumYear;
  fuels: ByFuel<FuelBalance>;
  emissionsMt: number;
  materials: {
    /** All quantities in constant 2026 dollars of the underlying material. */
    recovered: number; secondary: number; syntheticFood: number;
    /** Existing mines by commodity. Capacity, planned shifts and actual output in tonnes. */
    legacyTonnes: number[]; scheduledTonnes: number[]; capacityTonnes: number[];
    inherited: import('./mining').MineDelivery;
    conventional: number; conventionalCapacity: number; conventionalTwh: number; conventionalExtracted: number;
    warehouseOpen: number; warehouseClose: number;
    inUse: number; awaitingRecovery: number; scrapAvailable: number; equipmentRetired: number;
    ordinaryUse: number; equipmentUse: number; recyclingTwh: number;
    /** Prices for the local extraction mix, relative to 2026. */
    minePrice: number; expansionPrice: number;
    installedMetal: number; metalInProgress: number;
    mineCapacity: number; foodCapacity: number; foodScheduled: number; mineAdditions: number; foodAdditions: number;
    mineRequests: number;
    mineLots: import('./mine-projects').MineYear;
    grade: number; cumulativeExtraction: number;
  };

  /** Cost of the country's consumption basket relative to 2026 (chained). */
  priceIndex: number;
  shelterPrice: number;
  /** Consumption per person in 2026 international dollars of today's basket. */
  realConsumptionPerPerson: number;

  revenue: RevenueBySource;
  budget: PublicAccount;
  /** Required annual budget for public services, benefits and interest. */
  publicSpending: number;
  /** Part of the service budget that current revenue and borrowing could not cover. */
  serviceShortfall: number;
  /** Gross machine revenue exempt from tax to cover replacing worn equipment. */
  depreciationAllowance: number;
  ubiProgram: UbiProgram;
  /** Total paid out this year, nominal. */
  ubiPool: number;
  /** UBI per person per year, in 2026 international dollars (deflated by the basket). */
  ubiPerPerson: number;
  /** The same if the programme were fully active this year. */
  ubiPotentialPerPerson: number;
}

export interface WorldYear {
  payBands: EarningsBands;
  year: number;
  borrowing: import('./borrowing').BorrowingYear;
  stock: Quote;
  /** Prices relative to general output (2026 = 1). */
  prices: { food: number; fuel: number; mineral: number; experience: number };
  /** Spot prices and physical volumes for the seven component metals. */
  metals: MetalSale[];
  equipmentMetalPrice: number;
  /** Food price without synthetic deliveries, holding incomes, farm capacity and other prices fixed. */
  farmOnlyPrice: number;
  /** Fraction of metal supply from recycling. */
  recyclingShare: number;
  emissionsGt: number;
  fuels: ByFuel<FuelMarket>;
  remainingFuelTwh: number;
  extractionLimitTwh: number;
  cumulativeEmissionsGt: number;
  warmingSinceStart: number;
  heat: import('./climate').HeatYear;
  /** Share supplied by secondary sources, excluding scrap. */
  backstopShare: { food: number; fuel: number; mineral: number };
  gdp: number;
  pop: number;

  /** Price of a robot, $: what it costs to build and what buyers pay while robots are scarce. */
  design: Design;
  robotCost: number;
  robotPrice: number;
  /** Orders fabricated against this year's financing. */
  robotsBuilt: number;
  build: BuildReport;
  /** Human workers' worth of physical work one robot does. */
  robotWork: number;
  /** Yearly price of one AI office-worker equivalent, $. */
  aiPrice: number;
  /** Data-centre power one AI office-worker equivalent needs, kW. */
  computeKwPerWorker: number;
  computeBuiltGw: number;
  chipPricePerGw: number;
  /** Ordered firm energy supply in TWh a year. */
  energyBuiltTwh: number;
  solarCostPerWatt: number;
  storageCostPerKwh: number;
  storageBuiltGwh: number;
  batteries: BatteryYear;
  researchGain: number;
  processIntensity: number;
  /** Share of world savings that found an investment; the rest was consumed. */
  savingsPlaced: number;
  /** Electricity-equivalent energy used per dollar of world output, kWh. */
  energyPerDollar: number;

  solver: { status: 'converged' | 'not_converged'; iterations: number; residual: number };
}

export interface ModelIssue {
  level: 'error' | 'warn';
  code: string;
  year: number;
  iso3?: string;
  message: string;
}

/** A panel reads named years only. A complete run also supports bulk
 * exports, invariants and historical iteration. */
export interface ProjectionView {
  params: Params;
  years: number[];
  inputs: CountryInput[];
  countries: Record<string, { readonly [index: number]: CountryYear | undefined }>;
  world: { readonly [index: number]: WorldYear | undefined };
  issues: ModelIssue[];
}

export interface SimulationResult extends ProjectionView {
  countries: Record<string, CountryYear[]>;
  world: WorldYear[];
}
