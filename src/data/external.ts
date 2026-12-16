import split from '../../data/benchmarks/funding.json';
import history from '../../data/benchmarks/external.json';

export const depthEvidence = history.test;
const estimates: Record<string, number> = history.country;
const counts: Record<string, number> = history.counts;

export function foreignDepth(iso: string) {
  return { share: estimates[iso] ?? history.fallback, years: counts[iso] ?? 0 };
}

type Mix = { source: string; equity: number; year?: number };
const mix: Record<string, Mix> = split.mix;
export const fundingMix = (iso: string): Mix => mix[iso] ?? { source: 'median', equity: split.median };
