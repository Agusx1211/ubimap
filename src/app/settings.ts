import { defaultShare, isListingBasis } from '../model/listings';
import { STEADY_ENTRY, ENTRY_PERCENT } from '../data/listings';
import { episodes, ratePlan } from '../model/borrowing';
import { FIRST_YEAR, LAST_YEAR } from '../model/horizon';
import { $, sliderFill } from './controls';
import { LEVERS, LEVER_KEYS, standard, TOGGLE_KEYS, type Lever, type Scenario } from './scenario';

const sections = {
  events: { name: 'What if…', sliders: ['diet'] },
  public: { name: 'UBI & tax', sliders: ['payout', 'tax', 'trigger', 'services'] },
  work: { name: 'Jobs & pay', sliders: ['ceiling', 'complement', 'offers', 'choice', 'mobility', 'training', 'hours', 'participation'] },
  energy: { name: 'Electricity', sliders: ['solar', 'wind', 'leases', 'terminals', 'plantLand', 'localHeat', 'reflection', 'geothermal', 'upgrade', 'otherLi', 'cellCost'] },
  build: { name: 'Construction', sliders: ['labor', 'build', 'ore', 'restart', 'outlook'] },
  finance: { name: 'Markets', sliders: ['flows', 'entrants', 'discount'] },
} as const satisfies Record<string, { name: string; sliders: readonly Lever[] }>;

export type Topic = keyof typeof sections;
export const topics = Object.keys(sections) as Topic[];

export function settingsTarget(current: Topic, key: string): Topic {
  const offset: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: -3, ArrowDown: 3 };
  if (key === 'Home') return topics[0]!;
  if (key === 'End') return topics.at(-1)!;
  return topics[(topics.indexOf(current) + (offset[key] ?? 0) + topics.length) % topics.length]!;
}

export function changedSettings(s: Scenario, group: Topic) {
  const switches = group === 'events' ? TOGGLE_KEYS.filter((k) => s.toggles[k]).length : 0;
  return switches + sections[group].sliders.filter((k) => s.policy[k] !== LEVERS[k].initial).length +
    Number(group === 'finance' && s.rates.mode === 'historical') + Number(group === 'finance' && s.listingBasis !== 'investment');
}

const hints: Record<Lever, string> = {
  payout: 'The available surplus excludes public services and interest. UBI rises only after rollout begins.',
  tax: 'Applies to machine income after replacement costs. Collection varies by country.',
  trigger: 'The share of work displaced before the first payment can begin.',
  services: 'At 0%, services keep their initial purchasing power per person. Higher settings dedicate more income to public services.',
  ceiling: 'The long-run limit for AI and robots. The 2031 override changes physical tasks only.',
  complement: 'Below 1, workers doing the scarcer tasks can capture more pay. Above 1, the easier tasks can replace more of the scarce ones.',
  offers: 'A longer memory makes career decisions less sensitive to one exceptional year.',
  choice: 'How strongly workers respond to pay differences after accounting for skills and typical hours.',
  training: 'At 100%, workers catch up over two years, using gaps from a US employer survey. Set 0% for immediate proficiency or 200% to double the initial disadvantage.',
  mobility: 'Workers who reconsider their occupation must still look for a job.',
  hours: 'How paid hours respond to more UBI, among people who keep working.',
  participation: 'How many people step out of the workforce as UBI grows. They can come back as conditions change.',
  solar: 'Share of screened land where solar farms are permitted. Leases still have to pay for themselves. Roofs are separate.',
  plantLand: 'At 100%, a 1 GW fusion plant uses 3.37 km², based on a conventional nuclear station. This matters when commercial fusion is enabled.',
  localHeat: 'This controls local heating from energy use and changes in sunlight absorption. Zero keeps the global response only.',
  reflection: 'At 100%, ground panels lower the fraction of light reflected by 1.28 percentage points. Zero holds reflectivity constant.',
  terminals: 'At 100%, receiving a 2 GW power line takes six hectares. Smaller stations leave more space for buildings and local panels. Zero removes their land requirement.',
  leases: 'At 100%, annual rents start from a US benchmark adjusted for local output per km². The best sites go first. At 0%, landlords offer their land for free.',
  wind: 'Share of onshore and offshore sites that can be used, after accounting for terrain and wind conditions.',
  geothermal: 'Share of identified deep geothermal resources that can be developed. More expensive sites still have to pay for themselves.',
  upgrade: 'When power gets expensive, firms can buy more efficient equipment. Gains begin after delivery.',
  diet: 'The 10% reference approximates a proposed plant. Higher efficiency assumes more output from the same equipment. 100% is an ideal limit.',
  otherLi: 'Vehicles, electronics and other buyers compete with grid storage at the same price. At 100%, their starting demand reflects estimated 2025 use.',
  cellCost: 'Extra cost of sodium cells at reference metal prices. Copper, aluminium and lithium prices change which design costs less.',
  labor: 'Powered robots help build machines, power plants and mines. Time that depends on physical processes stays fixed.',
  build: 'All project lead times before allowing for additional labor. 100% uses the reference engineering durations.',
  restart: '100% uses the historical price response. A 10% price rise raises planned output by roughly 0.47% if existing equipment has room.',
  outlook: 'Share of the expected copper and lithium capacity pipeline treated as already funded at the start. New investments remain available.',
  ore: 'How quickly extra mining becomes expensive as easier deposits run out.',
  flows: 'How strongly new funding moves toward higher returns. At zero, countries invest only domestic savings. Existing foreign owners still receive income.',
  entrants: `For each 1% expansion after wear last year, the US estimate is ${(ENTRY_PERCENT / 100).toFixed(2)}% of new value. The fund has to buy those shares.`,
  discount: 'The return investors require to hold shares. A larger rate lowers what they will pay for the same future earnings.',
};

