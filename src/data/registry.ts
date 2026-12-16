/**
 * Indicator registry — the single definition of what data the model consumes.
 *
 * Every number that enters the model is an indicator defined here, with a
 * unit, a plausible range and a coverage rule. Data files that do not match
 * the registry are rejected by `npm run data:check`.
 */

export type Db = 'WB_WDI' | 'IMF_WEO';
export type Agg = 'latest' | 'mean5' | 'mean10';

export type SourceSpec =
  /**
   * World Bank Data360 series (WDI, or the IMF World Economic Outlook mirror).
   * `alt` fills countries the primary series lacks or only has stale values for.
   */
  | { kind: 'd360'; db: Db; code: string; agg: Agg; alt?: { db: Db; code: string } }
  /** Column of the Our World in Data energy dataset. */
  | { kind: 'owid-energy' | 'owid-co2'; column: string }
  /** Collected manually from the named sources. */
  | { kind: 'manual'; hint: string };

export interface IndicatorDef {
  id: string;
  label: string;
  unit: string;
  /** Hard plausibility bounds: a value outside is an error. */
  min: number;
  max: number;
  /**
   * `full`   — every modeled country needs a value.
   * `sparse` — only countries where it is material are listed; the rest take `fallback`.
   */
  coverage: 'full' | 'sparse';
  fallback?: number;
  /**
   * Modelling assumption used when no figure could be found for a `full`
   * indicator. It keeps the country on the map, flagged as imputed.
   */
  impute?: { value: number; reason: string };
  /** Oldest reference year accepted without a warning. */
  minYear: number;
  source: SourceSpec;
  /** What the model uses it for. */
  use: string;
}

const wb = (code: string, agg: Agg = 'latest', altWeo?: string): SourceSpec => ({
  kind: 'd360',
  db: 'WB_WDI',
  code,
  agg,
  ...(altWeo ? { alt: { db: 'IMF_WEO' as const, code: altWeo } } : {}),
});
const weo = (code: string, agg: Agg = 'latest'): SourceSpec => ({ kind: 'd360', db: 'IMF_WEO', code, agg });
const owid = (column: string): SourceSpec => ({ kind: 'owid-energy', column });
const manual = (hint: string): SourceSpec => ({ kind: 'manual', hint });

