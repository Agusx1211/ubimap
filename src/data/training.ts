import type { TrainingBasis, Fields } from '../model/learning';
import type { PaySurvey } from '../model/pay-profile';

/** Bishop (1994), Table 1, US EOPP employer survey. Number of jobs,
 * percent productivity growth from the first quarter to the end of
 * year two and percent real wage growth over the first two years.
 * https://ecommons.cornell.edu/server/api/core/bitstreams/93be8173-a94c-4761-826e-171bc213fa9f/content#page=19
 */
type Survey = [observations: number, gains: number, raise: number];
const professional: Survey = [95, 28, 5], management: Survey = [112, 33, 7.7], clerical: Survey = [429, 32, 11.5];
const services: Survey[] = [[76, 56, 22.6], [203, 25, 9.7], [334, 17, 3.7]];
const manual: Survey = [649, 23, 11.5];

function average(rows: Survey[]): TrainingBasis {
  const total = rows.reduce((s, [weight]) => s + weight, 0);
  // A gain of g from starter to experienced corresponds to a starting
  // shortfall of g/(1+g) relative to experienced workers.
  const gap = (j: 1 | 2) => rows.reduce((s, row) => s + row[0] * row[j] / (100 + row[j]), 0) / total;
  return { output: gap(1), pay: gap(2) };
}

export const defaultTraining = {
  office: average([professional, management, clerical]),
  physical: average([...services, manual]),
};

/** Managerial, professional/technical, clerical, sales/service and
 * remaining hands-on jobs use the closest broad survey groups. Within
 * sales/service use the study's split. Employment weights are local
 * wherever the annual occupation survey reports all nine groups. */
export function hiringBasis(survey?: PaySurvey): Fields<TrainingBasis> {
  const groups = survey?.groups;
  if (!groups) return defaultTraining;
  const share = (j: number) => groups[j - 1]![0]!;
  const scaled = (row: Survey, weight: number): Survey => [weight, row[1], row[2]];
  const serviceCount = services.reduce((s, row) => s + row[0], 0);
  return {
    office: average([scaled(management, share(1)), scaled(professional, share(2) + share(3)), scaled(clerical, share(4))]),
    physical: average([...services.map(x => scaled(x, share(5) * x[0] / serviceCount)),
      scaled(manual, share(6) + share(7) + share(8) + share(9))]),
  };
}
