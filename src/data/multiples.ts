import data from '../../data/benchmarks/multiples.json';

export interface Valuation {
  pe: number;
  yieldPct: number;
  url: string;
}

const markets: Record<string, Valuation> = data.country;
export const globalValuation: Valuation = data.world;
export const valuationDate = data.asOf;
export const valuationCount = Object.keys(markets).length;
export function valuation(iso3: string) { return markets[iso3]; }

export function checkValuations(countries: Set<string>) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.asOf)) throw new Error('Invalid date for equity valuations');
  const seen = new Set<string>();
  for (const [iso, row] of Object.entries({ ...markets, WLD: data.world })) {
    if ((iso !== 'WLD' && !countries.has(iso)) || !(row.pe > 0 && Number.isFinite(row.pe)) ||
        !(row.yieldPct >= 0 && row.yieldPct < 100) || seen.has(row.url) ||
        !/^https:\/\/www\.msci\.com\/(indexes\/index|documents)\//.test(row.url)) throw new Error('Invalid valuation for ' + iso);
    seen.add(row.url);
  }
}
