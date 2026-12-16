export function distanceKm(a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * Iterative proportional fitting: the matrix x[i][j] ∝ weight[i][j] whose row
 * sums are `supply` and column sums are `demand` (demand is rescaled to the
 * supply total first, absorbing the solver's tiny residual).
 */
export function fitFlows(supply: number[], demand: number[], weight: (i: number, j: number) => number): number[][] {
  const totalSupply = supply.reduce((s, x) => s + x, 0);
  const totalDemand = demand.reduce((s, x) => s + x, 0);
  const rows = supply.length;
  const cols = demand.length;
  if (!(totalSupply > 0) || !(totalDemand > 0)) return supply.map(() => demand.map(() => 0));
  const target = demand.map((d) => (d * totalSupply) / totalDemand);
  const w = supply.map((_, i) => demand.map((_, j) => weight(i, j)));
  const a = supply.map(() => 1);
  const b = demand.map(() => 1);
  for (let iter = 0; iter < 200; iter++) {
    let change = 0;
    for (let i = 0; i < rows; i++) {
      let s = 0;
      for (let j = 0; j < cols; j++) s += (w[i] as number[])[j]! * (b[j] as number);
      const next = s > 0 ? (supply[i] as number) / s : 0;
      change = Math.max(change, Math.abs(next - (a[i] as number)) / (Math.abs(next) + 1e-300));
      a[i] = next;
    }
    for (let j = 0; j < cols; j++) {
      let s = 0;
      for (let i = 0; i < rows; i++) s += (a[i] as number) * (w[i] as number[])[j]!;
      b[j] = s > 0 ? (target[j] as number) / s : 0;
    }
    if (change < 1e-10) break;
  }
  return supply.map((_, i) => demand.map((_, j) => (a[i] as number) * (w[i] as number[])[j]! * (b[j] as number)));
}

