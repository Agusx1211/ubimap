import { positions, incomeBasis } from './funds';
import { householdPay, monthlyIncome, type Plan } from '../model/household';
import type { CountryInput, ProjectionView } from '../model/types';
import type { Pace } from '../model/params';
import { FIRST_YEAR, LAST_YEAR } from '../model/horizon';
import { escapeHtml, money } from './format';
import { PACES, financialSeries, type Sample } from './scenario';
import { METRICS, isIndicator, section, ubiValue, type Metric } from './scale';
import type { Rendered } from './charts';

export interface TrendView extends Plan {
  result: ProjectionView;
  summaries: Partial<Record<Pace, Sample>>;
  standard: Sample | undefined;
  pace: Pace;
  selected: string | null;
  compare: string | null;
  metric: Metric;
  t: number;
  near: boolean;
  onYear: (year: number) => void;
  comparisonsFailed: boolean;
}

function weightedMedian(entries: { value: number; weight: number }[]) {
  const half = entries.reduce((s, entry) => s + entry.weight, 0) / 2;
  entries.sort((a, b) => a.value - b.value);
  let cumulative = 0;
  return entries.find((x) => (cumulative += x.weight) >= half)!.value;
}

const cache = new WeakMap<Sample, Map<string, number[]>>();
export function amounts(s: Sample, inputs: CountryInput[], iso: string | null, metric: Metric, plan?: Plan): number[] {
  if (isIndicator(metric)) return s.indicators[iso ?? 'world']![metric];
  if (metric === 'household') {
    if (!plan) throw new RangeError('Choose a household profile');
    const accounts = financialSeries(s);
    const ratesAt = (c: CountryInput, i: number) => {
      const rates = accounts.households[c.iso3]![i]!;
      if (!plan.household.level) return rates;
      const m = accounts.markets[c.iso3]!;
      return householdPay(c, { mean: m.pay[i]!, office: m.office[i]!, physical: m.physical[i]! }, rates, plan.household.level);
    };
    if (iso) {
      const c = inputs.find(x => x.iso3 === iso)!;
      return accounts.households[iso]!.map((_, i) => monthlyIncome(ratesAt(c, i), plan, incomeBasis(s, i, plan)).total);
    }
    // Profiles can change on each tap. Keep them out of the scenario cache.
    return accounts.households[inputs[0]!.iso3]!.map((_, i) => {
      const basis = incomeBasis(s, i, plan);
      let value = 0, people = 0;
      for (const c of inputs) {
        const n = s.pop[c.iso3]![i]!;
        value += n * monthlyIncome(ratesAt(c, i), plan, basis).total;
        people += n;
      }
      return value / people;
    });
  }
  if (plan && (metric === 'etf' || metric === 'return')) {
    return positions(s, iso, plan).map((x) => metric === 'etf' ? x.priceOnly : x.reinvested);
  }
  if (metric === 'jobs' || metric === 'median' || metric === 'pay' || metric === 'office' || metric === 'physical' || metric === 'etf' || metric === 'return') {
    return financialSeries(s).markets[iso ?? 'world']![metric];
  }
  const key = `${iso ?? 'world'}:${metric}`;
  let known = cache.get(s);
  if (!known) { known = new Map(); cache.set(s, known); }
  const cached = known.get(key);
  if (cached) return cached;
  const input = inputs.find((c) => c.iso3 === iso);
  const values = input
    ? s.ubi[input.iso3]!.map((x) => ubiValue(metric, x, input))
    : s.ubi[inputs[0]!.iso3]!.map((_, i) => weightedMedian(inputs.map((c) => ({
      value: ubiValue(metric, s.ubi[c.iso3]![i]!, c), weight: s.pop[c.iso3]![i]!,
    }))));
  known.set(key, values);
  return values;
}

