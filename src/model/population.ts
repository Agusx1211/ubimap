import type { CountryInput } from './types';
import type { Params } from './params';
import { lerp } from './tech';

export interface Population {
  pop: number;
  laborForce: number;
  olderShare: number;
  /** Additional survivors relative to the UN medium path, including past years. */
  additionalSurvivors: number;
}

/**
 * Use the UN path as a baseline, including its fertility and migration assumptions.
 * The longevity experiment changes deaths, never silently repeats migration or
 * compounds births on an enlarged elderly population. Assume most extra survivors
 * would have died in retirement. They can still die in subsequent years.
 */
export function populationPath(c: CountryInput, years: number[], p: Params): Population[] {
  const base = c.populationPath?.[0];
  let additionalSurvivors = 0;
  let fallback = c.pop;
  return years.map((year, t) => {
    const projected = c.populationPath?.[t];
    if (base && !projected) throw new Error(`${c.iso3} lacks demographics for ${year}`);
    const medium = projected?.[0] ?? fallback;
    const deaths = projected?.[3] ?? medium * c.deathRate;
    const older = projected?.[2] ?? medium * 0.15;
    const labor = c.laborForce * (projected && base ? projected[1] / base[1] : medium / c.pop);
    const pop = medium + additionalSurvivors;
    const result = {
      pop, laborForce: Math.min(0.9 * pop, labor + p.survivorParticipation * additionalSurvivors),
      olderShare: (older + additionalSurvivors) / pop, additionalSurvivors,
    };
    const arrival = p.lifeExtensionYear + Math.ceil(p.physicalLagMax * (1 - c.readiness));
    const cut = p.toggles.lifeExtension ? lerp(0, p.lifeExtensionMortalityCut, (year - arrival + 1) / 5) : 0;
    additionalSurvivors = additionalSurvivors * (1 - p.survivorMortality * (1 - cut)) + cut * deaths;
    // Synthetic test worlds without UN data only.
    fallback = Math.max(1, medium * (1 + c.birthRate - c.deathRate) + c.netMigration);
    return result;
  });
}
