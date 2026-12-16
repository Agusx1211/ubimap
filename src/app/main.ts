import { entryCsv } from './entry-report';
import { defaultShare, isListingBasis } from '../model/listings';
import topologyUrl from 'world-atlas/countries-50m.json?url';
import { COUNTRY_BY_ISO3 } from '../data/countries';
import { loadDataset, readData } from './data';
import { FIRST_YEAR, LAST_YEAR } from '../model/horizon';
import { bilateralFlows, type Flow } from '../model/trade';
import type { Good, ProjectionView } from '../model/types';
import { setupSettings } from './settings';
import { $, setupSearch, sliderFill } from './controls';
import { maxSpending, parseSpending } from '../model/spending';
import { spendingCsv } from './spending-report';
import { pairedCsv } from './robot-report';
import { otherRobots } from './robot-trial';
import { scenarioCsv } from './export';
import { escapeHtml } from './format';
import { WorldMap, type Arc } from './map';
import { payLevel } from '../model/household';
import { parseReplay } from '../model/swings';
import { swings } from '../data/swings';
import { linkDetails, navigateDetails } from './details';
import { investmentFrom, MAX_INVESTMENT, locationFor, readLocation, metalFrom } from './navigation';
import { partners, renderPanel } from './panel';
import { ModelRunner } from './runner';
import { canFit, colorFor, isUbi, METRICS, metricValue, ramp, scaleTicks, section, type Metric } from './scale';
import { advanceTime, LEVERS, LEVER_KEYS, PACES, scenarioKey, standard, TOGGLE_KEYS, visibleResult, type Playback, type Scenario, type TimeAction } from './scenario';

const [dataset, topology] = await Promise.all([loadDataset(), readData(topologyUrl)]).catch((error: Error) => {
  $('#busy').hidden = true;
  $('#panel').setAttribute('aria-busy', 'false');
  $('#panel').innerHTML = `<h2>Map data unavailable</h2><p>${escapeHtml(error.message)}</p><button class="apply" id="retry">Reload</button>`;
  $('#retry').onclick = () => location.reload();
  throw error;
});
const modeled = new Set(Object.keys(dataset.countries));
let state = readLocation(location.hash, modeled);
let playback: Playback = { state: 'paused', year: state.year };
const runner = new ModelRunner();
const panel = $('#panel'), tooltip = $('#tooltip');
const yearInput = $<HTMLInputElement>('#year');
const metricSelect = $<HTMLSelectElement>('#metric');
const download = $<HTMLButtonElement>('#export');
type Download = { phase: 'idle' | 'failed' } | { phase: 'preparing' };
let exporting: Download = { phase: 'idle' };
const mobile = window.matchMedia('(max-width: 800px)');
const map = new WorldMap($<SVGSVGElement>('#map'), topology, dataset.mapIds, modeled, {
  onHover: showTooltip, onSelect: selectCountry,
});

function showTooltip(iso: string | null, ev: PointerEvent | null) {
  tooltip.hidden = true;
  if (!iso || !ev || ev.pointerType === 'touch' || ev.buttons) return;
  const result = visibleResult(runner.run, state.year, state.from);
  if (!result) return;
  const input = result.inputs.find((x) => x.iso3 === iso)!;
  const row = result.countries[iso]![state.year - FIRST_YEAR]!;
  const def = METRICS[state.metric];
  const value = def.format(metricValue(state.metric, row, input, state, result, runner.summary(state.scenario)));
  tooltip.innerHTML = `<strong>${escapeHtml(input.name)}</strong><span>${state.year}</span><div>${def.label} <b>${value}</b></div>`;
  tooltip.hidden = false;
  const rect = $('#map-wrap').getBoundingClientRect();
  const x = ev.clientX - rect.left, y = ev.clientY - rect.top;
  tooltip.style.left = Math.max(6, x + tooltip.offsetWidth + 18 > rect.width ? x - tooltip.offsetWidth - 10 : x + 12) + 'px';
  tooltip.style.top = Math.min(rect.height - tooltip.offsetHeight - 8, Math.max(6, y - tooltip.offsetHeight - 8)) + 'px';
}

