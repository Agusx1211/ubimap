import type { Position } from './investment';

/** A parallel price stress. It never changes world output or the fund's
 * actual quotes. Each observation is a monthly log return relative to
 * that sample's geometric mean, in constant consumer dollars. */
export interface Swings {
  from: number; // starting close, YYYYMM
  deviations: number[];
}
export const spans = [1, 5, 10] as const;
export type Span = typeof spans[number];
export const choices = ['drawdown', 'low', 'middle', 'high'] as const;
export type Episode = typeof choices[number] | number;
export interface Replay { span: Span; episode: Episode }
export const defaultReplay: Replay = { span: 5, episode: 'drawdown' };
export interface StressPoint {
  month: number; history: number;
  deposit: number; reference: number; balance: number; drawdown: number;
}
interface Outcome {
  from: number; to: number; offset: number;
  balance: number; loss: number; peak: number; trough: number;
}

export function monthAt(date: number, months: number) {
  const x = Math.floor(date / 100) * 12 + date % 100 - 1 + months;
  return Math.floor(x / 12) * 100 + x % 12 + 1;
}

export function parseReplay(span: string | null, episode: string | null, sample: Swings): Replay {
  const n = spans.find((s) => String(s) === span) ?? defaultReplay.span;
  const named = choices.find((s) => s === episode);
  if (named) return { span: n, episode: named };
  const date = Number(episode);
  const valid = Number.isInteger(date) && date >= sample.from && date <= monthAt(sample.from, sample.deviations.length - 12) &&
    date % 100 >= 1 && date % 100 <= 12;
  return { span: n, episode: valid ? date : defaultReplay.episode };
}

function monthsOfPlan(plan: Position[], start: number, end: number) {
  const months = [];
  for (let t = start; t < end; t++) {
    const opening = plan[t]!, close = plan[t + 1]!;
    if (opening.year + 1 !== close.year || !(opening.multiple > 0) || !(close.multiple > 0)) {
      throw new RangeError('Missing year or return in the investment plan');
    }
    const factor = (close.multiple / opening.multiple) ** (1 / 12);
    // Keep the investor's fee inside that year's net return. Spread that
    // return smoothly between annual closes, then add any new money.
    for (let k = 1; k <= 12; k++) months.push({
      factor, deposit: k === 12 ? close.deposit : 0,
      reference: k === 12 ? close.reinvested : opening.reinvested * factor ** k,
    });
  }
  return months;
}

function applyEpisode(
  initial: Position, months: ReturnType<typeof monthsOfPlan>, sample: Swings, offset: number,
  trace?: StressPoint[],
): Outcome {
  const from = monthAt(sample.from, offset);
  const first = initial.year * 100 + 12;
  let unit = 1, high = 1, since = 0, peak = 0, trough = 0, loss = 0;
  let balance = initial.reinvested;
  trace?.push({ month: first, history: from, deposit: initial.deposit, reference: balance, balance, drawdown: 0 });
  for (let j = 0; j < months.length; j++) {
    const m = months[j]!;
    const growth = m.factor * Math.exp(sample.deviations[offset + j]!);
    balance = balance * growth + m.deposit;
    // Deposits cannot conceal a drawdown. Measure it on one continuing
    // unit, separately from the account balance shown in the chart.
    unit *= growth;
    if (unit > high) { high = unit; since = j + 1; }
    const drawdown = 1 - unit / high;
    if (drawdown > loss) { loss = drawdown; peak = since; trough = j + 1; }
    trace?.push({ month: monthAt(first, j + 1), history: monthAt(from, j + 1),
      deposit: m.deposit, reference: m.reference, balance, drawdown });
  }
  return { from, to: monthAt(from, months.length), offset, balance, loss, peak, trough };
}

/** Slide one contiguous historical episode at a time over the last
 * funded years. The windows overlap. These are historical examples,
 * never draws from a forecast distribution. */
export function stressPlan(positions: Position[], t: number, sample: Swings, replay = defaultReplay) {
  const close = positions[t];
  if (!close) throw new RangeError('Missing closing balance');
  const first = positions.findIndex((point) => point.principal > 0);
  if (first < 0 || first >= t) return { phase: 'unfunded' } as const;
  const start = Math.max(first, t - replay.span);
  const opening = positions[start]!;
  const months = monthsOfPlan(positions, start, t);
  const count = sample.deviations.length - months.length + 1;
  if (count < 1 || !sample.deviations.every(Number.isFinite)) throw new RangeError('Check historical monthly returns');
  const windows = Array.from({ length: count }, (_, i) => applyEpisode(opening, months, sample, i));
  const order = windows.slice().sort((a, b) => a.balance - b.balance);
  const low = order[0]!, middle = order[Math.floor((count - 1) / 2)]!, high = order[count - 1]!;
  const drawdown = windows.reduce((a, b) => b.loss > a.loss ? b : a);
  const selected = typeof replay.episode === 'number' ? windows.find((w) => w.from === replay.episode)
    : { drawdown, low, middle, high }[replay.episode];
  const points: StressPoint[] = [];
  const result = applyEpisode(opening, months, sample, (selected ?? drawdown).offset, points);
  return {
    phase: 'ready' as const, opening, close, result, points, count, windows, low, middle, high, drawdown,
    episode: selected ? replay.episode : 'drawdown' as const,
    belowDeposits: windows.filter((x) => x.balance < close.principal).length,
  };
}

