import { positions, incomeBasis } from './funds';
import type { Sample } from './scenario';
import { cashInOutput, householdPay, householdRates, monthlyIncome, type Plan } from '../model/household';
import type { CountryInput, CountryYear, ProjectionView } from '../model/types';
import { countryIndicators, type Indicator } from '../model/indicators';
import { degrees, money, pct, times } from './format';

export type Metric = 'ppp' | 'local' | 'share' | Indicator | 'pay' | 'median' | 'office' | 'physical' | 'household' | 'jobs' | 'etf' | 'return';
export const section = (m: Metric) => m === 'etf' || m === 'return' ? 'etf' :
  m === 'pay' || m === 'median' || m === 'office' || m === 'physical' || m === 'household' || m === 'jobs' ? 'pay' : 'ppp';
export const isIndicator = (m: Metric): m is Indicator =>
  m === 'automation' || m === 'clean' || m === 'utilization' || m === 'prices' || m === 'warming';
export const isUbi = (m: Metric) => m === 'ppp' || m === 'local' || m === 'share';

interface MetricDef {
  label: string;
  title: string;
  ticks: number[];
  format: (v: number) => string;
  kind: 'dollars' | 'income' | 'share' | 'prices' | 'degrees';
}

const dollars = [20, 60, 100, 300, 1500];
const salaries = [1_000, 10_000, 50_000, 250_000, 1_000_000];
const percent = [0, 0.25, 0.5, 0.75, 1];
export const METRICS: Record<Metric, MetricDef> = {
  ppp: { label: 'Monthly UBI', title: 'Monthly UBI · 2026 US purchasing power', ticks: dollars, format: money, kind: 'dollars' },
  local: { label: 'UBI at local prices', title: 'Monthly UBI · local 2026 prices in USD', ticks: dollars, format: money, kind: 'dollars' },
  share: { label: 'UBI vs. 2026 income', title: 'UBI · share of 2026 GDP per person', ticks: [0.01, 0.1, 0.5, 2, 10], format: pct, kind: 'income' },
  median: { label: 'Median salary', title: 'Median annual pay · 2026 US purchasing power', ticks: salaries, format: money, kind: 'dollars' },
  pay: { label: 'Average salary', title: 'Annual gross pay · 2026 US purchasing power', ticks: salaries, format: money, kind: 'dollars' },
  office: { label: 'Office salary', title: 'Office pay per year · 2026 US purchasing power', ticks: salaries, format: money, kind: 'dollars' },
  physical: { label: 'Hands-on salary', title: 'Hands-on pay per year · 2026 US purchasing power', ticks: salaries, format: money, kind: 'dollars' },
  jobs: { label: 'Unemployment', title: 'Looking for work · share of the labor force', ticks: [0, 0.05, 0.1, 0.2, 0.4], format: (v) => pct(v, 1), kind: 'share' },
  household: { label: 'Household income', title: 'Monthly household income · 2026 US purchasing power', ticks: [100, 500, 2_000, 8_000, 40_000], format: money, kind: 'dollars' },
  etf: { label: 'ETF share price', title: 'Country fund price · $100 in 2026', ticks: [20, 60, 100, 500, 5000], format: money, kind: 'dollars' },
  return: { label: 'ETF total return', title: 'Country fund · dividends reinvested since 2026', ticks: [0.2, 0.6, 1, 5, 50], format: times, kind: 'income' },
  automation: { label: 'Automated work', title: 'Share of tasks performed by machines', ticks: percent, format: pct, kind: 'share' },
  clean: { label: 'Clean energy', title: 'Low-carbon share of energy supplied', ticks: percent, format: pct, kind: 'share' },
  utilization: { label: 'Robot utilization', title: 'Robot hours served by the power grid', ticks: percent, format: pct, kind: 'share' },
  warming: { label: 'Temperature change', title: 'Added warming since 2026 · model estimate', ticks: [0, 0.5, 1, 2, 4], format: degrees, kind: 'degrees' },
  prices: { label: 'Cost of living', title: 'Cost of living relative to 2026', ticks: [0.65, 0.8, 1, 1.5, 2.5], format: times, kind: 'prices' },
};

export function ubiValue(metric: Metric, monthly: number, input: CountryInput) {
  if (metric === 'local') return monthly * input.priceLevel;
  if (metric === 'share') return monthly * 12 * input.pop / input.gdp;
  return monthly;
}