export const INDICATORS: IndicatorDef[] = [
  // ── People ────────────────────────────────────────────────────────────
  { id: 'population', label: 'Population', unit: 'persons', min: 5e4, max: 2e9, coverage: 'full', minYear: 2021, source: wb('SP.POP.TOTL', 'latest', 'LP'), use: 'per-capita denominators' },
  { id: 'birth_rate', label: 'Crude birth rate', unit: 'per 1000 people per year', min: 3, max: 55, coverage: 'full', minYear: 2019, source: wb('SP.DYN.CBRT.IN'), use: 'demography' },
  { id: 'death_rate', label: 'Crude death rate', unit: 'per 1000 people per year', min: 0.5, max: 25, coverage: 'full', minYear: 2019, source: wb('SP.DYN.CDRT.IN'), use: 'demography; life-extension toggle' },
  { id: 'net_migration', label: 'Net migration (5-year mean)', unit: 'persons per year', min: -3e6, max: 3e6, coverage: 'full', minYear: 2019, source: wb('SM.POP.NETM', 'mean5'), use: 'demography' },
  { id: 'labor_force', label: 'Labour force', unit: 'persons', min: 2e4, max: 9e8, coverage: 'full', minYear: 2019, source: wb('SL.TLF.TOTL.IN'), use: 'number of human workers that machines complement or replace' },
  { id: 'urban_pop_pct', label: 'Urban population', unit: '% of population', min: 5, max: 100, coverage: 'full', minYear: 2019, source: wb('SP.URB.TOTL.IN.ZS'), use: 'land share of shelter cost' },
  { id: 'internet_users_pct', label: 'Individuals using the internet', unit: '% of population', min: 1, max: 100, coverage: 'full', minYear: 2017, source: wb('IT.NET.USER.ZS'), use: 'AI adoption readiness' },

  // ── Size and structure of today's economy ─────────────────────────────
  { id: 'gdp_usd', label: 'GDP, market exchange rate', unit: 'current US$', min: 5e8, max: 5e13, coverage: 'full', minYear: 2020, source: wb('NY.GDP.MKTP.CD', 'latest', 'NGDPD'), use: 'world-price value of tradables; local price level' },
  { id: 'gdp_ppp', label: 'GDP, purchasing power parity', unit: 'current international $', min: 1e9, max: 6e13, coverage: 'full', minYear: 2020, source: wb('NY.GDP.MKTP.PP.CD', 'latest', 'PPPGDP'), use: 'real size of the economy' },
  { id: 'gdp_growth_trend_pct', label: 'Real GDP growth, 10-year mean', unit: '% per year', min: -12, max: 30, coverage: 'full', minYear: 2019, source: wb('NY.GDP.MKTP.KD.ZG', 'mean10', 'NGDP_RPCH'), use: 'baseline growth of the human economy' },
  { id: 'agri_va_pct', label: 'Agriculture value added', unit: '% of GDP', min: 0, max: 65, coverage: 'full', minYear: 2017, source: wb('NV.AGR.TOTL.ZS'), use: 'food sector size' },
  { id: 'manuf_va_pct', label: 'Manufacturing value added', unit: '% of GDP', min: 0, max: 50, coverage: 'full', minYear: 2017, source: wb('NV.IND.MANF.ZS'), use: 'robot build-out seed capacity' },
  { id: 'services_va_pct', label: 'Services value added', unit: '% of GDP', min: 8, max: 95, coverage: 'full', minYear: 2017, source: wb('NV.SRV.TOTL.ZS'), use: 'cognitive share of work' },
  { id: 'gross_savings_pct', label: 'Gross savings', unit: '% of GDP', min: -25, max: 70, coverage: 'full', minYear: 2015, source: wb('NY.GNS.ICTR.ZS', 'latest', 'NGSD_NGDP'), use: 'reinvestment capacity' },
  { id: 'investment_pct', label: 'Gross capital formation', unit: '% of GDP', min: 1, max: 70, coverage: 'full', minYear: 2015, source: wb('NE.GDI.TOTL.ZS', 'mean5', 'NID_NGDP'), use: 'size of the existing stock of buildings and equipment' },
  { id: 'tech_manuf_pct', label: 'Medium and high-tech manufacturing', unit: '% of manufacturing value added', min: 0, max: 95, coverage: 'sparse', fallback: 8, minYear: 2015, source: wb('NV.MNF.TECH.ZS.UN'), use: 'capacity to build robots and energy hardware' },
  { id: 'gov_revenue_pct', label: 'General government revenue', unit: '% of GDP', min: 3, max: 75, coverage: 'full', minYear: 2019, source: weo('GGR_NGDP'), use: 'proven fiscal capacity' },
  { id: 'gov_balance_pct', label: 'General government net lending', unit: '% of GDP', min: -50, max: 50, coverage: 'full', minYear: 2019, impute: { value: 0, reason: 'fiscal balance unavailable, assume balanced budget' }, source: weo('GGXCNL_NGDP'), use: 'spending obligations before a new UBI' },
  { id: 'gov_primary_pct', label: 'General government primary balance', unit: '% of GDP', min: -50, max: 50, coverage: 'full', minYear: 2019, impute: { value: 0, reason: 'primary balance unavailable, infer interest from debt instead' }, source: weo('GGXONLB_NGDP'), use: 'net interest burden relative to the overall balance' },
  { id: 'gov_debt_pct', label: 'General government gross debt', unit: '% of GDP', min: 0, max: 500, coverage: 'full', minYear: 2019, impute: { value: 0, reason: 'debt unavailable, no separate debt service beyond observed spending' }, source: weo('GGXWDG_NGDP'), use: 'outstanding obligations' },
  { id: 'gov_effectiveness', label: 'Government effectiveness (WGI)', unit: 'index, -2.5..2.5', min: -2.6, max: 2.6, coverage: 'full', minYear: 2019, source: wb('GOV_WGI_GE.EST'), use: 'state capacity; adoption lag' },
  { id: 'control_of_corruption', label: 'Control of corruption (WGI)', unit: 'index, -2.5..2.5', min: -2.6, max: 2.6, coverage: 'full', minYear: 2019, source: wb('GOV_WGI_CC.EST'), use: 'leakage between tax and UBI' },

  // ── Resource income today ─────────────────────────────────────────────
  { id: 'oil_rents_pct', label: 'Oil rents', unit: '% of GDP', min: 0, max: 70, coverage: 'full', minYear: 2015, source: wb('NY.GDP.PETR.RT.ZS'), use: 'fuel sector size' },
  { id: 'gas_rents_pct', label: 'Natural gas rents', unit: '% of GDP', min: 0, max: 60, coverage: 'full', minYear: 2015, source: wb('NY.GDP.NGAS.RT.ZS'), use: 'fuel sector size' },
  { id: 'coal_rents_pct', label: 'Coal rents', unit: '% of GDP', min: 0, max: 40, coverage: 'full', minYear: 2015, source: wb('NY.GDP.COAL.RT.ZS'), use: 'fuel sector size' },
  { id: 'mineral_rents_pct', label: 'Mineral rents', unit: '% of GDP', min: 0, max: 50, coverage: 'full', minYear: 2015, source: wb('NY.GDP.MINR.RT.ZS'), use: 'mineral sector size' },
  { id: 'tourism_receipts_usd', label: 'International tourism receipts', unit: 'current US$ per year', min: 0, max: 4e11, coverage: 'full', impute: { value: 0, reason: 'no published receipts; assumed negligible' }, minYear: 2022, source: manual('UN Tourism (UNWTO) international tourism receipts, 2023 or 2024 — e.g. UN Tourism dashboard, Wikipedia "World Tourism rankings", national statistics. The World Bank series stops in 2020 (pandemic year) and must not be used.'), use: 'unique-place (experience) sector size' },
  { id: 'unesco_sites', label: 'UNESCO World Heritage sites', unit: 'count', min: 0, max: 80, coverage: 'full', minYear: 2022, source: manual('UNESCO World Heritage List by country (whc.unesco.org/en/statesparties or Wikipedia "World Heritage Sites by country")'), use: 'latent unique-place capacity' },

  // ── Land, energy, sea ─────────────────────────────────────────────────
  { id: 'land_area_km2', label: 'Land area', unit: 'km²', min: 300, max: 1.8e7, coverage: 'full', minYear: 2015, source: wb('AG.LND.TOTL.K2'), use: 'solar ceiling; low-grade mineral potential' },
  { id: 'arable_land_pct', label: 'Arable land', unit: '% of land area', min: 0, max: 70, coverage: 'full', minYear: 2015, source: wb('AG.LND.ARBL.ZS'), use: 'food capacity; land competing with solar' },
  { id: 'forest_area_pct', label: 'Forest area', unit: '% of land area', min: 0, max: 99, coverage: 'full', minYear: 2015, source: wb('AG.LND.FRST.ZS'), use: 'land unavailable for solar' },
  { id: 'electricity_generation_twh', label: 'Electricity generation', unit: 'TWh per year', min: 0.05, max: 12000, coverage: 'full', minYear: 2019, source: owid('electricity_generation'), use: 'starting energy capacity' },
  { id: 'primary_energy_twh', label: 'Primary energy consumption', unit: 'TWh per year', min: 0.5, max: 60000, coverage: 'full', minYear: 2019, source: owid('primary_energy_consumption'), use: 'all energy the economy uses today, not just electricity' },
  { id: 'low_carbon_electricity_twh', label: 'Low-carbon electricity generation', unit: 'TWh per year', min: 0, max: 5000, coverage: 'full', minYear: 2019, source: owid('low_carbon_electricity'), use: 'energy capacity that survives the fuel transition' },
  { id: 'co2_mt', label: 'Territorial CO₂ excluding land use', unit: 'Mt CO₂ per year', min: 0, max: 20000, coverage: 'full', minYear: 2023, source: { kind: 'owid-co2', column: 'co2' }, use: 'country emissions intensity at the starting fuel mix' },
  { id: 'pv_potential', label: 'Average practical solar PV potential', unit: 'kWh per kWp per day', min: 2, max: 6.5, coverage: 'full', minYear: 2015, source: manual('World Bank / ESMAP "Global Photovoltaic Power Potential by Country" (2020), column "Average practical potential (PVOUT Level 1, kWh/kWp/day)"; also globalsolaratlas.info country pages'), use: 'solar yield per km²' },
  { id: 'eez_area_km2', label: 'Exclusive economic zone area', unit: 'km²', min: 0, max: 1.3e7, coverage: 'full', minYear: 2000, source: manual('Wikipedia "List of countries by exclusive economic zone" / Sea Around Us / Marine Regions. Landlocked countries are 0.'), use: 'seawater mineral and offshore energy potential' },

  // ── Claims on the rest of the world ───────────────────────────────────
  { id: 'niip_usd', label: 'Net international investment position', unit: 'current US$', min: -3e13, max: 5e12, coverage: 'full', impute: { value: 0, reason: 'no published position; assumed balanced' }, minYear: 2018, source: manual('IMF Balance of Payments / IIP statistics, or Wikipedia "List of countries by net international investment position", or central bank releases'), use: 'starting net foreign assets' },
  { id: 'swf_assets_usd', label: 'Sovereign wealth fund assets', unit: 'current US$', min: 0, max: 6e12, coverage: 'sparse', fallback: 0, minYear: 2022, source: manual('SWFI or Global SWF rankings, or Wikipedia "List of sovereign wealth funds"; sum all funds owned by the state (exclude pension funds and central bank reserves)'), use: 'state-owned share of foreign assets' },

  // ── Scarce endowments in the automated economy ────────────────────────
  { id: 'reserves_copper_pct', label: 'Copper reserves', unit: '% of world reserves', min: 0, max: 100, coverage: 'sparse', fallback: 0, minYear: 2022, source: manual('USGS Mineral Commodity Summaries (latest), reserves table for copper'), use: 'mineral endowment index' },
  { id: 'reserves_lithium_pct', label: 'Lithium reserves', unit: '% of world reserves', min: 0, max: 100, coverage: 'sparse', fallback: 0, minYear: 2022, source: manual('USGS Mineral Commodity Summaries (latest), reserves table for lithium'), use: 'mineral endowment index' },
  { id: 'reserves_nickel_pct', label: 'Nickel reserves', unit: '% of world reserves', min: 0, max: 100, coverage: 'sparse', fallback: 0, minYear: 2022, source: manual('USGS Mineral Commodity Summaries (latest), reserves table for nickel'), use: 'mineral endowment index' },
  { id: 'reserves_cobalt_pct', label: 'Cobalt reserves', unit: '% of world reserves', min: 0, max: 100, coverage: 'sparse', fallback: 0, minYear: 2022, source: manual('USGS Mineral Commodity Summaries (latest), reserves table for cobalt'), use: 'mineral endowment index' },
  { id: 'reserves_rare_earths_pct', label: 'Rare earth reserves', unit: '% of world reserves', min: 0, max: 100, coverage: 'sparse', fallback: 0, minYear: 2022, source: manual('USGS Mineral Commodity Summaries (latest), reserves table for rare earths'), use: 'mineral endowment index' },
  { id: 'reserves_bauxite_pct', label: 'Bauxite reserves', unit: '% of world reserves', min: 0, max: 100, coverage: 'sparse', fallback: 0, minYear: 2022, source: manual('USGS Mineral Commodity Summaries (latest), reserves table for bauxite'), use: 'mineral endowment index' },
  { id: 'reserves_iron_ore_pct', label: 'Iron ore reserves (iron content)', unit: '% of world reserves', min: 0, max: 100, coverage: 'sparse', fallback: 0, minYear: 2022, source: manual('USGS Mineral Commodity Summaries (latest), reserves table for iron ore (iron content)'), use: 'mineral endowment index' },
  { id: 'ai_notable_models', label: 'Notable AI models released', unit: 'count, latest year', min: 0, max: 200, coverage: 'sparse', fallback: 0, minYear: 2023, source: manual('Stanford AI Index Report (latest), "Number of notable AI models by country"'), use: 'frontier-AI income share' },
  { id: 'datacenter_capacity_mw', label: 'Data-centre power capacity', unit: 'MW', min: 0, max: 2e5, coverage: 'sparse', fallback: 0, minYear: 2022, source: manual('Any consistent published estimate of operational data-centre capacity by country (IEA "Energy and AI", Cushman & Wakefield, Synergy, DC Byte, Statista). Use one source for all countries if possible.'), use: 'compute income share' },
  { id: 'chip_capacity_pct', label: 'Semiconductor wafer fab capacity', unit: '% of world capacity', min: 0, max: 100, coverage: 'sparse', fallback: 0, minYear: 2021, source: manual('SEMI / Knometa / SIA-BCG share of global wafer capacity by country or region of fab location'), use: 'compute income share' },
];

export const INDICATOR_BY_ID: ReadonlyMap<string, IndicatorDef> = new Map(
  INDICATORS.map((d) => [d.id, d]),
);
