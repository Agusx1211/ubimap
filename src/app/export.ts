import { financingFlows, position } from '../model/claims';
import { fundingMix } from '../data/external';
import { valuationDate } from '../data/multiples';
import { fuels } from '../data/fuels';
import { gridOutput } from '../model/workshops';
import { loads } from '../model/power-dates';
import { roles } from '../model/employment';
import { careerEarnings, careerRates, householdPaths } from '../model/career';
import { payrollYear } from '../data/benchmarks';
import { householdPay, householdRates, monthlyIncome, single, cashInOutput, type Household } from '../model/household';
import { lineTonnes } from '../model/line-metals';
import { metalUses } from '../model/metal-mix';
import { metals, usdPerTonne } from '../data/metals';
import { holdings, lumpSum, type Schedule, type Position } from '../model/investment';
import { DEFAULT_INVESTMENT } from './navigation';
import type { SimulationResult } from '../model/types';
import { scenarioKey, type Scenario } from './scenario';

const connectionFields = ['need', 'spare', 'leased', 'earlier', 'ordered', 'exposed', 'wait'] as const;

/** Annual accounts stay in general output units. UBI and consumption use real monthly amounts. */
export function scenarioCsv(result: SimulationResult, scenario: Scenario, iso?: string | null, investment = DEFAULT_INVESTMENT, household: Household = single, schedule: Schedule = lumpSum): string {
  const assumptions = scenarioKey(scenario);
  const track = (rows: { stock: { price: number; dividend: number } }[]) => holdings({
    etf: rows.map((r) => r.stock.price), dividend: rows.map((r) => r.stock.dividend),
  }, { investment, schedule });
  const payouts = (p: Position) => [p.multiple, p.cashUnits, p.annualCash, p.heldAsCash, p.cashFees, p.units,
    p.capitalGains, p.payouts, p.fees, p.reinvested - p.principal];
  const world = track(result.world);
  const lines = [[
    'scenario', 'iso3', 'country', 'year', 'population', 'labor_force', 'baseline_labor_force', 'additional_nonparticipants', 'paid_hours_share', 'age_65_plus_share', 'opening_output_per_working_age_adult_log_trend',
    'program', 'adoption_year', 'monthly_ubi_2026_ppp', 'monthly_ubi_local_2026_usd', 'monthly_consumption_2026_ppp',
    'price_index', 'housing_price_index',
    'farm_share', 'grocery_price_index', 'grocery_cost_daily_2026_ppp', 'kcal_per_person_daily', 'protein_g_per_person_daily',
    'food_volume_at_opening_prices', 'food_supply_at_opening_prices', 'food_demand_met',
    'domestic_food_retained', 'food_export_income', 'food_import_cost',
    'plant_price_expected', 'plant_annual_equipment_cost', 'plant_electricity_cost', 'new_food_plant_requests',
    'plant_installed', 'plant_scheduled', 'food_made_with_electricity',
    'work_automated_share', 'robots_installed', 'ai_worker_equivalents',
    'gdp', 'net_exports', 'foreign_income', 'net_foreign_assets', 'investment', 'consumption',
    'current_account', 'project_budget_estimate', 'eligible_project_cost', 'external_funding_scale_gdp', 'external_available_yield', 'external_cost_of_capital',
    'external_scarcity_multiple', 'foreign_funds_sought', 'new_foreign_inflows', 'repatriated_claims', 'new_lending_abroad',
    'principal_repaid', 'new_positions_at_market_open', 'external_revaluation', 'new_project_debt', 'new_project_equity',
    'new_funding_interest_paid', 'new_funding_equity_paid', 'external_equity_target', 'external_mix_source', 'external_mix_year',
    'capital_assets_measured', 'opening_capital_to_gdp', 'opening_capital_active_share', 'ordinary_capital_wear', 'building_share_of_capital',
    'capital_in_use', 'productive_capital_after_space_costs', 'nonresidential_footprint_km2', 'new_buildings_km2', 'nonresidential_height_m',
    'vertical_cost_multiplier', 'completed_renewal_years', 'receiving_stations_km2', 'nearby_panels_km2', 'fusion_plants_km2',
    'savings', 'net_export_price_shock', 'normal_gross_saving_rate', 'adjusted_gross_saving_rate',
    'ordinary_tax', 'machine_tax', 'resource_tax', 'sovereign_fund_income', 'foreign_income_tax',
    'services_and_interest_required', 'service_shortfall', 'bloc_transfers', 'ubi_pool',
    'public_debt', 'interest', 'borrowed', 'repaid', 'budget_state',
    'energy_delivered_twh', 'fossil_twh', 'solar_twh', 'fusion_twh', 'battery_gwh', 'solar_land_km2',
    'eligible_near_km2', 'eligible_remote_km2', 'accessible_farm_share', 'usable_roofs_km2', 'remote_line_km',
    'remote_solar_delivered_twh', 'remote_site_capacity_twh', 'extra_daylight_used_twh', 'daylight_spill_twh',
    'daylight_line_congestion_twh', 'unserved_night_twh', 'night_demand_served',
    ...Array.from({ length: 12 }, (_, i) => 'demand_served_month_' + (i + 1)),
    'travel_saved_by_hours_twh', 'travel_saved_by_nonparticipation_twh', 'robot_fabrication_twh', 'robot_operation_twh', 'compute_twh', 'machine_utilization', 'unserved_twh', 'priority_twh', 'unmet_priority_twh',
    'compute_utilization', 'conventional_mine_utilization', 'new_mine_utilization', 'recycling_utilization', 'synthetic_food_utilization', 'food_scheduled_power_fill',
    ...fuels.flatMap((k) => ['extracted_twh', 'used_twh', 'plant_twh', 'capacity_twh', 'reserves_twh', 'resources_twh',
      'new_projects_at_2026_cost', 'revenue', 'purchases', 'world_price_index', 'world_fuel_per_mwh'].map((u) => k + '_' + u)),
    'world_lithium_per_tonne', 'world_lithium_switch_per_tonne', 'lithium_grid_tonnes', 'lithium_other_tonnes',
    'sodium_collector_saving_per_kwh', 'sodium_minus_lithium_per_kwh', 'new_lithium_free_gwh', 'lithium_mined_tonnes', 'lithium_recovered_tonnes', 'lithium_primary_sold_tonnes',
    'lithium_scrap_sold_tonnes', 'lithium_primary_stock_tonnes', 'lithium_scrap_stock_tonnes', 'lithium_in_transit_tonnes',
    'lithium_delivered_tonnes', 'lithium_installed_tonnes', 'lithium_other_cells_tonnes', 'lithium_reserves_tonnes',
    'lithium_undeveloped_tonnes', 'lithium_converted_tonnes', 'lithium_mine_capacity_tonnes', 'lithium_capacity_added_tonnes',
    'lithium_sold_value', 'lithium_purchase_value', 'lithium_mine_refining_twh', 'lithium_powered', 'lithium_project_order_2026',
    'lithium_project_pending_2026', 'lithium_project_ready_2026', 'lithium_measured_2025_tonnes', 'lithium_reserve_allocated',
    'emissions_mt_co2', 'world_warming_since_start_c', 'world_carbon_warming_c', 'world_noncarbon_warming_c',
    'world_direct_w_per_m2', 'world_solar_absorption_w_per_m2', 'ocean_warming_c', 'national_primary_heat_twh',
    'net_electricity_imports_twh', 'extra_thermal_w_per_m2', 'solar_absorption_w_per_m2', 'local_heat_c',
    'total_ambient_change_c', 'climate_crop_yield_factor', 'climate_human_work_factor', 'climate_household_load_factor',
    'wind_speed_50m_m_per_s', 'horizontal_irradiation_kwh_per_m2_per_day', 'infrastructure_fabrication_twh', 'business_tax', 'ordinary_tax_rate',
    'investment_income_year', 'reported_net_investment_income_usd', 'gross_position_year', 'external_income_received', 'external_income_paid',
    'foreign_equity_received', 'foreign_equity_paid', 'other_investment_income_received', 'other_investment_income_paid',
    'new_funding_income_received', 'new_funding_income_paid', 'issuer_earnings', 'issuer_investment', 'issuer_cash_flow',
    ...['employee', 'office', 'hands_on'].flatMap(role => ['p10_2026_ppp', 'median_2026_ppp', 'p90_2026_ppp', 'gini']
      .map(stat => role + '_earnings_' + stat)),
    'gross_salary_2026_ppp', 'office_salary_2026_ppp', 'hands_on_salary_2026_ppp', 'office_worker_share', 'office_share_of_task_bill',
    'employed', 'unemployment_rate', 'job_seekers', 'baseline_labor_force_exposed_to_displacement', 'office_hours_week', 'hands_on_hours_week',
    'office_hourly_pay_2026_ppp', 'hands_on_hourly_pay_2026_ppp', 'office_fit_per_person', 'hands_on_fit_per_person', 'unemployment_year', 'long_term_share', 'duration_year', 'occupation_hours_year', 'national_hours_year',
    ...roles.flatMap((source) => roles.map((dest) => 'baseline_labor_force_share_' + source + '_to_' + dest)),
    'employees', 'office_employees', 'employees_report_year', 'deductions_report_year', 'employee_tax_revenue', 'labor_effective_tax_rate',
    'net_salary_2026_ppp', 'net_office_2026_ppp', 'net_hands_on_2026_ppp', 'office_deduction_rate', 'hands_on_deduction_rate',
    'starting_job_year', ...['office', 'physical'].flatMap(field => ['initial_headcount', 'original_annual_salary',
      'years_paid', 'continuous_employment', ...roles, 'current_gross', 'current_net', 'newly_hired'].map(k => 'started_' + field + '_' + k)),
    ...['office', 'physical'].flatMap(field => ['first_year_share', 'second_year_share', 'experienced_share',
      'productivity_vs_2026_mix', 'new_hire_pay', 'experienced_pay'].map(k => field + '_' + k)),
    'household_if_starting_roles_mean_2026_ppp', 'household_if_starting_roles_p10_2026_ppp',
    'household_if_starting_roles_median_2026_ppp', 'household_if_starting_roles_p90_2026_ppp',
    'household_workers_all_paid', 'household_workers_none_paid', 'household_workers_continuously_paid',
    'household_salary_level', 'household_office', 'household_hands_on', 'household_without_salary', 'take_world_dividends',
    'monthly_net_wages_2026_ppp', 'monthly_household_ubi_2026_ppp', 'monthly_world_dividends_2026_ppp', 'monthly_household_total_2026_ppp',
    'pay_report_year', 'pay_report_source', 'occupation_pay_report_year', 'occupation_pay_source', 'workforce_mix_report_year', 'labor_income', 'gni',
    'business_gross', 'business_taxes', 'business_depreciation', 'business_earnings', 'business_investment', 'business_cash_flow',
    'valuation_date', 'opening_valuation_basis', 'opening_pe', 'opening_yield',
    'credit_phase', 'borrow_from_year', 'treasury_change', 'credit_spread_change', 'public_coupon_change', 'equity_rate_factor',
    'investment_phase', 'purchase_year', 'annual_contribution_usd', 'fund_expense_bps', 'deposit_usd', 'cumulative_deposits_usd',
    ...['country', 'world'].flatMap((market) => [
      'net_multiple_since_purchase', 'distributing_units', 'annual_distribution_usd', 'shares_and_cash_usd', 'distributing_fees_usd',
      'reinvested_units', 'cumulative_price_gains_usd', 'cumulative_reinvested_dividends_usd', 'cumulative_fees_usd', 'net_gains_usd',
    ].map((k) => market + '_' + k)),
    'opening_investment_usd', 'country_price_usd', 'country_dividend_usd', 'country_eps_usd', 'country_total_return_index',
    'country_price_basis', 'country_value_with_replacement_usd', 'country_value_without_replacement_usd',
    'country_issuance', 'country_listings', 'country_world_weight', 'country_price_only_usd', 'country_reinvested_usd', 'country_cash_paid_usd',
    'world_price_usd', 'world_dividend_usd', 'world_eps_usd', 'world_total_return_index', 'world_issuance', 'world_listings',
    'world_price_only_usd', 'world_reinvested_usd', 'world_cash_paid_usd',
    'physical_frontier', 'physical_adoption', 'office_adoption', 'physical_automated', 'office_automated',
    'robots_wanted', 'robots_affordable', 'robots_with_power', 'robots_bid', 'robots_offered', 'robot_quote',
    'power_investment_per_kwh_year', 'affordable_robot_batch_twh', 'spare_power_before_orders_twh', 'robots_funded', 'robots_ready_next_year', 'robot_lead_years',
    ...loads.flatMap(k => connectionFields.map(f => k + '_power_' + f + (f === 'wait' ? '_years' : '_twh'))),
    'grid_requested_twh', 'grid_credit_only_twh', 'grid_expected_twh', 'grid_paid_twh',
    'new_hvdc_mw', 'new_overhead_mw_km', 'new_subsea_mw_km', 'line_steel_t', 'line_aluminium_t', 'line_copper_t', 'line_lead_t',
    'power_imports_twh', 'import_losses_twh', 'hosted_capacity_twh', 'net_power_royalties', 'new_power_per_mwh', 'project_return', 'new_power_years', 'power_delay_cost_per_mwh', 'wind_twh',
    'lease_cost_multiplier', 'site_income_basis_per_twh', 'site_rents_paid', 'site_rents_received', 'site_rents_paid_abroad', 'site_rents_received_from_abroad',
    'site_rent_local_solar', 'site_rent_remote_solar', 'site_rent_onshore', 'site_rent_offshore', 'local_income_retained_after_leases',
    'roof_steady_twh', 'new_rooftop_twh', 'new_solar_farm_twh', 'wind_site_access', 'wind_steady_potential_twh', 'wind_onshore_gw', 'wind_offshore_gw',
    'wind_onshore_steady_twh', 'wind_offshore_steady_twh', 'wind_pending_steady_twh',
    'wind_onshore_ordered_steady_twh', 'wind_offshore_ordered_steady_twh',
    'wind_extra_day_twh', 'wind_extra_night_twh', 'wind_unused_extra_twh',
    'retrofit_market_price_per_mwh', 'retrofit_investment', 'retrofit_stock_at_base_cost', 'retrofit_steady_intensity',
    'retrofit_unmodified_twh', 'retrofit_avoided_twh', 'retrofit_ordered_at_base_cost', 'retrofit_ready_at_base_cost',
    'grid_scarcity_per_mwh', 'geothermal_twh', 'geothermal_starts_twh', 'geothermal_available_twh',
    'mine_requests', 'metal_forward_estimate', 'metal_pre_dispatch_estimate', 'metal_power_bid', 'metal_conventional', 'metal_lower_grade', 'metal_recovered', 'metal_warehouse_open', 'metal_warehouse_close', 'metal_ordinary_use', 'metal_equipment_use', 'mining_twh',
    'paid_mines', 'mine_additions', 'mine_cost_factor', 'world_design_metal_intensity', 'world_extra_processing',
    'world_robot_price', 'workshop_budget_multiplier', 'workshop_multiplier', 'world_equipment_premiums', 'world_ai_price', 'world_metal_price', 'world_food_price', 'world_synthetic_food_share', 'world_food_price_at_fixed_farms_and_budgets_without_synthetic', 'world_robot_limit', 'world_grid_limit', 'world_metal_limit', 'equipment_metal_price', 'existing_mine_price', 'new_mine_price',
    'inherited_copper_tpy', 'inherited_lithium_tpy', 'inherited_mine_book',
    ...metals.flatMap((name) => ['existing_output_t', 'existing_capacity_tpy', 'scheduled_output_t',
      'new_site_output_t', 'new_site_capacity_tpy', 'new_site_cumulative_t', 'new_site_pending_tpy',
      'new_site_requested_tpy', 'new_site_paid_tpy', 'new_site_completed_tpy'].map((u) => name.split(' ')[0]!.toLowerCase() + '_' + u)),
    ...metals.flatMap((name) => {
      const key = name.split(' ')[0]!.toLowerCase();
      return ['price_index', 'usd_per_tonne', 'primary_t', 'expansion_t', 'recycled_t', 'opening_stock_t', 'closing_stock_t', 'goods_t', 'equipment_t', ...metalUses.map((k) => 'used_for_' + (k === 'remoteSolar' ? 'remote_solar' : k) + '_t')].map((u) => 'world_' + key + '_' + u);
    }),
  ].join(',')];
  for (const c of result.inputs) {
    if (iso && iso !== c.iso3) continue;
    const country = track(result.countries[c.iso3]!);
    for (const [t, r] of result.countries[c.iso3]!.entries()) {
      const w = result.world[t]!, b = r.business, x = r.stock, y = w.stock;
      const local = country[t]!, global = world[t]!;
      const e = r.energy, tax = r.revenue, payroll = r.payroll;
      const amounts = householdPay(c, r.salary, householdRates(c, r, cashInOutput(result, t)), household.level);
      const income = monthlyIncome(amounts, { household, investment }, global.payoutUnits * 100);
      const paths = householdPaths(r.career, household, amounts, income.ubi + income.cash, careerRates(c, r, amounts, household.level));
      const wires = lineTonnes(e.lineOrders);
      const claims = r.financing.position, mix = fundingMix(c.iso3);
      const fund = financingFlows(claims, r.financing.revaluation, r.currentAccount, r.crossBorder.fundingOut);
      lines.push([
        assumptions, c.iso3, '"' + c.name.replaceAll('"', '""') + '"', r.year, r.pop, r.laborForce, r.jobs.potential, r.jobs.inactive, r.hoursShare, r.olderShare, c.ordinaryGrowth ?? '',
        r.ubiProgram.state, r.ubiProgram.state === 'none' ? '' : r.ubiProgram.startedYear,
        r.ubiPerPerson / 12, r.ubiPerPerson / 12 * c.priceLevel, r.realConsumptionPerPerson / 12,
        r.priceIndex, r.shelterPrice,
        r.food.farm, r.food.retail, r.food.cost ?? '', r.food.calories ?? '', r.food.protein ?? '',
        r.food.quantity, r.food.production, r.food.fill,
        r.food.home, (r.food.production - r.food.home) * w.prices.food, (r.food.quantity - r.food.home) * w.prices.food,
        r.foodProject.first, r.foodProject.equipment, r.foodProject.power, r.foodProject.order,
        r.materials.foodCapacity, r.materials.foodScheduled, r.materials.syntheticFood,
        r.displacement, r.robots, r.aiWorkers,
        r.gdp, r.uses.netExports, r.foreignIncome, r.netForeignAssets, r.investment, r.consumption,
        r.currentAccount, r.financing.budget, r.financing.requested, r.financing.depth, r.financing.yield, r.financing.hurdle,
        r.financing.scarcity, r.financing.sought, fund.raised, fund.redeemed, fund.lent, fund.repaid, position(claims),
        r.financing.revaluation, claims.phase === 'issuing' ? claims.debt : 0, claims.phase === 'issuing' ? claims.equity : 0,
        fund.interest, fund.dividends, mix.equity, mix.source, mix.year ?? '',
        Number(c.fixedAssets?.observed ?? false), c.fixedAssets?.stockToGdp ?? '', c.fixedAssets?.active ?? '',
        c.fixedAssets?.wear ?? result.params.depreciation.structures, c.fixedAssets?.structureShare ?? '', r.capitalStock,
        r.district.productive, r.district.areaKm2, r.district.extraKm2, r.district.height, r.district.unitCost,
        r.district.renewedYears, r.district.terminalsKm2, r.district.solarKm2, r.district.fusionKm2,
        r.savings, r.windfall.shock, r.windfall.base, r.windfall.rate,
        tax.ordinary, tax.machines, tax.resourceRent, tax.sovereignFund, tax.foreignIncome,
        r.publicSpending, r.serviceShortfall, r.transfers, r.ubiPool,
        r.budget.debt, r.budget.interest, r.budget.borrowed, r.budget.repaid, r.budget.state,
        Object.values(e.supply).reduce((a, b) => a + b, 0), e.supply.fossil, e.supply.solar + e.supply.remote, e.supply.fusion, e.storageGwh, e.solarLandKm2,
        c.solarSites?.nearKm2 ?? '', c.solarSites?.remoteKm2 ?? '', result.params.solar.access, c.solarSites?.roofsKm2 ?? '',
        c.solarSites?.lineKm ?? '', e.supply.remote, e.remoteSourceTwh, e.season.direct + e.season.remote + e.season.imported,
        Math.max(0, e.season.potential - e.season.direct - e.season.remote - e.season.imported), e.season.congestion,
        e.season.nightUnservedTwh, e.season.night, ...e.season.monthly,
        e.travelSavedTwh, e.travelPausedTwh, e.demand.robotBuilding, e.demand.robots, e.demand.compute, e.machineUtilisation, e.unservedTwh, e.essentialTwh, e.essentialShortfallTwh,
        e.powered.compute, e.powered.primary, e.powered.expansion, e.powered.recycling,
        r.materials.foodCapacity ? r.materials.syntheticFood / r.materials.foodCapacity : '', e.powered.food,
        ...fuels.flatMap((k) => {
          const f = r.fuels[k];
          return [f.extracted, f.used, f.plant, f.capacity, f.reserves, f.resources, r.projects.paid[k],
            f.revenue, f.purchases, w.fuels[k].price, w.fuels[k].usdPerMwh];
        }),
        w.batteries.pricePerTonne, w.batteries.switchPrice, r.lithium.grid, r.lithium.other,
        w.batteries.collectorSaving, w.batteries.sodiumPremium, r.lithium.alternativeGwh, r.lithium.extracted, r.lithium.recycled, r.lithium.primarySold,
        r.lithium.recoveredSold, r.lithium.primaryStock, r.lithium.recoveredStock, r.lithium.inTransit,
        r.lithium.delivered, r.lithium.installed, r.lithium.otherCells, r.lithium.reserves,
        r.lithium.undeveloped, r.lithium.converted, r.lithium.capacity, r.lithium.added,
        r.lithium.sales, r.lithium.purchases, r.lithium.miningTwh, r.energy.powered.lithium, r.projects.paid.lithium,
        r.projects.pending.lithium, r.projects.completed.lithium, c.lithium?.production ?? '', Number(c.lithium?.allocated ?? false),
        r.emissionsMt, w.warmingSinceStart, w.heat.carbonWarming, w.heat.surface,
        w.heat.direct, w.heat.albedo, w.heat.deep, r.heat.primaryTwh, r.heat.netImports,
        r.heat.direct, r.heat.albedo, r.heat.local, r.heat.ambient, r.heat.cropYield, r.heat.humanProductivity,
        r.heat.coolingLoad, c.wind50 ?? '', c.solarSites?.ghi ?? '',
        e.demand.infrastructure, tax.business, r.ordinaryTax,
        c.ownership?.year ?? '', c.ownership?.year ? c.ownership.received.total - c.ownership.paid.total : '', c.ownership?.positionYear ?? '',
        r.crossBorder.received, r.crossBorder.paid, r.crossBorder.equityIn, r.crossBorder.equityOut, r.crossBorder.otherIn, r.crossBorder.otherOut,
        r.crossBorder.fundingIn, r.crossBorder.fundingOut, r.issuer.earnings, r.issuer.investment, r.issuer.cashFlow,
        ...[r.payBands.all, r.payBands.office, r.payBands.physical].flatMap(b => [b.p10, b.median, b.p90, b.gini]),
        r.salary.mean, r.salary.office, r.salary.physical, r.thinkerShare, r.officeTaskShare,
        r.jobs.employed, r.jobs.unemployment, r.jobs.unemployment * r.laborForce, r.jobs.exposed, r.jobs.officeHours, r.jobs.physicalHours,
        r.salary.office / (52 * r.jobs.officeHours), r.salary.physical / (52 * r.jobs.physicalHours), r.jobs.officeFit, r.jobs.physicalFit, c.work.rateYear ?? '',
        c.work.longTerm, c.work.durationYear ?? '', c.work.hoursYear ?? '', c.work.weekYear ?? '',
        ...roles.flatMap((source) => roles.map((dest) => r.jobs.flows[source][dest])),
        payroll.employees, payroll.officeEmployees, c.pay.employmentYear ?? '', c.pay.taxation ? payrollYear : '', payroll.personal, payroll.effective,
        payroll.net.mean, payroll.net.office, payroll.net.physical, payroll.rate.office, payroll.rate.physical,
        r.career.from, ...[r.career.office, r.career.physical].flatMap(x => {
          const y = careerEarnings(x, r);
          return [x.workers, x.gross, x.yearsPaid, x.uninterrupted, ...roles.map(k => x[k]), y.gross, y.takeHome, y.first];
        }),
        ...(['office', 'physical'] as const).flatMap(k => {
          const { mix, relative, tilt, gradient } = r.jobs.training[k];
          return [mix.first, mix.second, mix.established, relative,
            r.salary[k] * (1 + tilt.first * gradient), r.salary[k] * (1 + tilt.established * gradient)];
        }),
        paths.mean, paths.p10, paths.median, paths.p90, paths.allPaid, paths.nonePaid, paths.uninterrupted,
        household.level ?? 'average', household.office, household.physical, household.others, household.dividends,
        income.pay, income.ubi, income.cash, income.total,
        c.pay.meanYear ?? '', c.pay.meanYear ? c.pay.source?.agency ?? 'ILOSTAT' : 'Output per worker',
        c.pay.splitYear ?? '', c.pay.splitYear ? c.pay.splitAgency ?? 'ILOSTAT' : 'Median', c.pay.jobsYear ?? '',
        r.income.human, r.gni, b.gross, b.taxes, b.depreciation, b.earnings, b.investment, b.cashFlow,
        valuationDate, c.valuation ? 'local' : 'all-world', c.valuation?.pe ?? result.params.equity.pe,
        c.valuation ? c.valuation.yieldPct / 100 : result.params.equity.yield,
        w.borrowing.phase, w.borrowing.phase === 'replay' ? w.borrowing.sourceYear : '',
        w.borrowing.treasury, w.borrowing.spread, w.borrowing.coupon, Math.exp(w.borrowing.valuation),
        global.phase, schedule.buy, schedule.annual, schedule.feeBps, global.deposit, global.principal,
        ...payouts(local), ...payouts(global),
        investment, x.price, x.dividend, x.earningsPerShare, x.totalReturn,
        x.basis.method, x.basis.method === 'reference' ? '' : x.basis.replacement, x.basis.method === 'reference' ? '' : x.basis.runoff,
        x.issuance, x.listings, x.weight, local.priceOnly, local.reinvested, local.cashPaid,
        y.price, y.dividend, y.earningsPerShare, y.totalReturn, y.issuance, y.listings, global.priceOnly, global.reinvested, global.cashPaid,
        w.build.frontier, r.physicalAdoption, r.cognitiveAdoption, r.physicalAutomated, r.officeAutomated,
        r.robotOrders.desired, r.robotOrders.affordable, r.robotOrders.powered, r.robotOrders.bid, r.robotOrders.contracted,
        r.robotOrders.machine, r.robotOrders.generation, r.robotOrders.demandTwh, r.robotOrders.spareTwh, r.projects.paid.robots, r.projects.completed.robots, r.projects.robotLead,
        ...loads.flatMap(k => connectionFields.map(f => r.projects.connections[k][f])),
        e.gridOrders.requested, e.gridOrders.creditOnly, e.gridOrders.expected, gridOutput(r.projects.paid),
        e.lineOrders.mw, e.lineOrders.overlandMwKm, e.lineOrders.subseaMwKm, wires.steel, wires.aluminium, wires.copper, wires.lead,
        e.supply.imported, e.links.reduce((s, l) => s + l.used * (l.sent / l.delivered - 1), 0), e.hostedTwh,
        e.energyRoyalties, e.newSupplyCostPerMwh, e.projectReturn, e.newSupplyYears, e.newSupplyCarryPerMwh, e.supply.wind,
        result.params.siting.cost, e.sites.valuePerTwh, e.sites.paid, e.sites.received, e.sites.imported, e.sites.hosted,
        e.sites.operating.solar, e.sites.remote, e.sites.operating.wind, e.sites.operating.offshore, r.afterLeases,
        e.sites.operating.roofs, e.sites.signed.roofs, Math.max(0, r.projects.paid.solar - e.sites.signed.roofs), result.params.wind.access, c.windPotentialTwh, e.turbines.gw.wind, e.turbines.gw.offshore,
        e.turbines.capacity.wind, e.turbines.capacity.offshore, r.projects.pending.wind + r.projects.pending.offshore,
        r.projects.paid.wind, r.projects.paid.offshore, e.season.windDay, e.season.windNight,
        Math.max(0, e.season.windPotential - e.season.windDay - e.season.windNight),
        e.retrofit.expectedPerMwh, e.retrofit.investment, e.retrofit.stock, e.retrofit.intensity,
        e.retrofit.referenceTwh, e.retrofit.avoidedTwh, r.projects.paid.retrofit, r.projects.completed.retrofit,
        e.scarcityPerMwh,
        e.supply.geothermal, r.projects.paid.geothermal, e.geothermalRemaining, r.materials.mineRequests, w.build.metals.forwardPrice, w.build.metals.operatingPrice, w.build.metals.powerBidPrice,
        r.materials.conventional, r.materials.secondary, r.materials.recovered,
        r.materials.warehouseOpen, r.materials.warehouseClose, r.materials.ordinaryUse, r.materials.equipmentUse, e.demand.mining,
        r.projects.paid.mines, r.materials.mineAdditions, r.materials.grade, w.design.intensity, w.design.rework,
        w.robotPrice, w.build.auction.expected, w.build.auction.multiplier, w.build.rents, w.aiPrice, w.prices.mineral, w.prices.food, w.backstopShare.food, w.farmOnlyPrice, w.build.robots.constraint, w.build.grid.constraint, w.build.metals.constraint,
        w.equipmentMetalPrice, r.materials.minePrice, r.materials.expansionPrice,
        r.materials.inherited.copper, r.materials.inherited.lithium, r.materials.inherited.book,
        ...w.metals.flatMap((_, j) => [r.materials.legacyTonnes[j], r.materials.capacityTonnes[j], r.materials.scheduledTonnes[j],
          ...(['produced', 'active', 'extracted', 'pending', 'proposed', 'paid', 'completed'] as const)
            .map(key => r.materials.mineLots[key][j]! / usdPerTonne[j]!)]),
        ...w.metals.flatMap((x) => [x.price, x.usdPerTonne, x.primary, x.expansion, x.recycled, x.openingInventory, x.closingInventory, x.ordinary, x.equipment,
          ...metalUses.map((k) => x.equipmentByUse[k])]),
      ].join(','));
    }
  }
  return lines.join('\r\n') + '\r\n';
}
