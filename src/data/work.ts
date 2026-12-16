import work from '../../data/benchmarks/work.json';
import { COUNTRIES } from './countries';

interface Report {
  unemployment: number;
  rateYear: number;
  longTerm?: number;
  durationYear?: number;
  office?: number;
  physical?: number;
  hoursYear?: number;
  week: number;
  weekYear: number;
}
const sample: Record<string, Report> = work.country;
const spells = Object.values(sample).flatMap((x) => x.longTerm ?? []).sort((a, b) => a - b);
const usualDuration = (spells[Math.floor((spells.length - 1) / 2)]! + spells[Math.floor(spells.length / 2)]!) / 2;

export interface WorkBenchmark {
  /** Job seekers divided by the labor force. */
  unemployment: number;
  rateYear?: number;
  /** Share of unemployed people who have searched for at least 12 months. */
  longTerm: number;
  durationYear?: number;
  /** Weekly hours actually worked, per employee or national proxy. */
  office: number;
  physical: number;
  hoursYear?: number;
  weekYear?: number;
}

export function workBenchmark(iso: string): WorkBenchmark {
  const x = sample[iso]!;
  return {
    unemployment: x.unemployment, rateYear: x.rateYear,
    longTerm: x.longTerm ?? usualDuration, durationYear: x.durationYear,
    office: x.office ?? x.week, physical: x.physical ?? x.week, hoursYear: x.hoursYear, weekYear: x.weekYear,
  };
}

export function validWork(x: WorkBenchmark) {
  return x.unemployment >= 0 && x.unemployment < 1 && x.longTerm >= 0 && x.longTerm < 1 &&
    (1 - x.longTerm) * x.unemployment < 1 - x.unemployment &&
    [x.office, x.physical].every((v) => v > 0 && v <= 168);
}

export function checkWork() {
  for (const { iso3 } of COUNTRIES) {
    const row = sample[iso3];
    if (!row || !validWork(workBenchmark(iso3)) || !(row.week > 0 && row.week <= 168) ||
        [row.rateYear, row.weekYear].some((y) => !(y >= 2019 && y <= 2025))) throw new Error(iso3 + ': bad labor benchmark');
    for (const [value, year] of [[row.office, row.hoursYear], [row.physical, row.hoursYear], [row.longTerm, row.durationYear]]) {
      if (value === undefined && year === undefined) continue;
      if (value === undefined || !year || year < 2019 || year > 2025) throw new Error(iso3 + ': missing labor source or year');
    }
  }
}