export function trend(view: TrendView): Rendered {
  const { result, summaries, pace, selected, compare, t, standard } = view;
  const family = section(view.metric);
  const metric = view.metric;
  const fund = family === 'etf';
  const format = fund ? money : METRICS[metric].format;
  const year = result.years[t]!;
  const end = view.near && year <= 2050 ? 2050 : LAST_YEAR;
  const xs = result.years.filter((x) => x <= end);
  const title = isIndicator(metric) ? METRICS[metric].label : metric === 'jobs' ? 'Unemployment' : fund ? 'Investment value' : metric === 'household' ? 'Household per month' : family === 'pay' ? 'Annual earnings' :
    metric === 'share' ? 'UBI vs. 2026 income' : 'Monthly UBI';
  const W = 364, H = 179, L = metric === 'warming' ? 58 : fund || family === 'pay' ? 53 : 44, T = 12, R = 17, B = 27;
  const sx = (x: number) => L + (x - FIRST_YEAR) * (W - L - R) / (end - FIRST_YEAR);
  const series = (s: Sample, iso = selected, layer = metric) => {
    return amounts(s, result.inputs, iso, layer, view).slice(0, xs.length);
  };
  const active = series(summaries[pace]!);
  const bands = PACES.flatMap((p) => summaries[p] ? [series(summaries[p]!)] : []);
  const ready = bands.length === PACES.length;
  const low = xs.map((_, i) => Math.min(...bands.map((b) => b[i]!)));
  const high = xs.map((_, i) => Math.max(...bands.map((b) => b[i]!)));
  const reference = compare ? series(summaries[pace]!, compare) : standard ? series(standard) : undefined;
  const otherName = compare ? result.inputs.find((c) => c.iso3 === compare)!.name : 'Default policy & technology';
  const name = (m: Metric) => m === 'jobs' ? 'Unemployment' : m === 'household' ? 'Income' : m === 'return' ? 'Reinvested' : m === 'etf' ? 'Price only' :
    m === 'median' ? 'Median' : m === 'office' ? 'Office' : m === 'physical' ? 'Hands-on' : 'Mean';
  const extra: Metric[] = fund ? ['etf', 'return'] : family === 'pay' && metric !== 'household' && metric !== 'jobs' ? ['office', 'physical'] : [];
  const wages = () => financialSeries(summaries[pace]!).markets[selected ?? 'world']!;
  const companions = metric === 'median' ? [
    { name: '10th', series: wages().p10.slice(0, xs.length), key: 'second' },
    { name: '90th', series: wages().p90.slice(0, xs.length), key: 'alt' },
  ] : extra.filter((m) => m !== metric).map((m) => ({
    name: name(m), series: series(summaries[pace]!, selected, m), key: m === 'physical' || m === 'return' ? 'alt' : 'second',
  }));
  const shown = [...high, ...low, ...(reference ?? []), ...companions.flatMap((x) => x.series)];
  const max = Math.max(...shown, METRICS[metric].kind === 'share' || metric === 'warming' ? 0.01 : 1);
  const firstPoint = fund ? active.findIndex((v) => v > 0) : 0;
  const minimum = Math.min(...(fund ? shown.filter((x) => x > 0) : shown));
  // A log axis keeps the first decades inspectable in high-growth cases.
  const log = metric !== 'jobs' && family !== 'ppp' && minimum > 0 && max / minimum > 50;
  const start = log ? Math.floor(Math.log10(minimum)) : 0;
  const span = log ? Math.ceil(Math.log10(max)) - start : 1;
  const min = metric === 'warming' && minimum < -0.0005 ? minimum : 0;
  const unit = Math.pow(10, Math.floor(Math.log10((max - min) / 4)));
  const bottom = Math.floor(min / unit) * unit;
  const step = Math.ceil((max - bottom) / (unit * 4)) * unit;
  const sy = (v: number) => H - B - (H - B - T) * (log ? (v === 0 ? 0 : (Math.log10(v) - start) / span) : (v - bottom) / (4 * step));
  // A date before any deposit has no position. A point at the bottom
  // of a logarithmic chart would give it a fictitious positive value.
  const points = (values: number[]) => values.slice(firstPoint).map((v, i) =>
    `${sx(xs[i + firstPoint]!).toFixed(2)},${sy(v).toFixed(2)}`);
  const line = (values: number[]) => firstPoint < 0 ? '' : 'M' + points(values).join('L');
  const band = firstPoint < 0 ? '' : line(high) + 'L' + points(low).reverse().join('L') + 'Z';
  const beginning = firstPoint > 0 ? `<circle class="now" cx="${sx(xs[firstPoint]!)}" cy="${sy(active[firstPoint]!)}" r="3">
    <title>First deposit · ${xs[firstPoint]}</title></circle>` : '';
  const years = end === 2050 ? [2026, 2032, 2038, 2044, 2050] : [2026, 2040, 2060, 2080, 2100];
  const marks = log ? Array.from({ length: span + 1 }, (_, i) => 10 ** (start + i))
    .filter((_, i) => i % Math.ceil(span / 5) === 0 || i === span) : [0, 1, 2, 3, 4].map((n) => bottom + n * step);
  const grid = marks.map((n) => {
    const y = sy(n);
    return `<line class="grid" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text x="${L - 8}" y="${y + 3.5}" text-anchor="end">${format(n)}</text>`;
  }).join('');
  const x = sx(year), y = sy(active[t]!);
  const axes = years.map((yr) => `<text x="${sx(yr)}" y="${H - 6}" text-anchor="middle">${yr}</text>`).join('');
  const resultValue = format(active[t]!);
  const comparison = reference ? `<span><i class="ref-key"></i>${escapeHtml(otherName)} · ${format(reference[t]!)}</span>` : '';
  const html = `
    <div class="trend-head"><h3>${title}</h3>
      <div class="horizon" aria-label="Chart end year">
        <button data-horizon="near" aria-pressed="${end === 2050}">2050</button>
        <button data-horizon="full" aria-pressed="${end === LAST_YEAR}">2100</button>
      </div>
    </div>
    <div class="chart" id="trend">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${title} from 2026 through ${end}, ${resultValue} in ${year}">
        ${grid}${axes}
        <path class="range-band" d="${band}" opacity="${ready ? '1' : '0'}" />
        ${reference ? `<path class="reference line" d="${line(reference)}"/>` : ''}
        ${companions.map((c) => `<path class="line ${c.key}" d="${line(c.series)}"/>`).join('')}
        <path class="line central" d="${line(active)}"/>
        <line class="mark" x1="${x}" x2="${x}" y1="${T}" y2="${H - B}"/>
        ${beginning}${firstPoint >= 0 && t >= firstPoint ? `<circle class="now" cx="${x}" cy="${y}" r="5"/>` : ''}
        <line class="cross" y1="${T}" y2="${H - B}"/>
      </svg>
      <div class="chart-tip"></div>
      <div class="series-key"><span><i class="line-key"></i>${family === 'ppp' ? (pace === 'base' ? 'Base' : pace === 'slow' ? 'Slow' : 'Fast') + ' pace' : name(metric) + ' · ' + resultValue}</span>
      ${companions.map((c) => `<span><i class="${c.key}-key"></i>${c.name} · ${format(c.series[t]!)}</span>`).join('')}
      <span><i class="band-key"></i>${ready ? `Pace range · ${format(low[t]!)}–${format(high[t]!)}` : view.comparisonsFailed ? 'Comparison unavailable' : 'Comparing paces…'}</span>${comparison}${log ? '<span>Log scale</span>' : ''}</div>
    </div>`;
  return { html, wire: (root) => {
    const svg = root.querySelector<SVGSVGElement>('#trend svg')!;
    const cross = svg.querySelector<SVGLineElement>('.cross')!;
    const tip = root.querySelector<HTMLElement>('#trend .chart-tip')!;
    const eventYear = (ev: MouseEvent) => {
      const box = svg.getBoundingClientRect();
      const f = ((ev.clientX - box.left) * W / box.width - L) / (W - R - L);
      return Math.round(FIRST_YEAR + Math.min(1, Math.max(0, f)) * (end - FIRST_YEAR));
    };
    svg.addEventListener('click', (ev) => view.onYear(eventYear(ev)));
    svg.addEventListener('pointermove', (ev) => {
      const year = eventYear(ev), i = year - FIRST_YEAR;
      const style = sx(year).toFixed(2);
      cross.setAttribute('x1', style);
      cross.setAttribute('x2', style);
      cross.style.opacity = '1';
      const range = ready ? `<br>Range · ${format(low[i]!)}–${format(high[i]!)}` : '';
      const ref = reference ? `<br>${escapeHtml(otherName)} · ${format(reference[i]!)}` : '';
      const other = companions.map((c) => `<br>${c.name} · ${format(c.series[i]!)}`).join('');
      tip.innerHTML = `<b>${year} · ${family === 'ppp' ? '' : name(metric) + ' '}${format(active[i]!)}</b>${other}${range}${ref}`;
      tip.style.opacity = '1';
      const width = svg.getBoundingClientRect().width;
      const x = sx(year) / W * width;
      tip.style.left = `${Math.max(0, x < width / 2 ? Math.min(x + 8, width - tip.offsetWidth) : x - tip.offsetWidth - 8)}px`;
    });
    svg.addEventListener('pointerleave', () => { tip.style.opacity = cross.style.opacity = '0'; });
  } };
}

