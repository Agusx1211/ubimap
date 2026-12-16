import { fuels, perFuel, fuelTotal, type ByFuel } from '../data/fuels';
import type { BuildLedger } from './construction';
import type { Params } from './params';
import type { CountryInput, IncomeBySource, RevenueBySource, UsesOfOutput } from './types';

/** Invoices, not physical quantities. Construction earns no operating
 * income and is not depreciated until the related assets come into service. */
const categories = ['structures', 'robots', 'compute', 'energy', 'storage', 'processing', 'retrofit', ...fuels] as const;
type Category = typeof categories[number];
type Values = Record<Category, number>;
export interface CapitalBook { operating: Values; pending: Values; inherited: number }

export interface BusinessAccount {
  /** Opening stock values and the year's change in book value. */
  operating: number;
  pending: number;
  investment: number;
  depreciation: number;
  gross: number;
  taxes: number;
  earnings: number;
  /** Measured cash flow net of capital spending, before distributions. */
  cashFlow: number;
  /** Current natural rents, distinct from processing and recycled materials. */
  rents: number;
}

const empty = (): Values => ({ structures: 0, robots: 0, compute: 0, energy: 0, storage: 0, processing: 0, retrofit: 0, oil: 0, gas: 0, coal: 0 });
const total = (v: Values) => v.structures + v.robots + v.compute + v.energy + v.storage + v.processing + v.retrofit + fuelTotal(v);
const businessShare = (c: CountryInput) => c.base.general / c.gdp;

export function openingBook(c: CountryInput, pendingStructures: number, p: Params, inherited = 0, fields?: ByFuel): CapitalBook {
  // The aggregate perpetual inventory includes housing and infrastructure.
  // Assign the general sector its output share and separate existing compute.
  const operating = empty(), pending = empty();
  operating.compute = Math.min(c.capitalStock * businessShare(c), c.computeGw * p.computeCostPerGw);
  operating.structures = c.capitalStock * businessShare(c) - operating.compute;
  if (fields) for (const k of fuels) pending[k] = fields[k];
  pending.structures = pendingStructures * businessShare(c);
  return { operating, pending, inherited };
}

export function retirement(book: CapitalBook, p: Params, structureWear = p.depreciation.structures) {
  const s = book.operating;
  const wear: Values = {
    robots: s.robots * p.depreciation.robots,
    compute: s.compute * p.depreciation.compute,
    structures: s.structures * structureWear,
    energy: s.energy * p.energyWear,
    storage: s.storage * p.storage.wear,
    processing: s.processing * p.processing.wear, retrofit: s.retrofit * p.processing.wear,
    ...perFuel((k) => s[k] * p.upstream.decline[k]),
  };
  return { wear, machines: wear.robots + wear.compute, business: wear.structures + wear.energy + wear.storage + wear.processing + wear.retrofit + fuelTotal(wear) };
}

export function operatingAccount(
  book: CapitalBook, wear: Values, uses: UsesOfOutput, inc: IncomeBySource,
  tax: RevenueBySource, rents: number, processingSales: number, c: CountryInput,
): BusinessAccount {
  const investment = uses.structures * businessShare(c) + uses.robots + uses.compute + uses.energy + uses.processing;
  const gross = inc.structures + inc.robots + inc.ai + inc.makers + rents + processingSales;
  const taxes = tax.machines + tax.business + tax.resourceRent;
  const depreciation = total(wear);
  const earnings = gross - taxes - depreciation;
  return { gross, taxes, earnings, depreciation, investment, rents,
    operating: total(book.operating), pending: total(book.pending) + book.inherited, cashFlow: earnings + depreciation - investment };
}

/** Transfer each commissioning cohort at the mean invoice price of orders
 * in that class. All original spending stays in the books until retirement. */
export function rollBook(
  book: CapitalBook, wear: Values, uses: UsesOfOutput, projects: BuildLedger, c: CountryInput, cellPrice: number, commissioned = 0, drilling = perFuel(() => 0), retrofit = 0, inheritedProcessing = 0,
): CapitalBook {
  const { paid, pending, completed } = projects;
  const storage = Math.min(uses.energy, cellPrice * paid.storage * 1e6);
  const additions: Values = {
    structures: uses.structures * businessShare(c), robots: uses.robots, compute: uses.compute,
    energy: uses.energy - storage, storage, processing: Math.max(0, uses.processing - fuelTotal(drilling) - retrofit), retrofit, ...drilling,
  };
  const quantity = (x: typeof paid, k: Category) => {
    if (k === 'energy') return x.solar + x.wind + x.offshore + x.thermal + x.coalPlant + x.fusion + x.geothermal + x.transmitted;
    if (k === 'processing') return x.food + x.mines + x.lithium;
    return x[k];
  };
  const next = { operating: empty(), pending: empty(), inherited: Math.max(0, book.inherited - commissioned - inheritedProcessing) };
  for (const k of categories) {
    const unfinished = book.pending[k] + additions[k];
    const orders = quantity(paid, k) + quantity(pending, k);
    // When the entire bill is for standalone replacement cells there is
    // no generation cohort. Transfer that installation cost with the cells.
    const share = orders > 0 ? Math.min(1, quantity(completed, k) / orders) :
      k === 'energy' && paid.storage > 0 ? Math.min(1, completed.storage / (paid.storage + pending.storage)) : 1;
    const delivery = share * unfinished;
    next.operating[k] = book.operating[k] - wear[k] + delivery;
    next.pending[k] = unfinished - delivery;
  }
  next.operating.energy += commissioned;
  next.operating.processing += inheritedProcessing;
  return next;
}