function renderLegend(stops: number[]) {
  const { metric } = state;
  const def = METRICS[metric];
  const focused = document.activeElement?.id === 'fit-year';
  const ticks = stops.map((v, i) => {
    const mark = canFit(metric) ? (i === 0 ? '≤' : i === stops.length - 1 ? '≥' : '') : '';
    return `<span>${mark}${escapeHtml(def.format(v))}</span>`;
  }).join('');
  const explanation = 'Fit colors to this year’s range across countries. Turn off to keep colors fixed across years.';
  const fit = canFit(metric) ? `<button id="fit-year" role="switch" aria-checked="${state.scale === 'year'}"
    aria-label="Fit year" title="${explanation}"><i></i>Fit year</button>` : '';
  $('#legend').innerHTML = `<div class="legend-title">${metric === 'return' ? `Country funds · net per $1 since ${state.schedule.buy}` : def.title}</div>
    <div class="ramp" style="background:linear-gradient(to right,${ramp(metric).join(',')})"></div>
    <div class="ticks">${ticks}</div>
    <div class="keys">${isUbi(metric) ? '<span><i class="hatch"></i>No UBI</span>' : ''}<span><i></i>Unmodeled</span>${fit}</div>`;
  if (focused && fit) $('#fit-year').focus({ preventScroll: true });
}

$('#legend').onclick = (event) => {
  if (!(event.target instanceof Element) || !event.target.closest('#fit-year')) return;
  state.scale = state.scale === 'fixed' ? 'year' : 'fixed';
  render();
};

let routes: { result: ProjectionView; t: number; flows: Flow[] } | undefined;
function tradeRoutes(result: ProjectionView, t: number) {
  const arcs: Arc[] = [];
  let flows: Flow[] = [];
  const iso = state.selected;
  if (iso && section(state.metric) === 'ppp') {
    if (routes?.result !== result || routes.t !== t) routes = { result, t, flows: bilateralFlows(result, t) };
    flows = routes.flows.filter((f) => (f.from === iso || f.to === iso) && f.good !== 'capital' && (state.trade === 'all' || f.good === state.trade));
    const max = Math.max(...partners(flows, iso, 'from').map(([, v]) => v), ...partners(flows, iso, 'to').map(([, v]) => v), 1e-12);
    const point = (code: string): [number, number] => {
      const c = result.inputs.find((x) => x.iso3 === code)!;
      return [c.lon, c.lat];
    };
    for (const [partner, value] of partners(flows, iso, 'from')) {
      arcs.push({ from: point(iso), to: point(partner), kind: 'export', weight: value / max });
    }
    for (const [partner, value] of partners(flows, iso, 'to')) {
      arcs.push({ from: point(partner), to: point(iso), kind: 'import', weight: value / max });
    }
  } else routes = undefined;
  map.setArcs(arcs);
  $('#trade-key').hidden = !arcs.length;
  return flows;
}

function renderDetails(result: ProjectionView, t: number, flows: Flow[], ticks: number[]) {
  const { scenario, selected, compare, metric, near, trade } = state;
  const pace = scenario.pace;
  const ordinary = standard(pace);
  const page = (selected ?? 'world') + '-' + (metric === 'warming' || metric === 'median' ? metric : section(metric));
  const same = panel.dataset.for === page;
  const scroll = same ? panel.scrollTop : 0;
  const sections = new Map(Array.from(panel.querySelectorAll('details'), (el) => [el.dataset.section, el.open]));
  const focus = document.activeElement;
  const focused = focus && panel.contains(focus) ? focus.id || focus.closest('details')?.dataset.section : '';
  const editor = same && focus instanceof HTMLInputElement ? focus.closest('#fund-editor, #spending-editor') : null;
  const rendered = renderPanel({
    trial: runner.trial, household: state.household, spending: state.spending, metal: state.metal, replay: state.replay, investment: state.investment, schedule: state.schedule, from: state.from, ticks,
    result, t, selected, compare, trade, metric, pace, near, flows, provenance: dataset.provenance, values: dataset.countries,
    summaries: Object.fromEntries(PACES.map((p) => [p, runner.summary({ ...scenario, pace: p })])),
    standard: scenarioKey(ordinary) === scenarioKey(scenario) ? undefined : runner.summary(ordinary),
    onYear: (year) => time({ type: 'seek', year }), comparisonsFailed: runner.failed.size > 0,
  });
  panel.innerHTML = rendered.html;
  panel.dataset.for = page;
  // A background comparison can finish while the user is typing.
  if (editor) panel.querySelector('#' + editor.id)?.replaceWith(editor);
  if (same) {
    for (const detail of panel.querySelectorAll('details')) detail.open = sections.get(detail.dataset.section) ?? detail.open;
    if (focused) panel.querySelector<HTMLElement>(`#${focused}, details[data-section="${focused}"] summary`)?.focus({ preventScroll: true });
  }
  panel.scrollTop = scroll;
  rendered.wire(panel);
  state.target = linkDetails(panel, state.target);
  if (panel.querySelector('[data-section="robots-2031"][open]')) runner.compareRobots(scenario, render);
  synchronizeAddress();
}

