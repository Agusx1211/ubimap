import { logistic } from './tech';
import type { Params } from './params';

/** Early learning can be fast. Even mature systems still use power and materials. */
export function technology(p: Params, dt: number) {
  const watts = (elapsed: number) =>
    p.computeFloorKw + (p.computeKwPerWorker - p.computeFloorKw) * Math.pow(1 - p.computeEfficiencyGain, elapsed);
  return {
    kwPerAiWorker: watts(dt),
    kwNext: watts(dt + 1),
    computeCost: Math.max(p.computeCostFloor, p.computeCostPerGw * Math.pow(1 - p.computeCostDecline, dt)),
    windCost: Math.max(p.wind.floor, p.wind.costPerWatt * Math.pow(1 - p.wind.decline, dt)),
    fusionCostPerWatt: Math.max(p.fusion.floor, p.fusion.costPerWatt * Math.pow(1 - p.fusion.decline, Math.max(0, p.startYear + dt - p.fusion.year))),
  };
}

/** Scientists have finite projects, labs and time for real-world experiments. */
export function researchGain(p: Params, aiWorkers: number, humanThinkers: number) {
  const effort = Math.log1p(aiWorkers / humanThinkers);
  return p.researchBoost * effort / (1 + effort / p.researchSaturation);
}
/** Fraction of tasks with a demonstrated method. This says nothing about
 * how many actual powered machines employers own. The 2031 test changes only
 * the frontier for physical tasks, keeping national adoption lags intact. */
export function capability(family: 'office' | 'physical', year: number, readiness: number, p: Params) {
  const office = family === 'office';
  const lag = (office ? p.cognitiveLagMax : p.physicalLagMax) * (1 - readiness);
  const early = !office && p.toggles.earlyRobots;
  const mid = early ? 2029 : office ? p.cognitiveMidYear : p.physicalMidYear;
  const width = early ? 0.6 : office ? p.cognitiveWidth : p.physicalWidth;
  const start = logistic((p.startYear - lag - mid) / width);
  const final = early ? logistic((2031 - mid) / width) : 1;
  const ceiling = early ? 0.99 : p.automatableMax;
  const now = logistic((year - lag - mid) / width);
  return ceiling * Math.min(1, Math.max(0, (now - start) / (final - start)));
}

