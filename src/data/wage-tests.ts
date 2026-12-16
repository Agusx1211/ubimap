import results from '../../data/benchmarks/wage-tests.json';
import type { wageAudit } from '../analysis/wages';

/** The browser only needs scored observations and the comparisons.
 * Raw price, employment and earnings series remain in the offline audit. */
export const wageTests: ReturnType<typeof wageAudit> = results;