function synchronizeAddress() {
  const hash = locationFor(state);
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

function render() {
  const { year, metric, scenario, selected } = state;
  synchronizeAddress();
  const country = selected ? COUNTRY_BY_ISO3.get(selected)!.name : 'World';
  document.title = `${country} · ${METRICS[metric].label} · ${year} · UBI Map`;
  yearInput.valueAsNumber = year;
  sliderFill(yearInput);
  $<HTMLOutputElement>('#year-out').value = String(year);
  $<HTMLButtonElement>('#back').disabled = year === FIRST_YEAR;
  $<HTMLButtonElement>('#next').disabled = year === LAST_YEAR;
  for (const mark of document.querySelectorAll<HTMLButtonElement>('[data-year]')) {
    mark.setAttribute('aria-current', String(Number(mark.dataset.year) === year));
  }
  const action = playback.state === 'playing' ? 'Pause timeline' : 'Play timeline';
  $('#play').setAttribute('aria-label', action);
  $('#play').title = action;
  $('#play').dataset.state = playback.state;
  const n = TOGGLE_KEYS.filter((k) => scenario.toggles[k]).length +
    LEVER_KEYS.filter((k) => scenario.policy[k] !== LEVERS[k].initial).length + Number(scenario.rates.mode === 'historical') +
    Number(scenario.listingBasis !== 'investment');
  $('#option-count').textContent = String(n);
  $('#option-count').hidden = !n;
  metricSelect.value = metric;
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-view]')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === section(metric)));
  }
  $('#early').setAttribute('aria-checked', String(scenario.toggles.earlyRobots));
  $<HTMLInputElement>(`input[name="pace"][value="${scenario.pace}"]`).checked = true;
  tooltip.hidden = true;
  map.select(selected);
  runner.select(scenario, year, state.from, render);
  const run = runner.run;
  const result = visibleResult(run, state.year, state.from);
  const waiting = run.phase === 'running' || run.phase === 'paging';
  panel.setAttribute('aria-busy', String(waiting));
  $('#busy').hidden = !waiting;
  if (waiting) {
    const label = run.phase === 'paging' ? `Loading ${year}…` : !run.completed ? 'Loading the scenario…' :
      run.completed < LAST_YEAR ? `Calculated through ${run.completed} of ${LAST_YEAR}` : 'Checking annual accounts…';
    $('#busy-label').textContent = label;
  }
  $('#map-stage').classList.toggle('pending', !result);
  const preparing = exporting.phase === 'preparing';
  download.disabled = !result || preparing;
  download.setAttribute('aria-busy', String(preparing));
  $('#export-status').textContent = preparing ? 'Preparing CSV…' :
    exporting.phase === 'failed' ? 'Download failed. Reload and retry.' : '';
  download.title = preparing ? 'Preparing full 2026–2100 export…' : `Download ${country} scenario as CSV`;
  if (run.phase === 'failed') {
    panel.innerHTML = `<h2>Simulation unavailable</h2><p>${escapeHtml(run.message)}</p><button class="apply" id="retry">Try again</button>`;
    return;
  }
  if (!result) {
    if (!$('#legend').childElementCount) renderLegend(METRICS[metric].ticks);
    return;
  }
  const t = year - FIRST_YEAR;
  const summary = runner.summary(state.scenario);
  const values = new Map(result.inputs.map((c) => [c.iso3, metricValue(metric, result.countries[c.iso3]![t]!, c, state, result, summary)]));
  const ticks = scaleTicks(metric, state.scale, values.values());
  renderLegend(ticks);
  map.paint((iso) => {
    const v = values.get(iso)!;
    return !v && isUbi(metric) ? null : colorFor(metric, v, ticks);
  }, (iso) => `${COUNTRY_BY_ISO3.get(iso)!.name} · ${year} · ${METRICS[metric].label} ${METRICS[metric].format(values.get(iso)!)}`);
  renderDetails(result, t, tradeRoutes(result, t), ticks);
}

