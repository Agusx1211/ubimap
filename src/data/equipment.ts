import plants from '../../data/benchmarks/equipment.json';
import { metals, usdPerTonne } from './metals';

/** Mass per unit at the factory. Generation and compute use kg/kW,
 * grid batteries kg/kWh and robots kg/machine. kW is nameplate, not
 * annual mean output. The data notes identify measured and assumed inputs. */
export function metalBill(kg: number[]) {
  if (kg.length !== metals.length || kg.some((q) => !Number.isFinite(q) || q < 0)) throw new Error('Bad equipment mass');
  const costs = kg.map((q, j) => q * usdPerTonne[j]! / 1000);
  const cost = costs.reduce((a, b) => a + b, 0);
  if (!(cost > 0)) throw new Error('Missing equipment metals');
  return { kg, cost, weights: costs.map((x) => x / cost) };
}

const { silicon, onshore } = plants.kgPerKw;
const panel = [...silicon];
// EMPD includes site-specific wiring in its US plant design. Use the
// 2026 global estimate from S&P for copper in the full solar system.
panel[metals.indexOf('Copper')] = 2.2;

// Order follows the WMD table, with steel and cast iron counted as Fe.
// Battery iron includes the iron fraction of 2.0649 kg LiFePO4 cathode.
// The screened roof stock is modeled as commercial-scale installations.
export const rooftopEquipment = metalBill(plants.kgPerKw.commercial);

export const equipment = {
  solar: metalBill(panel),
  wind: metalBill(onshore),
  offshore: metalBill(plants.kgPerKw.offshore),
  storage: metalBill([0.0384 + 2.0649 * 55.845 / 157.76, 1.0057, 0.4742, 0, 0, 0, 0]),
  // Argonne NGCC plant and IEA combined-cycle copper and nickel.
  thermal: metalBill([31.62, 0.2, 1.1, 0.01575, 0, 0, 0]),
  // Argonne Table 2b, Spath steel, iron and Al, White copper.
  coalPlant: metalBill([51.32, 0.42, 0.45, 0, 0, 0, 0]),
  // Argonne EGS-50 casing and plant. Allow 2.5 kg/kW for wiring.
  geothermal: metalBill([1177.8, 42.6, 2.5, 0, 0, 0, 0]),
  // CRU's midpoints for aluminium and copper. Steel and nickel are
  // illustrative. Neither cobalt nor rare earths belong to this basket.
  robots: metalBill([25, 21, 6, 3, 0, 0, 0]),
  // S&P Global's non-crypto 30–40 t/MW range, plus assumed racks and
  // cooling hardware. Concrete buildings are booked separately.
  compute: metalBill([100, 12, 35, 0, 0, 0, 0]),
};

// Sodium iron pyrophosphate (NFPP) pack. Hold the non-cell casing,
// auxiliary leads and pack electronics fixed. Replace both collectors
// with aluminium. See the cell mass calculation in data/README.md.
const nfppFe = 3 * 55.845 / (4 * 22.990 + 3 * 55.845 + 4 * 30.974 + 15 * 15.999);
export const sodiumCell = metalBill([
  0.0384 + nfppFe * 1000 / (128 * (3.1 - 0.2)),
  equipment.storage.kg[1]! - 0.170 + 2 * 0.195,
  equipment.storage.kg[2]! - 0.374,
  0, 0, 0, 0,
]);
export const sodiumMetalRatio = sodiumCell.cost / equipment.storage.cost;

export function checkEquipment() {
  if (plants.metals.join() !== metals.join()) throw new Error('EMPD and mineral price ordering disagree');
  for (const row of Object.values(plants.kgPerKw)) metalBill(row);
  return true;
}
