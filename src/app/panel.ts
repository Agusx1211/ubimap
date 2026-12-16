import { farmFlows, foodPanel } from './food-panel';
import { financingFlows, position } from '../model/claims';
import { depthEvidence, foreignDepth, fundingMix } from '../data/external';
import { minesPanel } from './mines-panel';
import { batteryPanel } from './battery-panel';
import { climatePanel } from './climate-panel';
import { growthPanel } from './history-panel';
import { windPanel } from './wind-panel';
import { premisesPanel } from './premises-panel';
import { solarPanel } from './solar-panel';
import { INDICATOR_BY_ID } from '../data/registry';
import type { Provenance } from '../data/validate';
import type { CountryInput, CountryYear, Flow, TradeGood } from '../model';
import { barList, divergingBars, stackedBar, type Rendered } from './charts';
import { count, degrees, escapeHtml as esc, money, pct, times } from './format';
import { isIndicator, isUbi, METRICS, metricValue, section } from './scale';
import { amounts, trend, whatIf, type TrendView } from './trend';

import { comparison, facts, fold, hero, horizonNote, marker, note, rankingTable, rowOf, sum, tiles, twh } from './panel-parts';
import { fuelPanel } from './fuel-panel';
import { robotPanel } from './robot-panel';
import type { Trial } from './robot-trial';
import { powerOrders } from './power-orders';
import { countryBuild, worldBuild } from './build-panel';
import { financialPanel, incomeChanges } from './financial';

export interface View extends TrendView {
  trial?: Trial;
  metal?: number;
  spending?: import('../model/spending').Spending;
  replay?: import('../model/swings').Replay;
  from: number;
  ticks: number[];
  flows: Flow[];
  provenance: Record<string, Record<string, Provenance>>;
  values: Record<string, Record<string, number>>;
  trade: TradeGood | 'all';
}

export const GOOD_LABEL: Record<TradeGood, string> = {
  general: 'Other goods & services', food: 'Food', fuel: 'Fossil fuels', mineral: 'Minerals',
  experience: 'Tourism', ai: 'AI services', hardware: 'Robots & chips', power: 'Grid fees & site rents', capital: 'Foreign income',
};

function sourceTable(view: View, iso: string) {
  const values = view.values[iso]!;
  const entries = Object.entries(view.provenance[iso]!).map(([id, p]) => {
    const d = INDICATOR_BY_ID.get(id)!;
    const url = /^https?:/.test(p.src) ? `<a href="${esc(p.src)}" target="_blank" rel="noopener">Source ↗</a>` : '';
    const status = p.fallback ? 'default' : p.imputed ? 'imputed' : p.est ? 'estimate' : p.y < d.minYear ? 'older data' : '';
    const v = values[id]!;
    return { status, row: `<tr><td>${esc(d.label)}${status ? ` <strong>· ${status}</strong>` : ''}<small>${Number(v.toPrecision(4)).toLocaleString('en-US')} ${esc(d.unit)} · ${p.y || 'default'}</small></td><td>${url}</td></tr>` };
  });
  const uncertain = entries.filter((x) => x.status);
  return note(`${uncertain.length} of ${entries.length} indicators use estimates, defaults or older data. Population and age projections use the UN medium scenario.`) +
    '<p class="sources"><a href="https://population.un.org/wpp" target="_blank" rel="noopener">UN population ↗</a> · <a href="https://globalenergymonitor.org/projects/global-integrated-power-tracker" target="_blank" rel="noopener">GEM power projects ↗</a> · <a href="https://data.imf.org/Datasets/IMTS" target="_blank" rel="noopener">IMF trade ↗</a></p>' +
    `<table class="source-table">${[...uncertain, ...entries.filter((x) => !x.status)].map((x) => x.row).join('')}</table>`;
}

export function partners(flows: Flow[], iso: string, direction: 'from' | 'to') {
  const opposite = direction === 'from' ? 'to' : 'from';
  const totals = new Map<string, number>();
  for (const f of flows) {
    if (f[direction] === iso) totals.set(f[opposite], (totals.get(f[opposite]) ?? 0) + f.value);
  }
  return [...totals].sort((a, b) => b[1] - a[1]).slice(0, 5);
}

