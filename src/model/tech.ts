/**
 * The production side as pure functions: how machines and people share
 * tasks, how thinking and physical work combine, and what firm clean energy
 * costs and how much land it takes.
 */

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * clamp01(t);
export const logistic = (x: number) => 1 / (1 + Math.exp(-x));

/**
 * Who does the work in one family of tasks. A share `automatable` of the
 * tasks can be done by machines; people can do all of them.
 *
 *  - humans_only:       no machines (or nothing is automatable yet).
 *  - machines_scarce:   too few machines to fill the tasks they could do, so
 *                       people still work alongside them and a machine is
 *                       worth exactly one worker.
 *  - machines_abundant: machines fill everything they can do; people crowd
 *                       into the remaining tasks, which become the bottleneck.
 */
export type TaskRegime = 'humans_only' | 'machines_scarce' | 'machines_abundant';

export interface TaskMix {
  regime: TaskRegime;
  /** Work done, in human-worker equivalents. */
  effective: number;
  /** Share of the family's pay (and of its tasks) that goes to machines. */
  machineShare: number;
  /** Extra effective work from one more machine unit. */
  marginal: number;
}

export function combineTasks(machine: number, human: number, automatable: number): TaskMix {
  if (!(human > 0)) throw new Error('combineTasks: human work must be positive');
  if (!(automatable >= 0 && automatable < 1)) throw new Error(`combineTasks: automatable share ${automatable} must be in [0, 1)`);
  if (automatable === 0) return { regime: 'humans_only', effective: human, machineShare: 0, marginal: 0 };
  if (!(machine > 0)) return { regime: 'humans_only', effective: human, machineShare: 0, marginal: 1 };
  const threshold = (automatable * human) / (1 - automatable);
  if (machine <= threshold) {
    return { regime: 'machines_scarce', effective: machine + human, machineShare: machine / (machine + human), marginal: 1 };
  }
  // Even when the task share is tiny the log ratio remains finite.
  const effective = Math.exp(automatable * (Math.log(machine) - Math.log(automatable)) +
    (1 - automatable) * (Math.log(human) - Math.log1p(-automatable)));
  return { regime: 'machines_abundant', effective, machineShare: automatable, marginal: (automatable * effective) / machine };
}

/** Machine units at which the scarce regime ends. */
export const taskThreshold = (human: number, automatable: number) => (automatable * human) / (1 - automatable);

export interface WorkMix {
  /** Combined work relative to 2026 (1 when both inputs are 1). */
  total: number;
  /** Share of work's pay that goes to thinking work. */
  thinkingShare: number;
}

/**
 * Thinking and physical work combine with a constant elasticity of
 * substitution. Inputs are relative to 2026, so the result is too.
 */
export function combineWork(thinking: number, physical: number, thinkingWeight: number, substitution: number): WorkMix {
  if (!(thinking > 0) || !(physical > 0)) throw new Error('combineWork: inputs must be positive');
  if (Math.abs(substitution - 1) < 1e-9) {
    return { total: Math.pow(thinking, thinkingWeight) * Math.pow(physical, 1 - thinkingWeight), thinkingShare: thinkingWeight };
  }
  const rho = (substitution - 1) / substitution;
  const a = thinkingWeight * Math.pow(thinking, rho);
  const b = (1 - thinkingWeight) * Math.pow(physical, rho);
  return { total: Math.pow(a + b, 1 / rho), thinkingShare: a / (a + b) };
}

/** Wright's law: cost falls by a fixed share with every doubling of cumulative output. */
export function wrightCost(costAtRef: number, refUnits: number, cumulativeUnits: number, exponent: number, floor: number): number {
  return Math.max(floor, costAtRef * Math.pow(Math.max(cumulativeUnits, refUnits) / refUnits, -exponent));
}

/**
 * Capital cost of firm, round-the-clock supply from solar plus batteries:
 * dollars per kWh delivered each year. `overbuild` is the extra panel capacity
 * needed to get through the dark season; `storageHours` hours of average load
 * are stored to get through the night.
 */
export function firmSolarCost(panelPerWatt: number, capacityFactor: number, overbuild: number, storagePerKwh: number, storageHours: number): number {
  return (panelPerWatt * overbuild) / (capacityFactor * 8.76) + (storagePerKwh * storageHours) / 8760;
}

/** km² of solar farm needed to deliver 1 TWh a year of firm supply. */
export function solarLandPerTwh(capacityFactor: number, overbuild: number, densityMwPerKm2: number): number {
  const megawatts = (1e6 * overbuild) / (capacityFactor * 8760);
  return megawatts / densityMwPerKm2;
}

/** Panel capacity (GWp) behind 1 TWh a year of firm solar supply. */
export const solarGwPerTwh = (capacityFactor: number, overbuild: number) => overbuild / (capacityFactor * 8.76);

/** Find a sign change for positive prices, then solve. Never accept a
 * numerical search boundary as a market price when supply falls short. */
export function clearingPrice(excess: (price: number) => number, guess = 1): number {
  if (!(guess > 0) || !Number.isFinite(guess)) throw new RangeError('Price search requires a positive starting value');
  const start = excess(guess);
  if (start === 0) return guess;
  let lower = guess, upper = guess;
  if (start > 0) {
    do {
      lower = upper;
      upper *= 2;
      if (!Number.isFinite(upper)) throw new RangeError('Demand exceeds supply at every finite price');
    } while (excess(upper) > 0);
  } else {
    do {
      upper = lower;
      lower /= 2;
      if (lower === 0) throw new RangeError('Supply exceeds demand at every positive price');
    } while (excess(lower) < 0);
  }
  return bisectLog(excess, lower, upper, 40);
}

/** Root of a decreasing function on [lo, hi], searched in log space; returns the bound when there is no sign change. */
export function bisectLog(f: (x: number) => number, lo: number, hi: number, steps = 60): number {
  if (f(lo) <= 0) return lo;
  if (f(hi) >= 0) return hi;
  let a = Math.log(lo);
  let b = Math.log(hi);
  for (let i = 0; i < steps; i++) {
    const m = 0.5 * (a + b);
    if (f(Math.exp(m)) > 0) a = m;
    else b = m;
  }
  return Math.exp(0.5 * (a + b));
}

/**
 * Splits `total` across slots in proportion to `weights`, never giving a slot
 * more than its `room`. Returns what each slot got; the shortfall is total − Σ.
 */
export function allocateWithCaps(total: number, weights: number[], room: number[]): number[] {
  const out = weights.map(() => 0);
  const open = new Set<number>();
  weights.forEach((w, i) => {
    if (w > 0 && (room[i] as number) > 0) open.add(i);
  });
  let remaining = total;
  while (remaining > 0 && open.size > 0) {
    let weightSum = 0;
    for (const i of open) weightSum += weights[i] as number;
    let capped = false;
    for (const i of [...open]) {
      const offer = (remaining * (weights[i] as number)) / weightSum;
      const left = (room[i] as number) - (out[i] as number);
      if (offer >= left) {
        out[i] = room[i] as number;
        open.delete(i);
        capped = true;
      }
    }
    if (capped) {
      remaining = total - out.reduce((s, x) => s + x, 0);
      continue;
    }
    for (const i of open) out[i] = (out[i] as number) + (remaining * (weights[i] as number)) / weightSum;
    remaining = 0;
  }
  return out;
}