export function metricValue(metric: Metric, row: CountryYear, input: CountryInput, plan?: Plan, result?: ProjectionView, summary?: Sample) {
  switch (metric) {
    case 'household': {
      if (!plan || !result) throw new RangeError('Household income requires a plan and world fund');
      const t = row.year - result.years[0]!;
      return monthlyIncome(householdPay(input, row.salary, householdRates(input, row, cashInOutput(result, t)), plan.household.level), plan, incomeBasis(summary, t, plan)).total;
    }
    case 'jobs': return row.jobs.unemployment;
    case 'median': return row.payBands.all.median;
    case 'pay': return row.salary.mean;
    case 'office': return row.salary.office;
    case 'physical': return row.salary.physical;
    case 'etf': return row.stock.price;
    case 'return': return summary && result && plan?.schedule ?
      positions(summary, input.iso3, plan)[row.year - result.years[0]!]!.multiple : row.stock.totalReturn / 100;
    case 'automation': case 'clean': case 'utilization': case 'warming': case 'prices':
      return countryIndicators(row)[metric];
    default: return ubiValue(metric, row.ubiPerPerson / 12, input);
  }
}

export type ScaleMode = 'year' | 'fixed';
export const canFit = (metric: Metric) => METRICS[metric].kind !== 'share';

/** Give each economy one vote in the fitted range. Zeros have a separate
 * key on UBI layers. Trim the tails so one large exporter cannot flatten
 * the whole map, and keep the original price / return at neutral. */
export function scaleTicks(metric: Metric, mode: ScaleMode, values: Iterable<number>) {
  const fixed = METRICS[metric].ticks;
  if (mode === 'fixed' || !canFit(metric)) return fixed;
  const positive = Array.from(values).filter((x) => (metric === 'warming' || x > 0) && Number.isFinite(x)).sort((a, b) => a - b);
  if (positive.length < 5 || positive[0] === positive.at(-1)) return fixed;
  const round = (x: number) => Number(x.toPrecision(2));
  const at = (data: number[], fraction: number) => round(data[Math.round((data.length - 1) * fraction)]!);
  const anchor = metric === 'etf' ? 100 : metric === 'return' || metric === 'prices' ? 1 : undefined;
  let ticks: number[];
  if (anchor) {
    const below = positive.filter((v) => v < anchor), above = positive.filter((v) => v > anchor);
    const low = below.length >= 3 ? [at(below, 0.05), at(below, 0.5)] : fixed.slice(0, 2);
    const high = above.length >= 3 ? [at(above, 0.5), at(above, 0.95)] : fixed.slice(3);
    ticks = [
      ...(low[0]! < low[1]! && low[1]! < anchor ? low : fixed.slice(0, 2)),
      anchor,
      ...(anchor < high[0]! && high[0]! < high[1]! ? high : fixed.slice(3)),
    ];
  } else {
    ticks = [0.05, 0.25, 0.5, 0.75, 0.95].map((p) => at(positive, p));
    if (ticks.some((v, i) => i && v <= ticks[i - 1]!)) {
      const lo = positive[0]!, hi = positive.at(-1)!;
      ticks = fixed.map((_, i) => round(metric === 'warming' ? lo + (hi - lo) * i / 4 : lo * (hi / lo) ** (i / 4)));
    }
  }
  return new Set(ticks.map(METRICS[metric].format)).size === 5 ? ticks : fixed;
}

const UBI = ['#b8423c', '#d9634d', '#ed9374', '#f7c09d', '#f5e1b5', '#b9dbac', '#72c098', '#2c9c78', '#086550'];
const SINGLE = ['#e7f1ee', '#b9dfd9', '#77bfb8', '#368e94', '#124765'];
const HEAT = ['#41749a', '#8db7cf', '#e7e0c3', '#f7ad65', '#ce5540'];
export const ramp = (metric: Metric) => metric === 'warming' ? HEAT : metric === 'jobs' || metric === 'prices' ? [...UBI].reverse() :
  METRICS[metric].kind === 'share' ? SINGLE : UBI;

export function position(metric: Metric, v: number, ticks = METRICS[metric].ticks) {
  if (v <= ticks[0]!) return 0;
  if (v >= ticks.at(-1)!) return 1;
  const i = ticks.findIndex((x) => x >= v);
  const a = ticks[i - 1]!, b = ticks[i]!;
  const t = metric === 'warming' || METRICS[metric].kind === 'share' ? (v - a) / (b - a) : Math.log(v / a) / Math.log(b / a);
  return (i - 1 + t) / (ticks.length - 1);
}

const hex = (c: string, offset: number) => parseInt(c.slice(offset, offset + 2), 16);
export function colorFor(metric: Metric, v: number, ticks = METRICS[metric].ticks): string {
  const stops = ramp(metric);
  const x = position(metric, v, ticks) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const channels = [1, 3, 5].map((k) =>
    Math.round(hex(stops[i]!, k) * (1 - (x - i)) + hex(stops[i + 1]!, k) * (x - i)),
  );
  return `rgb(${channels.join(',')})`;
}
