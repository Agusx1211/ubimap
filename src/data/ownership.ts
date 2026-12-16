import accounts from '../../data/benchmarks/ownership.json';
import { COUNTRIES } from './countries';

interface Positions {
  year: number;
  assets: number;
  liabilities: number;
  directAssets?: number;
  directLiabilities?: number;
  portfolioAssets?: number;
  portfolioLiabilities?: number;
}

interface InvestmentIncome {
  total: number;
  direct?: number;
  portfolio?: number;
  allDirect?: number;
  allPortfolio?: number;
}
interface Report { year: number; received: InvestmentIncome; paid: InvestmentIncome }

const gross: Record<string, Positions> = accounts.positions;
const income: Record<string, Report> = accounts.income;
type Side = 'received' | 'paid';

/** A missing subcomponent is different from a reported zero. Where a
 * country combines equity and debt, split them using observed regional
 * accounts across this sample. Use yields on measured positions only
 * where the associated flow itself is missing. */
function ratios(side: Side) {
  let total = 0, stock = 0, direct = 0, combinedDirect = 0, portfolio = 0, combinedPortfolio = 0;
  let directPosition = 0, directEarnings = 0, portfolioPosition = 0, portfolioEarnings = 0;
  for (const [iso, r] of Object.entries(income)) {
    const x = r[side], b = gross[iso];
    if (!b || b.year !== r.year) continue;
    const d = side === 'received' ? b.directAssets : b.directLiabilities;
    const q = side === 'received' ? b.portfolioAssets : b.portfolioLiabilities;
    stock += side === 'received' ? b.assets : b.liabilities;
    total += x.total;
    if (x.direct !== undefined && x.allDirect !== undefined) {
      direct += x.direct;
      combinedDirect += x.allDirect;
      if (d) { directPosition += d; directEarnings += x.direct; }
    }
    if (x.portfolio !== undefined && x.allPortfolio !== undefined) {
      portfolio += x.portfolio;
      combinedPortfolio += x.allPortfolio;
      if (q) { portfolioPosition += q; portfolioEarnings += x.portfolio; }
    }
  }
  return {
    yield: total / stock, direct: direct / combinedDirect, portfolio: portfolio / combinedPortfolio,
    directYield: directEarnings / directPosition, portfolioYield: portfolioEarnings / portfolioPosition,
  };
}
const estimates = { received: ratios('received'), paid: ratios('paid') };

export function ownershipBenchmark(iso: string) {
  const b = gross[iso], r = income[iso];
  if (!b && !r) return;
  const flows = (side: Side) => {
    const s = estimates[side], x = r?.[side];
    const d = side === 'received' ? b?.directAssets : b?.directLiabilities;
    const q = side === 'received' ? b?.portfolioAssets : b?.portfolioLiabilities;
    const stock = side === 'received' ? b?.assets : b?.liabilities;
    const total = x?.total ?? s.yield * (stock ?? 0);
    const direct = x?.direct ?? (x?.allDirect !== undefined ? x.allDirect * s.direct : (d ?? 0) * s.directYield);
    const portfolio = x?.portfolio ?? (x?.allPortfolio !== undefined ? x.allPortfolio * s.portfolio : (q ?? 0) * s.portfolioYield);
    // Losses remain in the reported total. They cannot create a negative
    // ownership share or make the remaining gross distributions negative.
    const risk = Math.max(0, direct) + Math.max(0, portfolio);
    const scale = risk > total ? total / risk : 1;
    return {
      total, direct: Math.max(0, direct) * scale, portfolio: Math.max(0, portfolio) * scale,
      estimatedSplit: x?.direct === undefined || x?.portfolio === undefined || direct < 0 || portfolio < 0 || scale < 1,
    };
  };
  return {
    year: r?.year, positionYear: b?.year, grossAssets: b?.assets ?? 0, grossLiabilities: b?.liabilities ?? 0,
    received: flows('received'), paid: flows('paid'),
  };
}

export function checkOwnership() {
  const sample = new Set(COUNTRIES.map((c) => c.iso3));
  for (const [iso, b] of Object.entries(gross)) {
    if (!sample.has(iso) || b.year < 2020 || b.year > 2025 || !(b.assets >= 0 && b.liabilities >= 0)) {
      throw new RangeError(`Check gross foreign assets for ${iso}`);
    }
  }
  for (const [iso, r] of Object.entries(income)) {
    if (!sample.has(iso) || r.year < 2020 || r.year > 2025) throw new RangeError(`Check investment income for ${iso}`);
  }
  for (const iso of sample) {
    const b = ownershipBenchmark(iso);
    if (!b) continue;
    for (const x of [b.received, b.paid]) {
      if (!(x.total >= 0 && x.direct >= 0 && x.portfolio >= 0 && x.direct + x.portfolio <= x.total * (1 + 1e-10))) {
        throw new RangeError(`Invalid cross-border payments for ${iso}`);
      }
    }
  }
}
