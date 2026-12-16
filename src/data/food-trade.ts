import projection from '../../data/benchmarks/food-trade.json';
import { ISO3_LIST } from './countries';

interface Trade {
  source: string;
  fraction: number;
  sold: number;
  bought: number;
  exports: number;
  imports: number;
  partners: Record<string, number>;
}
const profile: Record<string, Trade> = projection.country;
export const foodTradeEvidence = projection.validation;
export const farmProfile = (iso: string) => profile[iso];

/** Agricultural income embodied in trade. Normalize sample exports
 * and imports to their geometric mean before quoting 2026 amounts. */
export function farmBenchmark(codes: string[], inflation: number) {
  const sales = codes.reduce((s, iso) => s + (profile[iso]?.sold ?? 0), 0);
  const purchases = codes.reduce((s, iso) => s + (profile[iso]?.bought ?? 0), 0);
  const balance = sales && purchases ? Math.sqrt(purchases / sales) : 1;
  return (iso: string) => {
    const row = profile[iso];
    if (!row) return undefined;
    return { sold: row.sold * inflation * balance, bought: row.bought * inflation / balance };
  };
}

export function checkFarmTrade() {
  const measured = ISO3_LIST.filter(k => profile[k]?.source === 'accounts');
  for (const iso of ISO3_LIST) {
    const p = profile[iso];
    if (!p || !['accounts', 'trade', 'pooled'].includes(p.source) || !(p.fraction > 0 && p.fraction <= 1) ||
        ![p.sold, p.bought, p.exports, p.imports].every(v => Number.isFinite(v) && v > 0)) {
      throw new Error('Invalid food income benchmark for ' + iso);
    }
    const pairs = Object.entries(p.partners);
    if (pairs.length !== (p.source === 'accounts' ? measured.length - 1 : 0) ||
        !pairs.every(([k, weight]) => k !== iso && measured.includes(k) && weight > 0 && Number.isFinite(weight))) {
      throw new Error('Invalid farm trade partners for ' + iso);
    }
  }
}