function fundingPanel(c: CountryInput, r: CountryYear) {
  const bid = r.financing, proof = foreignDepth(c.iso3);
  const local = Math.min(r.savings, r.investment);
  const drawn = Math.max(0, -r.currentAccount);
  const mix = fundingMix(c.iso3);
  const source = mix.source === 'IMF' ? 'IMF ' + mix.year : mix.source === 'EWN' ? 'Estimated from EWN ' + mix.year : 'Sample median';
  const flows = financingFlows(bid.position, bid.revaluation, r.currentAccount, r.crossBorder.fundingOut);
  const open = position(bid.position);
  const origin = proof.years ? c.name + ' ran a current account deficit in ' + proof.years + ' observed ' +
    (proof.years === 1 ? 'year' : 'years') + ' from 1990 to 2025.' :
    'No observed deficit years for this country. We use the pooled estimate.';
  const verdict = !bid.depth
    ? 'New investment stays domestic. Starting foreign holdings still earn income.'
    : r.year === 2026 ? 'At the start, expected returns match the cost of capital.'
    : 'Investors compare last year’s earnings after existing claims with the cost of capital. Higher returns attract more of the world’s savings.';
  return '<h4>Who funds new projects</h4>' + facts([
    ['Estimated funding', money(bid.budget)], ['Eligible orders', money(bid.requested)], ['Investment paid', money(r.investment)],
    ['From domestic saving', money(local)],
    ...(drawn > 1 ? [['Earlier lending drawn back', money(flows.redeemed)], ['New foreign funds', money(flows.raised)]] as [string, string][] : []),
    ...(r.currentAccount > 1 ? [['Prior funding repaid', money(flows.repaid)], ['New savings invested abroad', money(flows.lent)]] as [string, string][] : []),
    ['Still unfunded', money(Math.max(0, bid.requested - r.investment))],
  ]) + note('These are orders that could be filled at current prices. The initial wish list can be larger. ' + verdict) +
    facts([
      ['Project earnings after claims', pct(bid.yield, 1)], ['Cost incl. country risk', pct(bid.hurdle, 1)],
      ['Large historical draw', pct(proof.share, 1) + ' of GDP'], ['Scenario scale', pct(bid.depth, 1) + ' of GDP'],
      ['Sought from abroad', money(bid.sought)], ['Received from abroad', money(drawn)],
    ]) + note(origin + ' We estimate the upper tenth of deficit sizes using national and global data. In ' +
      depthEvidence.fitted.tests + ' later deficit years worldwide, ' + pct(depthEvidence.fitted.coverage, 1) +
      ' were within that estimate. Actual financing can exceed it when returns are high.') +
    '<h4>New claims since 2026</h4>' + facts([
      ['Target share in equity', pct(mix.equity, 1)], ['Financing mix', source],
      ['Opening net value', money(open)], ['Gain or loss on shares', money(bid.revaluation)],
      ['Net lending this year', money(r.currentAccount)], ['Closing net value', money(open + bid.revaluation + r.currentAccount)],
      ['Interest paid', money(flows.interest)], ['Dividends paid', money(flows.dividends)],
    ]) + note('Positive values are net assets abroad. New investors buy shares at the closing price. Project debt pays its agreed rate from available earnings. Price gains change wealth separately from income.') +
    '<p class="sources"><a target="_blank" rel="noopener" href="https://data.imf.org/Datasets/IIP">IMF investment positions ↗</a></p>';
}

