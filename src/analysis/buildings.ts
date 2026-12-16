import { accuracy, fitTrend, median, type Pair } from './fit';

export interface BuildingSurvey {
  S1980: number; S1990: number; S2000: number; S2010: number; S2020: number;
  V2020: number;
}

export type BuildingHistory = Record<string, BuildingSurvey>;
export type CapitalHistory = Record<string, Record<'capital' | 'structures' | 'output', Record<string, number>>>;

function changes(footprints: BuildingHistory, capital: CapitalHistory, variable: keyof CapitalHistory[string]) {
  const pairs: (Pair & { from: number; iso: string })[] = [];
  for (const [iso, series] of Object.entries(capital)) {
    const s = footprints[iso]!;
    const stock = series[variable];
    for (const from of [1980, 1990, 2000, 2010]) {
      const earlier = stock[from], later = stock[from + 10];
      if (!earlier || !later) continue;
      const start = s[('S' + from) as keyof BuildingSurvey];
      const end = s[('S' + (from + 10)) as keyof BuildingSurvey];
      pairs.push({ from, iso, x: Math.log(later / earlier), y: Math.log(end / start) });
    }
  }
  return pairs;
}

/** Conditional cross-check. The capital path is observed in the holdout,
 * as it is supplied by the actual investment ledger in the simulation. */
export function footprintAudit(footprints: BuildingHistory, capital: CapitalHistory) {
  function compare(variable: keyof CapitalHistory[string]) {
    const data = changes(footprints, capital, variable);
    const training = data.filter((r) => r.from < 2010);
    const test = data.filter((r) => r.from === 2010);
    const frozen = fitTrend(training);
    const anchor = median(training.map((r) => r.y));
    return {
      variable, frozen, observations: training.length, total: data.length,
      constant: accuracy(test.map((r) => anchor - r.y)),
      proportional: accuracy(test.map((r) => r.x - r.y)),
      fitted: accuracy(test.map((r) => frozen.intercept + frozen.persistence * r.x - r.y)),
      refit: fitTrend(data),
    };
  }
  // The domain deliberately uses the broad capital stock tracked by the
  // model. Structures alone are recorded here as an external comparison.
  const baseline = compare('capital');
  const alternatives = [compare('structures'), compare('output')];
  const survey = Object.fromEntries(Object.entries(footprints).map(([iso, row]) =>
    [iso, { areaKm2: row.S2020 / 1e6, volumeM3: row.V2020 }]));
  const model = {
    start: 1980, end: 2020, total: baseline.total, survey,
    trend: baseline.refit.intercept / 10, elasticity: baseline.refit.persistence,
    test: { end: 2020, count: baseline.fitted.count, average: baseline.fitted.mean, median: baseline.fitted.medianGap,
      constant: baseline.constant.mean, proportional: baseline.proportional.mean },
  };
  return { baseline, alternatives, model };
}