let timer: number | undefined;
function time(event: TimeAction) {
  playback = advanceTime(playback, event);
  state.year = playback.year;
  if (playback.year > 2050) state.near = false;
  window.clearTimeout(timer);
  if (playback.state === 'playing') timer = window.setTimeout(() => time({ type: 'tick' }), 500);
  render();
}

function selectCountry(iso: string | null, detail?: string) {
  state.target = navigateDetails(state.target, detail ? { type: 'request', key: detail } : { type: 'leave' });
  state.selected = iso;
  state.compare = null;
  state.trade = 'all';
  render();
  if (mobile.matches && !detail) {
    if (iso) panel.scrollIntoView({ block: 'start' });
    else window.scrollTo({ top: 0 });
  }
}

function loadScenario(scenario: Scenario) {
  exporting = { phase: 'idle' };
  state.scenario = scenario;
  playback = advanceTime(playback, { type: 'stop' });
  window.clearTimeout(timer);
  routes = undefined;
  runner.start(scenario, render, state.year, state.from, false, section(state.metric) === 'ppp' ? 'map' : 'finance');
}

metricSelect.innerHTML = Object.entries(METRICS).map(([m, def]) => `<option value="${m}">${def.label}</option>`).join('');
function setMetric(metric: Metric) {
  state.target = navigateDetails(state.target, { type: 'leave' });
  state.metric = metric;
  if (section(metric) !== 'ppp') runner.finance(state.scenario, render, state.year, state.from);
  render();
}
metricSelect.onchange = () => setMetric(metricSelect.value as Metric);
for (const tab of document.querySelectorAll<HTMLButtonElement>('[data-view]')) {
  tab.onclick = () => setMetric(tab.dataset.view as Metric);
}
$('#early').onclick = () => loadScenario(otherRobots(state.scenario));
for (const pace of PACES) {
  $<HTMLInputElement>(`input[name="pace"][value="${pace}"]`).onchange = () => loadScenario({ ...state.scenario, pace });
}
yearInput.min = String(FIRST_YEAR);
yearInput.max = String(LAST_YEAR);
yearInput.oninput = () => time({ type: 'seek', year: yearInput.valueAsNumber });
$('#play').onclick = () => time({ type: 'toggle' });
$('#back').onclick = () => time({ type: 'seek', year: state.year - 1 });
$('#next').onclick = () => time({ type: 'seek', year: state.year + 1 });
for (const year of [FIRST_YEAR, 2036, 2050, 2075, LAST_YEAR]) {
  const button = document.createElement('button');
  button.textContent = button.dataset.year = String(year);
  button.style.left = (year - FIRST_YEAR) / (LAST_YEAR - FIRST_YEAR) * 100 + '%';
  button.onclick = () => time({ type: 'seek', year });
  $('#milestones').append(button);
}
$('#home').onclick = () => { map.reset(); selectCountry(null); };
$('#zoom-in').onclick = () => map.zoomBy(1.6);
$('#zoom-out').onclick = () => map.zoomBy(1 / 1.6);
$('#reset-map').onclick = () => map.reset();
setupSearch(modeled, selectCountry);
setupSettings(() => state.scenario, loadScenario);
function saveCsv(csv: string, name: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
download.onclick = async () => {
  const { scenario, selected, investment, household, schedule } = state;
  const job = exporting = { phase: 'preparing' as const };
  render();
  try {
    const result = await runner.forDownload();
    if (exporting !== job || !result) return;
    const csv = scenarioCsv(result, scenario, selected, investment, household, schedule);
    saveCsv(csv, `ubi-${selected ?? 'world'}-${scenario.pace}-${FIRST_YEAR}-${LAST_YEAR}.csv`);
  } catch {
    if (exporting === job) exporting = { phase: 'failed' };
  } finally {
    if (exporting === job) exporting = { phase: 'idle' };
    render();
  }
};
panel.onclick = (event) => {
  const heading = (event.target as Element).closest('summary')?.closest('details');
  if (heading?.dataset.section) {
    if (!heading.open && heading.dataset.section === 'robots-2031') runner.compareRobots(state.scenario, render);
    state.target = navigateDetails(state.target, { type: 'toggle', key: heading.dataset.section, opening: !heading.open });
    synchronizeAddress();
  }
  const button = (event.target as Element).closest('button');
  if (!button) return;
  if (button.dataset.iso3) selectCountry(button.dataset.iso3, button.dataset.openSection);
  else if (button.dataset.orderYear) {
    time({ type: 'seek', year: Number(button.dataset.orderYear) });
  }
  else if (button.dataset.metric) {
    setMetric(button.dataset.metric as Metric);
    panel.querySelector<HTMLButtonElement>('[data-metric][aria-pressed="true"]')?.focus({ preventScroll: true });
  }
  else if (button.hasAttribute('data-close')) selectCountry(null);
  else if (button.id === 'clear-deposits') {
    state.schedule = { buy: FIRST_YEAR, annual: 0, feeBps: 0 };
    render();
  }
  else if (button.id === 'open-ownership') {
    state.target = navigateDetails(state.target, { type: 'request', key: 'ownership' });
    render();
  }
  else if (button.id === 'download-entry') {
    const { scenario, selected } = state;
    const book = runner.summary(scenario);
    if (!book || book.level === 'map') return;
    saveCsv(entryCsv(book, selected, state, scenarioKey(scenario)),
      `ownership-${selected ?? 'world'}-${scenario.pace}-${FIRST_YEAR}-${LAST_YEAR}.csv`);
  }
  else if (button.dataset.entryRule && isListingBasis(button.dataset.entryRule)) {
    const listingBasis = button.dataset.entryRule;
    state.target = navigateDetails(state.target, { type: 'request', key: 'ownership' });
    loadScenario({ ...state.scenario, listingBasis, policy: { ...state.scenario.policy, entrants: defaultShare(listingBasis) } });
  }
  else if (button.id === 'open-spending' || button.id === 'open-groceries') {
    state.target = navigateDetails(state.target, { type: 'request', key: button.id === 'open-spending' ? 'spending' : 'groceries' });
    render();
  }
  else if (button.id === 'download-spending') {
    const { scenario, selected, year, from } = state;
    const series = runner.summary(scenario);
    const c = visibleResult(runner.run, year, from)?.inputs.find(x => x.iso3 === selected);
    if (!series || !c) return;
    saveCsv(spendingCsv(c, series, year - FIRST_YEAR, state, scenarioKey(scenario)),
      `spending-${selected}-${state.schedule.buy + 1}-${year}.csv`);
  }
  else if (button.id === 'retry-robots') {
    runner.compareRobots(state.scenario, render, true);
    render();
  }
  else if (button.id === 'switch-robots') {
    state.target = navigateDetails(state.target, { type: 'request', key: 'robots-2031' });
    loadScenario(otherRobots(state.scenario));
  }
  else if (button.id === 'download-robots') {
    const { scenario, selected, year, from } = state;
    const trial = runner.trial, summary = runner.summary(scenario);
    const result = visibleResult(runner.run, year, from);
    if (trial.phase !== 'ready' || !result || summary?.level !== 'full') return;
    saveCsv(pairedCsv(scenario, summary, trial.summary, result.inputs, selected, state),
      `robots-${selected ?? 'world'}-${scenario.pace}-${FIRST_YEAR}-${LAST_YEAR}.csv`);
  }
  else if (button.id === 'retry') loadScenario(state.scenario);
  else if (button.dataset.horizon) {
    state.near = button.dataset.horizon === 'near';
    time({ type: 'seek', year: state.near ? Math.min(state.year, 2050) : state.year });
    panel.querySelector<HTMLButtonElement>('[data-horizon][aria-pressed="true"]')?.focus({ preventScroll: true });
  }
};
panel.onsubmit = (event) => {
  event.preventDefault();
  const form = event.target as HTMLFormElement;
  if (!form.reportValidity()) return;
  if (form.id === 'spending-editor') {
    state.spending = parseSpending(form.querySelector<HTMLInputElement>('#monthly-spend')!.value,
      form.querySelector<HTMLSelectElement>('#stop-pay')!.value);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    render();
    return;
  }
  if (form.id !== 'fund-editor') return;
  const input = (id: string) => form.querySelector<HTMLInputElement>('#' + id)!;
  state.investment = investmentFrom(input('investment').value);
  state.schedule = {
    buy: Number(input('buy-year').value),
    annual: Number(input('yearly-add').value.replace(/[$,\s]/g, '')),
    feeBps: Math.round(input('annual-fee').valueAsNumber * 100),
  };
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  render();
};
panel.oninput = (event) => {
  const field = event.target as HTMLInputElement;
  if (field.id === 'monthly-spend') {
    const n = field.value.replace(/[$,\s]/g, '');
    field.setCustomValidity(/^\d+$/.test(n) && Number(n) > 0 && Number(n) <= maxSpending ?
      '' : 'Enter a whole amount from $1 to $1,000,000,000.');
    return;
  }
  if (field.id !== 'investment' && field.id !== 'yearly-add') return;
  const amount = field.value.replace(/[$,\s]/g, '');
  const min = 0;
  field.setCustomValidity(/^\d+$/.test(amount) && Number(amount) >= min && Number(amount) <= MAX_INVESTMENT ?
    '' : 'Enter a whole amount from $0 to $1,000,000,000.');
};
panel.onchange = (event) => {
  const field = event.target as HTMLSelectElement;
  if (field.id === 'spending-country') {
    if (field.value) selectCountry(field.value, 'spending');
    return;
  }
  if (field.id === 'buy-year' || field.id === 'stop-pay') {
    field.form?.requestSubmit();
    return;
  }
  if (field.id === 'jump-to') {
    state.target = navigateDetails(state.target, { type: 'request', key: field.value });
  }
  else if (field.id === 'swing-span') state.replay = parseReplay(field.value, null, swings);
  else if (field.id === 'swing-episode') state.replay = parseReplay(String(state.replay.span), field.value, swings);
  else if (field.id === 'mine-metal') state.metal = metalFrom(field.value);
  else if (field.id === 'compare') state.compare = field.value || null;
  else if (field.id === 'from' || field.id === 'pay-from') state.from = Number(field.value);
  else if (field.id === 'household-level') {
    const level = payLevel(field.value);
    if (level === 'average') delete state.household.level;
    else state.household.level = level;
  }
  else if (field.id === 'dividends' && field instanceof HTMLInputElement) state.household.dividends = field.checked;
  else if (field.name === 'office' || field.name === 'physical' || field.name === 'others') {
    state.household[field.name] = Number(field.value);
  }
  else if (field.id === 'goods') state.trade = field.value as Good | 'all';
  else return;
  render();
};
document.addEventListener('keydown', (ev) => {
  if (document.querySelector('dialog[open]') || ev.altKey || ev.metaKey || ev.ctrlKey) return;
  if (ev.key === '/' && !(ev.target instanceof HTMLInputElement && ev.target.type !== 'range')) {
    ev.preventDefault();
    $('#search').focus();
  } else if (ev.key === 'Escape' && state.selected) selectCountry(null);
});
window.addEventListener('hashchange', () => {
  state = readLocation(location.hash, modeled);
  playback = { state: 'paused', year: state.year };
  loadScenario(state.scenario);
});
loadScenario(state.scenario);