function countryTrade(view: View, c: CountryInput, row: CountryYear) {
  const partnersHtml = (direction: 'from' | 'to') => {
    const items = partners(view.flows, c.iso3, direction);
    return items.map(([iso, value]) => {
      const country = view.result.inputs.find((x) => x.iso3 === iso)!;
      return `<li><button data-iso3="${iso}">${esc(country.name)}</button><span>${money(value)}</span></li>`;
    }).join('') || '<li>None</li>';
  };
  const labels = Object.entries(GOOD_LABEL).filter(([good]) => good !== 'capital');
  const select = `<select id="goods" aria-label="Filter trade routes"><option value="all">All sectors</option>${labels.map(([good, label]) =>
    `<option value="${good}" ${view.trade === good ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select>`;
  const bars = divergingBars(labels.map(([good, label]) => {
    const value = row.netExports[good as keyof typeof row.netExports];
    return { label, value, display: money(value) };
  }));
  return `<div class="detail-head"><h4>Map routes</h4>${select}</div>
    <div class="partners"><div><h4><i></i>Sells to</h4><ol>${partnersHtml('from')}</ol></div><div><h4><i></i>Buys from</h4><ol>${partnersHtml('to')}</ol></div></div>` +
    (view.trade === 'food' ? farmFlows(c, row, view.result.world[view.t]!.prices.food) +
      note('Food routes use OECD links where available. Partners change as the quantities bought and sold change.') :
      note('Power follows supply contracts. Food can move both ways. Other routes allocate net sales by sector using IMF trade links and distance.')) +
    '<h4>Net exports by sector</h4>' + bars +
    facts([['Net exports', money(row.uses.netExports)], ['Net investment income', money(row.foreignIncome)], ['Bloc transfers', money(row.transfers)],
      ['Net lending', money(row.currentAccount)], ['Opening position at cost', money(row.netForeignAssets)]]) +
    note('Annual flows in general goods at 2026 prices. Net lending falls below zero when a country borrows or sells assets.') +
    fundingPanel(c, row) +
    (Math.abs(row.windfall.shock) > 1 ? '<h4>Commodity price effects</h4>' + facts([
      ['Export gain or loss', money(row.windfall.shock)],
      ['Normal saving rate', pct(row.windfall.base, 1)], ['Adjusted saving rate', pct(row.windfall.rate, 1)],
    ]) + note('Reprices this year’s fuel and metal exports and inputs against the preceding ' +
       view.result.params.windfall.years + ' years. The model assumes an exporter aims to save ' +
       pct(view.result.params.windfall.saving) + ' of temporary gains. Lower prices can reduce new saving to zero. Actual saving depends on available projects and government borrowing.') : '') +
    '<h4>Who earns investment income</h4>' + facts([
      ['Received by residents', money(row.crossBorder.received)], ['Paid to foreign owners', money(row.crossBorder.paid)],
      ['Earnings on overseas equity', money(row.crossBorder.equityIn)], ['Earnings for foreign shareholders', money(row.crossBorder.equityOut)],
      ['Public funds’ part of receipts', money(row.crossBorder.sovereign)],
      ['Net on new financing', money(row.crossBorder.fundingIn - row.crossBorder.fundingOut)],
    ]) + '<h4>Starting investment income</h4>' + facts([
      [c.ownership?.year ? 'IMF net · ' + c.ownership.year : 'Reported net', c.ownership?.year ? money(c.ownership.received.total - c.ownership.paid.total) : 'Unavailable'],
      ['Model net · 2026', money(view.result.countries[c.iso3]![0]!.foreignIncome)],
      ['Gross asset data', c.ownership?.positionYear ? 'EWN ' + c.ownership.positionYear : 'Net position only'],
    ]) + note((c.ownership?.year ? 'Reported flows cover investment income.' :
      c.ownership ? 'Estimated from external positions and observed yields.' : 'Estimated from net assets and public holdings.') +
      ' Starting payments balance across the modeled countries. Equity earnings respond to profitability and dilution. Public funds are included in receipts.') +
    '<p class="sources"><a target="_blank" rel="noopener" href="https://data.imf.org/Datasets/BOP">IMF investment income ↗</a> · <a target="_blank" rel="noopener" href="https://www.brookings.edu/articles/the-external-wealth-of-nations-database/">External Wealth of Nations ↗</a></p>';
}

function energyAccount(view: View, row: CountryYear, c: CountryInput) {
  const e = row.energy, d = e.demand, s = e.supply;
  const bars = (values: [string, number][]) => barList(values.map(([label, value]) => ({ label, value, display: twh(value) })));
  const total = sum({ ...d });
  const losses = e.links.reduce((x, l) => x + l.used * (l.sent / l.delivered - 1), 0);
  const abroad = new Map<string, number>();
  for (const l of e.links) if (l.used > 0 && l.from !== c.iso3) abroad.set(l.from, (abroad.get(l.from) ?? 0) + l.used);
  const suppliers = Array.from(abroad, ([from, used]) => ({ from, used })).sort((a, b) => b.used - a.used).slice(0, 5);
  const imports = suppliers.length ? '<h4>Largest power suppliers</h4>' +
    facts(suppliers.map((l) => [view.result.inputs.find((x) => x.iso3 === l.from)!.name, twh(l.used)])) +
    facts([['Power lost in transit', twh(losses)], ['Net grid fees & site rents', money(e.energyRoyalties)]]) +
    note('Suppliers reserve land for solar farms. Buyers fund the panels, batteries and transmission lines, and pay the host for electricity used.') : '';
  return facts([
    ['Energy delivered', twh(total)], ['Old projects ready next January', twh(e.inherited.thermal + e.inherited.coalPlant + e.inherited.clean)], ['Unmet demand at full use', twh(e.unservedTwh)],
    ['Priority demand', twh(e.essentialTwh)], ['Unmet priority demand', twh(e.essentialShortfallTwh)],
    ['Work travel avoided at shorter hours', twh(e.travelSavedTwh)],
    ['Work travel avoided by nonparticipants', twh(e.travelPausedTwh)],
    ['New firm power per MWh', money(e.newSupplyCostPerMwh)], ['Of which lost industrial output', money(e.scarcityPerMwh)],
    ['Of which construction delay', money(e.newSupplyCarryPerMwh)], ['Time to first power', e.newSupplyYears.toFixed(1) + ' years'],
    ['Required annual return', pct(e.projectReturn, 1)],
    ['Robot hours powered', pct(e.machineUtilisation)], ['Industrial throughput served', pct(e.industrialUtilisation)],
    ['Compute hours powered', d.compute || row.computeGw ? pct(e.powered.compute) : '—'],
    ['Recycling hours powered', row.materials.scrapAvailable ? pct(e.powered.recycling) : '—'],
    ['Existing mine hours powered', row.materials.conventionalCapacity ? pct(e.powered.primary) : '—'],
    ['New mine hours powered', row.materials.mineCapacity ? pct(e.powered.expansion) : '—'],
    ['Food plant hours powered', row.materials.foodCapacity ? pct(e.powered.food) : '—'],
    ['Battery capacity', count(e.storageGwh) + ' GWh'], ['New batteries ordered', count(e.storageBuiltGwh) + ' GWh'],
    ['Solar farms on land', `${count(e.solarLandKm2)} km² · ${pct(e.solarLandKm2 / c.landKm2, 1)}`],
    ['Unclaimed deep geothermal potential', twh(e.geothermalRemaining)], ['Geothermal under construction', twh(row.projects.pending.geothermal)],
    ['Solar capacity hosted for others', twh(e.hostedTwh)], ['Fusion under construction', twh(e.fusionUnderConstruction)],
    ['Emissions', count(row.emissionsMt) + ' Mt CO₂'],
  ]) + '<h4>Energy use</h4>' + bars([
    ['Homes & travel', d.homes], ['Farms, industry & transport', d.production], ['Robots at work', d.robots],
    ['Robot fabrication', d.robotBuilding], ['Power, chips & other equipment', d.infrastructure], ['AI compute', d.compute], ['Synthetic food', d.syntheticFood], ['Mining & recycling', d.mining],
  ]) + '<h4>Energy sources</h4>' + bars([
    ['Existing clean plants', s.existingClean], ['New solar', s.solar + s.remote], ['New wind', s.wind], ['Deep geothermal', s.geothermal], ['Fusion', s.fusion],
    ['Imported solar', s.imported], ['Fossil fuels', s.fossil],
  ]) + '<h4>Industrial upgrades</h4>' + facts([
    ['Expected cost of new power', money(e.retrofit.expectedPerMwh) + '/MWh'],
    ['Spending on new equipment', money(e.retrofit.investment)],
    ['Power saved at current output', twh(e.retrofit.avoidedTwh)],
    ['Power per unit vs. no upgrades', pct(e.retrofit.intensity, 1)],
  ]) + note('Firms compare the cost of more efficient equipment with recent connection costs. Upgrades need metal, production capacity and financing. Savings start when the equipment is installed.') +
    imports + note('Energy is measured as equivalent electricity. Committed construction, essential home use and basic services get priority. Other users compete on expected sales per unit of power. Solar has to cover seasonal, storage and transmission losses. Builders count the years their investment earns nothing while a plant or line is under construction. When sites run out, the cost of a new connection includes the value of industrial output it could displace.');
}

const fundingColors = ['#418f9d', '#17745b', '#c8873d', '#7965a6', '#658842'];
function funding(view: View, row: CountryYear) {
  const r = row.revenue, p = view.result.params;
  const gross = sum({ ...r });
  const monthly = (v: number) => money(v / (row.pop * row.priceIndex * 12));
  const sources: [string, number][] = [
    ['Ordinary taxes', r.ordinary], ['Business profits', r.business], ['Robots, AI & manufacturers', r.machines], ['Resource rents', r.resourceRent],
    ['Sovereign fund & foreign taxes', r.sovereignFund + r.foreignIncome],
  ];
  const surplus = Math.max(0, gross - row.publicSpending);
  const budget: [string, string][] = [
    ['Total revenue', monthly(gross)], ['Services & benefits needed', monthly(row.publicSpending - row.budget.interest)],
    ['Debt interest', monthly(row.budget.interest)], ['Budget before borrowing', monthly(gross - row.publicSpending)],
  ];
  if (row.budget.borrowed > 0) budget.push(['Borrowed for services', monthly(row.budget.borrowed)]);
  if (row.budget.state === 'shortfall') budget.push(['Unfunded services', monthly(row.serviceShortfall)]);
  if (row.budget.repaid > 0) budget.push(['Surplus used to repay debt', monthly(row.budget.repaid)]);
  const retained = surplus - row.budget.repaid - (row.ubiPool - row.transfers);
  if (retained > 1) budget.push(['Surplus kept for other uses', monthly(retained)]);
  if (row.transfers !== 0) {
    budget.push(['Domestic UBI contribution', monthly(row.ubiPool - row.transfers)], ['EU transfer, net', monthly(row.transfers)]);
  }
  budget.push(['Paid per resident', monthly(row.ubiPool)], ['Gross public debt / GDP', pct(row.budget.debt / row.gdp, 1)]);
  return note('Per resident per month, in 2026 US purchasing power.') +
    stackedBar(sources.map(([label, value], i) => ({ label, value, color: fundingColors[i]!, display: monthly(value) }))) +
    facts(budget) + note(`Payments start after ${pct(p.ubiTriggerDisplacement)} of tasks are automated and phase in over ${p.ubiPhaseInYears} years. Up to ${pct(p.ubiShareOfSurplus)} of the surplus after services and interest is distributed. Borrowing can cover services only. Machine taxes exclude the cost of replacing worn equipment.`);
}

function country(view: View, c: CountryInput): Rendered {
  const { result, metric, t } = view;
  const rows = result.countries[c.iso3]!, row = rows[t]!, base = rows[0]!, u = row.uses;
  const program = row.ubiProgram;
  const firstPayment = view.summaries[view.pace]!.ubi[c.iso3]!.findIndex((v) => v > 0);
  const start = result.years[firstPayment];
  const status = program.state === 'none' ? (start ? `First payment in ${start}` : 'No payment by 2100') :
    row.ubiPool <= 0 ? 'Program open · no payment' : program.state === 'phase_in' ? `Phasing in since ${program.startedYear}` : `Program since ${program.startedYear}`;
  const display = isUbi(metric) ? metric : 'ppp';
  const monthly = metricValue(display, row, c);
  const heroText = display === 'ppp' ? '2026 US purchasing power' : display === 'local' ? '2026 local prices, in USD' : 'of 2026 GDP per person';
  const focused = isIndicator(metric);
  const primary = focused ? hero(METRICS[metric].label, METRICS[metric].format(metricValue(metric, row, c)), '', METRICS[metric].title) :
    hero('UBI per resident', METRICS[display].format(monthly), display === 'share' ? 'of 2026 income' : '/ month', heroText);
  const chart = trend(view);
  const consumption = row.realConsumptionPerPerson;
  const income = row.income;
  const output: [string, number][] = [
    ['Consumption & services', u.consumption], ['Buildings & equipment', u.structures], ['Robots', u.robots], ['AI compute', u.compute],
    ['Energy & storage', u.energy], ['Extraction, processing & upgrades', u.processing], ['Net exports', u.netExports],
  ];
  const shares: [string, number][] = [
    ['Human labor', income.human], ['Buildings & equipment', income.structures], ['Robots', income.robots], ['AI & hardware makers', income.ai + income.makers],
    ['Food & resources', income.food + income.fuel + income.mineral], ['Tourism', income.experience], ['Housing', income.shelter], ['Power site rents', income.sites], ['Foreign income', income.foreign],
  ];
  const shareBars = (items: [string, number][], total: number) =>
    divergingBars(items.map(([label, value]) => ({ label, value, display: pct(value / total, 1) })));
  const head = `<div class="panel-head"><button class="back-link" data-close>← World</button>${marker(row.year)}</div>
    <div class="country-title"><h2>${esc(c.name)}</h2><span>${c.iso3}</span></div>` +
    primary +
    `<div class="program"><i class="${row.ubiPool > 0 ? 'on' : ''}"></i>${status}</div>` +
    tiles([focused ? ['UBI / month', money(monthly)] : ['Automated work', pct(row.displacement)],
      metric === 'prices' ? ['Automated work', pct(row.displacement)] : ['Cost of living', times(row.priceIndex)], ['Population', count(row.pop)]]) +
    horizonNote(view) + chart.html + whatIf(view);
  const household = facts([
    ['Monthly UBI at local 2026 prices', money(metricValue('local', row, c))], ['Monthly UBI at US prices', money(row.ubiPerPerson / 12)],
    ['Share of 2026 GDP per person', pct(metricValue('share', row, c))], ['Consumption per resident', money(consumption / 12) + '/mo'],
    ['Consumption vs. 2026', times(consumption / base.realConsumptionPerPerson)], ['Housing cost vs. 2026', times(row.shelterPrice)],
    ['Employed', count(row.jobs.employed)], ['Looking for work', pct(row.jobs.unemployment, 1)], ['Paid hours vs. 2026 schedule', pct(row.hoursShare, 1)],
    ['Residents aged 65+', pct(row.olderShare)], ['Office workers’ annual pay', money(row.salary.office)],
    ['Physical workers’ annual pay', money(row.salary.physical)], ['Robots installed', count(row.robots)],
    ['AI worker equivalents', count(row.aiWorkers)], ['Local compute', count(row.computeGw) + ' GW'],
  ]) + note('Consumption includes public services and investment income spent by households. UBI is one source of spending power.');
  const heat = climatePanel(result.world[t]!, row, metric === 'warming');
  const html = head + comparison(view, c) + robotPanel(view) +
    (metric === 'warming' ? heat : '') +
    fold('funding', 'What funds the payment', funding(view, row), true) +
    incomeChanges(view) +
    fold('life', 'Living costs, work & population', household) + foodPanel(view, c) +
    fold('output', 'Income & use of output', '<h4>Share of national income</h4>' + shareBars(shares, row.gni) +
      '<h4>Where domestic output goes</h4>' + shareBars(output, row.gdp) +
      facts([['Buildings & equipment in use', money(row.capitalStock)], ['Under construction', money(row.constructionInProgress)]]) +
      note('Consumption, investment and net exports add up to domestic output. Project duration depends on the type of work and the available labor.')) +
    fold('trade', 'Trade & foreign ownership', countryTrade(view, c, row)) +
    countryBuild(view, row) + powerOrders([row]) +
    fold('energy', 'Energy, land & materials', energyAccount(view, row, c) +
      facts([['Retired metal recovered', money(row.materials.recovered)], ['Low-grade metal output', money(row.materials.secondary)], ['Synthetic food output', money(row.materials.syntheticFood)]]) +
      note('Quantities of food and metal are valued at fixed 2026 prices.')) +
    (metric === 'warming' ? '' : heat) +
    premisesPanel(c, row) +
    solarPanel(c, row, result.params.solar.access) +
    windPanel(c, row, result.params.wind.access) +
    minesPanel(result.world[t]!, [row], c, view.metal) +
    batteryPanel(result.world[t]!, [row], c) +
    fuelPanel(result.world[view.t]!, [row], true) +
    fold('sources', 'Data & assumptions', sourceTable(view, c.iso3));
  return { html, wire: chart.wire };
}

function world(view: View): Rendered {
  const { result, t, metric } = view;
  const w = result.world[t]!;
  const rows = result.inputs.map((c) => rowOf(view, c.iso3));
  const total = (f: (row: CountryYear) => number) => rows.reduce((a, r) => a + f(r), 0);
  const paying = rows.filter((r) => r.ubiPool > 0);
  const coverage = total((r) => r.ubiPool > 0 ? r.pop : 0) / w.pop;
  const automation = total((r) => r.displacement * r.laborForce) / total((r) => r.laborForce);
  const displayed = isUbi(metric) ? metric : 'ppp';
  const median = amounts(view.summaries[view.pace]!, result.inputs, null, displayed)[t]!;
  const chart = trend(view);
  const basis = displayed === 'ppp' ? '2026 US purchasing power' : displayed === 'local' ? '2026 local prices, in USD' : 'Relative to 2026 GDP per person';
  const clean = 1 - total((r) => r.energy.supply.fossil) / total((r) => sum({ ...r.energy.supply }));
  const currentConsumption = total((r) => r.realConsumptionPerPerson * r.pop) / w.pop;
  const firstConsumption = result.inputs.reduce((s, c) => s + result.countries[c.iso3]![0]!.realConsumptionPerPerson * c.pop, 0) / result.world[0]!.pop;
  const focused = isIndicator(metric);
  const mainValue = focused ? amounts(view.summaries[view.pace]!, result.inputs, null, metric)[t]! : median;
  const primary = focused ? hero(METRICS[metric].label, METRICS[metric].format(mainValue), '', METRICS[metric].title +
    (metric === 'prices' ? ' · population average' : '')) :
    hero('Median UBI per resident', METRICS[displayed].format(median), displayed === 'share' ? 'of 2026 income' : '/ month', basis + ' · weighted by population');
  const heat = climatePanel(w, undefined, metric === 'warming');
  const html = `<div class="panel-head"><h2>World overview</h2>${marker(w.year)}</div>` +
    primary +
    tiles([['Receive UBI', pct(coverage)], focused ? ['Median UBI / mo', money(median)] : ['Automated work', pct(automation)], ['Population', count(w.pop)]]) +
    horizonNote(view) + chart.html + whatIf(view) +
    (metric === 'warming' ? heat : '') +
    robotPanel(view) + rankingTable(view) +
    worldBuild(view) + powerOrders(rows) + incomeChanges(view) + foodPanel(view) +
    fold('distribution', 'Households & public finances', facts([
      ['Economies paying UBI', `${paying.length} of ${rows.length}`], ['Residents receiving UBI', count(total((r) => r.ubiPool > 0 ? r.pop : 0))],
      ['Mean monthly UBI', money(total((r) => r.ubiPerPerson * r.pop) / w.pop / 12)],
      ['Consumption per resident', money(currentConsumption / 12) + '/mo'], ['Consumption vs. 2026', times(currentConsumption / firstConsumption)],
      ['Annual UBI as a share of GDP', pct(total((r) => r.ubiPool) / w.gdp, 1)],
      ['Gross public debt / GDP', pct(total((r) => r.budget.debt) / w.gdp, 1)],
      ['Economies borrowing for services', String(rows.filter((r) => r.budget.borrowed > 0).length)],
      ['Public service costs unfunded', pct(total((r) => r.serviceShortfall) / total((r) => r.publicSpending), 1)],
      ['Annual investment share', pct(total((r) => r.investment) / w.gdp)], ['Employed', count(total((r) => r.jobs.employed))],
      ['Looking for work', pct(total((r) => r.jobs.unemployment * r.laborForce) / total((r) => r.laborForce), 1)],
      ['Paid hours vs. 2026 schedule', pct(total((r) => r.hoursShare * r.jobs.employed) / total((r) => r.jobs.employed), 1)],
      ['Residents aged 65+', pct(total((r) => r.pop * r.olderShare) / w.pop)],
    ]) + note('Every resident of a paying country gets the same amount. The median includes residents who receive zero. Consumption includes public services.')) +
    fold('technology', 'Automation & production', facts([
      ['Robots installed', count(total((r) => r.robots))], ['Robots ordered', count(w.robotsBuilt)],
      ['Ready next January', count(w.build.robots.delivered)], ['New robot price', money(w.robotPrice)],
      ['Physical workers per robot', w.robotWork.toFixed(1)], ['AI worker equivalents', count(total((r) => r.aiWorkers))],
      ['AI cost per worker-year', money(w.aiPrice)], ['Compute per AI worker', count(w.computeKwPerWorker * 1000) + ' W'],
      ['New computing capacity', count(w.computeBuiltGw) + ' GW'], ['AI research gain this year', pct(w.researchGain, 2)],
      ['General energy trend vs. 2026', pct(w.processIntensity)],
    ]) + note('Automated work is a labor-force-weighted share of tasks. It does not measure unemployment.')) +
    fold('world-energy', 'Energy, resources & climate', facts([
      ['Energy delivered', twh(total((r) => sum({ ...r.energy.supply })))], ['Low-carbon share', pct(clean)],
      ['Unmet demand at full use', twh(total((r) => r.energy.unservedTwh))],
      ['Unmet priority demand', twh(total((r) => r.energy.essentialShortfallTwh))],
      ['Pre-2026 projects ready next January', twh(total((r) => r.energy.inherited.clean + r.energy.inherited.thermal + r.energy.inherited.coalPlant))],
      ['Robot fabrication', twh(total((r) => r.energy.demand.robotBuilding))], ['Robots at work', twh(total((r) => r.energy.demand.robots))],
      ['Compute', twh(total((r) => r.energy.demand.compute))], ['Fusion generation', twh(total((r) => r.energy.supply.fusion))],
      ['Deep geothermal', twh(total((r) => r.energy.supply.geothermal))],
      ['Geothermal potential left', twh(total((r) => r.energy.geothermalRemaining))],
      ['Industrial upgrades', money(total((r) => r.energy.retrofit.investment))],
      ['Power saved at current output', twh(total((r) => r.energy.retrofit.avoidedTwh))],
      ['New wind generation', twh(total((r) => r.energy.supply.wind))],
      ['Onshore turbines', count(total((r) => r.energy.turbines.gw.wind)) + ' GW'],
      ['Offshore turbines', count(total((r) => r.energy.turbines.gw.offshore)) + ' GW'],
      ['Extra wind used at night', twh(total((r) => r.energy.season.windNight))],
      ['Extra solar power used', twh(total((r) => r.energy.season.direct + r.energy.season.imported + r.energy.season.remote))],
      ['Supply gap at night', twh(total((r) => r.energy.season.nightUnservedTwh))],
      ['New building sites', count(total((r) => r.district.extraKm2)) + ' km²'],
      ...(result.params.toggles.fusion ? [['Fusion plant sites', count(total((r) => r.district.fusionKm2)) + ' km²'] as [string, string]] : []),
      ['Power receiving stations', count(total((r) => r.district.terminalsKm2)) + ' km²'],
      ['Solar land', count(total((r) => r.energy.solarLandKm2)) + ' km²'],
      ['Share of all land', pct(total((r) => r.energy.solarLandKm2) / result.inputs.reduce((s, c) => s + c.landKm2, 0), 2)],
      ['Annual site rents', money(total((r) => r.income.sites))],
      ['Paid across borders', money(total((r) => r.energy.sites.imported))], ['Batteries installed', count(total((r) => r.energy.storageGwh)) + ' GWh'],
      ['New cells funded', count(w.storageBuiltGwh) + ' GWh'],
      ['Of which lithium-free', count(w.batteries.alternativeGwh) + ' GWh'],
      ['Food from electricity', pct(w.backstopShare.food, 1)], ['Metals from recycling', pct(w.recyclingShare, 1)],
      ['Food price vs. 2026', times(w.prices.food)], ['Metal price vs. 2026', times(w.prices.mineral)],
      ...(w.backstopShare.food > 0 ? [['Direct food price saving', pct(1 - w.prices.food / w.farmOnlyPrice, 2)] as [string, string]] : []),
      ['Annual emissions', w.emissionsGt.toFixed(1) + ' Gt CO₂'], ['Warming since 2026', degrees(w.warmingSinceStart)],
    ]) + (w.backstopShare.food > 0 ? note('The direct saving compares this year’s food price to a harvest-only market with the same farms, budgets and other prices.') : '') + note(`Grid storage and other users bid for lithium. With lithium at its reference price, alternatives cost ${pct(result.params.lithium.alternativePremium)} extra. The temperature panel separates CO₂, waste heat and sunlight absorbed at solar farms.`)) +
    (metric === 'warming' ? '' : heat) +
    minesPanel(w, rows, undefined, view.metal, result.inputs) +
    batteryPanel(w, rows) +
    fuelPanel(w, rows) +
    fold('scope', 'Scope & checks', note(`This projection covers ${rows.length} economies trading with one another. It uses UN medium population projections and IMF trade links. Select a country to inspect its sources, assumptions and estimates.`) +
      facts([['Automation trigger', pct(result.params.ubiTriggerDisplacement)], ['Share of surplus distributed', pct(result.params.ubiShareOfSurplus)],
        ['Office task ceiling', pct(result.params.automatableMax)], ['Physical task ceiling', pct(result.params.toggles.earlyRobots ? 0.99 : result.params.automatableMax)], ['Market clearing', w.solver.status === 'converged' ? 'Converged' : 'Approximate'],
        ['Model warnings this year', String(result.issues.filter((issue) => issue.year === w.year).length)]]) +
      note('The checks detect inconsistent accounts and physical limits. They cannot establish how likely a scenario is.'));
  return { html, wire: chart.wire };
}

export function renderPanel(view: View): Rendered {
  const c = view.result.inputs.find((x) => x.iso3 === view.selected);
  const rendered = section(view.metric) === 'ppp' ? (c ? country(view, c) : world(view)) : financialPanel(view, c);
  return { ...rendered, html: rendered.html + growthPanel(c) };
}
