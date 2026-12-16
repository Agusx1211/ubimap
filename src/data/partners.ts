import imts from '../../data/trade/imts2025.json';
import { COUNTRIES } from './countries';

/** Exporter → importer → millions of USD. Missing pairs get gravity weights. */
const values: Record<string, Record<string, number>> = imts;
export const sales = (from: string, to: string) => (values[from]?.[to] ?? 0) * 1e6;

const exportsTotal = new Map<string, number>();
const importsTotal = new Map<string, number>();
let total = 0;
for (const [from, row] of Object.entries(values)) {
  for (const [to, millions] of Object.entries(row)) {
    total += millions;
    exportsTotal.set(from, (exportsTotal.get(from) ?? 0) + millions);
    importsTotal.set(to, (importsTotal.get(to) ?? 0) + millions);
  }
}

export function checkPartners() {
  const valid = new Set(COUNTRIES.map((c) => c.iso3));
  for (const iso of valid) {
    if (!exportsTotal.has(iso) || !importsTotal.has(iso)) throw new Error(`${iso}: missing IMTS network`);
  }
  for (const [from, row] of Object.entries(values)) {
    for (const [to, millions] of Object.entries(row)) {
      if (!valid.has(from) || !valid.has(to) || from === to || !(millions > 0) || !Number.isFinite(millions)) {
        throw new Error(`Invalid trade observation from ${from} to ${to}`);
      }
    }
  }
}

/** Relative to independent exporter and importer sizes, shrunk for sparse
 * observations. Historical relationships fade over a 20-year half-life. */
export function tradeAffinity(from: string, to: string, elapsed: number) {
  const expected = (exportsTotal.get(from) ?? 0) * (importsTotal.get(to) ?? 0) / total;
  if (expected <= 0) return 1;
  const ratio = ((values[from]?.[to] ?? 0) + 0.1 * expected + 10) / (1.1 * expected + 10);
  return Math.min(20, Math.max(0.1, ratio)) ** (0.65 * 0.5 ** (elapsed / 20));
}