function slider(key: Lever) {
  const { title, min, max, step } = LEVERS[key];
  return `<div class="lever"><label for="s-${key}">${title}</label><output for="s-${key}"></output>
    <input id="s-${key}" name="${key}" min="${min}" max="${max}" step="${step}" type="range" aria-describedby="hint-${key}"/>
    <small id="hint-${key}">${hints[key]}</small></div>`;
}

function entryControls() {
  return `<div class="credit-control">
    <label for="s-entry">When do private firms go public?</label>
    <select id="s-entry" name="entry"><option value="investment">After investment in new assets</option>
    <option value="profits">When profits set a record</option><option value="steady">At the historical US pace</option></select>
    <small id="steady-help">Add ${(Math.expm1(STEADY_ENTRY) * 100).toFixed(2)}% in new listings every year, using the US average for 1980–2025.</small></div>`;
}

function rateControls() {
  const years = Array.from({ length: LAST_YEAR - FIRST_YEAR }, (_, i) => FIRST_YEAR + 1 + i);
  return `<div class="credit-control">
    <label for="s-rates">Replay borrowing conditions</label>
    <select id="s-rates" name="rates"><option value="">No shock</option>${Object.entries(episodes).map(([v, name]) =>
      `<option value="${v}">${name}</option>`).join('')}</select>
    <div id="start-replay"><label for="s-shock">First year</label>
    <select name="shock" id="s-shock">${years.map((y) => `<option>${y}</option>`).join('')}</select></div>
    <small>Four years of US bond yield changes affect project costs worldwide, stock prices and the interest on refinanced public debt. The two rates then move back toward normal.</small></div>`;
}

