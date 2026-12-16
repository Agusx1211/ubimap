/** Allocate only the USGS residual. A reported reserve is evidence
 * about a location, not a physical limit on future development. */
interface Deposit {
  metal: string;
  production: number;
  world: number;
  country: Record<string, number>;
  outside: Record<string, number>;
  other: number;
  lower: string[];
  recent: Record<string, number>;
}
export interface Deposits { records: Deposit[] }
type Land = Record<string, number>;

function normalized(ids: string[], weight: (iso: string) => number) {
  const values = ids.map(weight);
  const sum = values.reduce((a, b) => a + b, 0);
  return Object.fromEntries(ids.map((k, i) => [k, sum > 0 ? values[i]! / sum : 1 / ids.length]));
}

function proxies(ore: Deposit, land: Land, countries: string[]) {
  const area = normalized(countries, k => land[k]!);
  const recent = normalized(countries, k => ore.recent[k] ?? 0);
  return (k: string, weight: number) => weight * recent[k]! + (1 - weight) * area[k]!;
}

function locationError(ore: Deposit, land: Land) {
  const listed = Object.keys(ore.country);
  const truth = normalized(listed, k => ore.country[k]!);
  const share = proxies(ore, land, listed);
  return (weight: number) => listed.reduce((s, k) => s + Math.abs(share(k, weight) - truth[k]!), 0) * 50;
}

export function depositAudit({ records }: Deposits, land: Land) {
  const errors = records.map(ore => locationError(ore, land));
  const average = <T>(a: T[], read: (x: T, i: number) => number) => a.reduce((s, x, i) => s + read(x, i), 0) / a.length;
  const shares = Array.from({ length: 101 }, (_, i) => i / 100);
  const fit = (skip = -1) => {
    const training = errors.filter((_, j) => j !== skip);
    const loss = (w: number) => average(training, read => read(w));
    return shares.reduce((a, b) => loss(a) <= loss(b) ? a : b);
  };
  const weight = fit();
  const validation = {
    observations: records.reduce((s, r) => s + Object.keys(r.country).length, 0),
    heldOut: average(errors, (read, i) => read(fit(i))),
    area: average(errors, read => read(0)),
    production: average(errors, read => read(1)),
  };
  const sample = Object.keys(land).sort();
  const ores = records.map(ore => {
    const others = sample.filter(k => !ore.country[k]);
    const proxy = proxies(ore, land, others);
    const assigned = Object.fromEntries(sample.map(k => [k, ore.country[k] ?? ore.other * proxy(k, weight)]));
    const named = Object.values(ore.country).reduce((a, b) => a + b, 0);
    const outside = Object.values(ore.outside).reduce((a, b) => a + b, 0);
    const total = named + outside + ore.other;
    const opportunity = Object.fromEntries(sample.map(k => [k, assigned[k]! / total]));
    return {
      metal: ore.metal, years: ore.world / ore.production, lower: ore.lower.includes('reserves'),
      world: ore.world, production: ore.production, other: ore.other, known: ore.country, outside, opportunity,
    };
  });
  return { weight, validation, ores };
}