export function whatIf(view: TrendView): string {
  if (!view.standard) return '';
  const family = section(view.metric);
  const metric = view.metric;
  const read = (s: Sample) => amounts(s, view.result.inputs, view.selected, metric, view)[view.t]!;
  const delta = read(view.summaries[view.pace]!) - read(view.standard);
  if (metric === 'warming' || metric === 'prices') {
    const change = Math.abs(delta) < 0.001 ? 'Under 0.001' : (delta > 0 ? '+' : '') + delta.toFixed(3);
    return `<p class="whatif">${change}${metric === 'warming' ? '°C' : ' in the cost index'} from the same pace with default settings.</p>`;
  }
  if (METRICS[metric].kind === 'share') {
    const change = Math.abs(delta) < 0.0005 ? 'Under 0.1' : (delta > 0 ? '+' : '') + (delta * 100).toFixed(1);
    return `<p class="whatif">${change} percentage points from the same pace with default settings.</p>`;
  }
  const basis = family === 'ppp' || metric === 'household' ? ' per month' : family === 'pay' ? ' per year' : ' in portfolio value';
  const change = Math.abs(delta) < 0.5 ? 'Under $1 change' : `${delta > 0 ? '+' : ''}${money(delta)}${basis}`;
  return `<p class="whatif">${change} from the same pace with default settings, in 2026 purchasing power.</p>`;
}