export function setupSettings(getScenario: () => Scenario, onApply: (s: Scenario) => void) {
  const form = $<HTMLFormElement>('#scenario-form');
  const dialog = $<HTMLDialogElement>('#settings');
  const pages = $('#setting-pages');
  $('#food-technology').innerHTML = slider('diet');
  const field = (k: string) => form.elements.namedItem(k) as HTMLInputElement;
  $('#setting-tabs').innerHTML = topics.map((k) =>
    `<button id="tab-${k}" type="button" role="tab" aria-controls="set-${k}">${sections[k].name}<span hidden></span></button>`).join('');
  for (const k of topics) {
    if (k === 'events') continue;
    pages.insertAdjacentHTML('beforeend', `<div id="set-${k}" role="tabpanel" aria-labelledby="tab-${k}">
      ${k === 'finance' ? rateControls() : ''}${sections[k].sliders.map((key) => (key === 'entrants' ? entryControls() : '') + slider(key)).join('')}</div>`);
  }

  function display(group: Topic) {
    for (const k of topics) {
      const tab = $('#tab-' + k);
      tab.setAttribute('aria-selected', String(group === k));
      tab.tabIndex = group === k ? 0 : -1;
      $('#set-' + k).hidden = group !== k;
    }
    pages.scrollTop = 0;
  }
  for (const k of topics) {
    const button = $('#tab-' + k);
    button.onclick = () => display(k);
    button.onkeydown = (event) => {
      const target = settingsTarget(k, event.key);
      if (target === k) return;
      event.preventDefault();
      display(target);
      $('#tab-' + target).focus();
    };
  }
  const episode = $<HTMLSelectElement>('#s-rates'), start = $<HTMLSelectElement>('#s-shock');
  const entry = $<HTMLSelectElement>('#s-entry');
  entry.addEventListener('input', () => {
    if (isListingBasis(entry.value)) field('entrants').valueAsNumber = defaultShare(entry.value);
  });
  function read() {
    const changed = standard(getScenario().pace);
    for (const key of TOGGLE_KEYS) changed.toggles[key] = field(key).checked;
    for (const key of LEVER_KEYS) changed.policy[key] = field(key).valueAsNumber;
    if (!changed.toggles.energyToCalories) changed.policy.diet = LEVERS.diet.initial;
    if (isListingBasis(entry.value)) changed.listingBasis = entry.value;
    changed.rates = ratePlan(Number(episode.value), Number(start.value));
    return changed;
  }
  function refresh() {
    const s = read();
    const records = s.listingBasis === 'profits';
    field('entrants').parentElement!.hidden = s.listingBasis === 'steady';
    $('#steady-help').hidden = s.listingBasis !== 'steady';
    $('label[for="s-entrants"]').textContent = records ? 'New record profit earned by private firms' : LEVERS.entrants.title;
    $('#hint-entrants').textContent = records ? 'Only profits above the previous record count. New firms own this share of the increase before they join the fund.' : hints.entrants;
    $('#food-technology').hidden = !s.toggles.energyToCalories;
    $('#start-replay').hidden = s.rates.mode === 'neutral';
    for (const k of topics) {
      const n = changedSettings(s, k);
      const badge = $('#tab-' + k + ' span');
      badge.hidden = !n;
      badge.textContent = String(n);
      $('#tab-' + k).setAttribute('aria-label', sections[k].name + (n ? `, ${n} changed` : ''));
    }
    for (const key of LEVER_KEYS) {
      const input = field(key);
      sliderFill(input);
      const value = input.valueAsNumber;
      const label = key === 'discount' ? (value > 0 ? '+' : '') + input.value + ' pp'
        : key === 'offers' ? input.value + (value === 1 ? ' year' : ' years')
        : key === 'entrants' && !records ? (value / 100).toFixed(2) + '%'
        : key === 'complement' ? (value / 100).toFixed(2)
        : ['hours', 'participation', 'ore', 'upgrade'].includes(key) ? (value / 100).toFixed(2) + '%' : input.value + '%';
      $<HTMLOutputElement>(`output[for="s-${key}"]`).value = label;
      input.setAttribute('aria-valuetext', label);
    }
  }
  form.oninput = refresh;
  function populate(s: Scenario) {
    for (const key of TOGGLE_KEYS) field(key).checked = s.toggles[key];
    for (const key of LEVER_KEYS) field(key).valueAsNumber = s.policy[key];
    entry.value = s.listingBasis;
    episode.value = s.rates.mode === 'historical' ? String(s.rates.episode) : '';
    start.value = s.rates.mode === 'historical' ? String(s.rates.start) : '2031';
    refresh();
  }
  $('#method').onclick = () => $<HTMLDialogElement>('#about').showModal();
  function open(topic: Topic) {
    populate(getScenario());
    display(topic);
    dialog.returnValue = 'cancel';
    dialog.showModal();
  }
  $('#options').onclick = () => open('events');
  $('#panel').addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    if (e.target.closest('[data-food-settings]')) {
      open('events');
      field('energyToCalories').focus();
    }
    if (e.target.closest('[data-market-settings]')) open('finance');
    if (e.target.closest('[data-build-settings]')) open('build');
    if (e.target.closest('[data-energy-settings]')) open('energy');
  });
  $('#reset-settings').onclick = () => populate(standard(getScenario().pace));
  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'apply') onApply(read());
  });
}
