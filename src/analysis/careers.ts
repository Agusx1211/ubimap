import type { WageHistory } from './wages';
import { jobOffers, placeWorkers } from '../model/employment';
import type { Params } from '../model/params';

type Settings = Pick<Params, 'retrainRate' | 'jobChoice' | 'offerYears'>;

/** Isolate the informational content of a one-year change in survey pay
 * for next year's job mix. Initialize each country at observed shares,
 * search and unemployment, treating the previous premium as normal.
 * Current gross earnings proxy the change in take-home hourly offers.
 * No assumed automation shocks, taxes, hours changes or UBI. */
export function careerWindows(data: WageHistory, params: Settings) {
  const cases = [];
  for (const [iso, country] of Object.entries(data.country)) {
    if (!country.search) continue;
    const obs = country.observations;
    for (const [year, rates] of Object.entries(country.search)) {
      const t = Number(year), [unemployment, longTerm] = rates;
      const candidates = obs.flatMap((r) => {
        if (r.year !== t || !r.office || !r.physical || !r.officeShare || r.rolesBreak || r.jobsBreak) return [];
        const before = obs.find((x) => x.year === t - 1 && x.source === r.source);
        const after = obs.find((x) => x.year === t + 1 && x.source === r.source);
        if (!before?.office || !before.physical || !after?.officeShare || after.jobsBreak) return [];
        return [{
          source: r.source, relative: (r.office / r.physical) / (before.office / before.physical),
          share: r.officeShare, observed: after.officeShare,
        }];
      });
      const row = candidates.sort((a, b) => Number(b.source.startsWith('BA:')) - Number(a.source.startsWith('BA:')) ||
        a.source.localeCompare(b.source))[0];
      if (!row) continue;
      const { source, share, observed } = row;
      const offer = jobOffers(row.relative, 1, 1, 1, 0, params.offerYears);
      const jobs = { office: share * (1 - unemployment), physical: (1 - share) * (1 - unemployment), seeking: unemployment, outside: 0 };
      const { people } = placeWorkers(jobs, { unemployment, longTerm }, offer.relative, 0, 0, params);
      const predicted = people.office / (people.office + people.physical);
      cases.push({ iso, year: t + 1, source, share, observed, predicted });
    }
  }
  return cases;
}

export function careerAudit(data: WageHistory, params: Settings) {
  return [1, 2, 3, 5, 10].map((offerYears) => {
    const rows = careerWindows(data, { ...params, offerYears });
    const error = (cases: typeof rows) => {
      const mae = (key: 'predicted' | 'share') => 100 * cases.reduce((a, x) => a + Math.abs(x[key] - x.observed), 0) / cases.length;
      return { observations: cases.length, economies: new Set(cases.map((x) => x.iso)).size,
        model: mae('predicted'), unchanged: mae('share') };
    };
    return { offerYears, early: error(rows.filter((x) => x.year <= 2019)),
      late: error(rows.filter((x) => x.year >= 2020)), pooled: error(rows) };
  });
}
