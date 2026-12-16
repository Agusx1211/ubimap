import { combineWork } from './tech';

/**
 * The inverse marginal product of AI work in one country. Solve for
 * log work in the scarce regime and log machines in the abundant regime. Both parts of the task
 * curve are smooth. This avoids a full bisection per country per price.
 */
export function demandCurve(
  people: number, basePeople: number, physical: number, scale: number, weight: number,
  substitution: number, capitalShare: number, tasks: number, localCost: number,
) {
  const relative = people / basePeople;
  const rho = (substitution - 1) / substitution;
  const transition = -Math.log1p(-tasks);
  const factor = (1 - capitalShare) * scale / (people * localCost);
  // In the abundant branch v = log(machine / people / tasks). Work
  // grows only by tasks * dv, but each machine's own rent falls by dv.
  // Solving in v avoids dividing a near-zero growth rate by an even
  // smaller task share when a new class of work first becomes possible.
  const at = (v: number, abundant: boolean) => {
    const u = abundant ? transition + tasks * (v - transition) : v;
    const work = combineWork(relative * Math.exp(u), physical, weight, substitution);
    const elasticity = (1 - capitalShare) * work.thinkingShare + rho * (1 - work.thinkingShare);
    const value = factor * Math.pow(work.total, 1 - capitalShare) * work.thinkingShare;
    return { logPrice: Math.log(value) - v, slope: elasticity * (abundant ? tasks : 1) - 1 };
  };
  const maxPrice = tasks > 0 ? Math.exp(at(0, false).logPrice) : 0;
  const threshold = tasks > 0 ? at(transition, false).logPrice : -Infinity;
  function demand(price: number) {
    if (price >= maxPrice || tasks <= 0) return { workers: 0, slope: 0 };
    if (!(price > 0)) throw new RangeError('Compute bids require a positive price');
    const target = Math.log(price);
    const abundant = target < threshold;
    let lo = abundant ? transition : 0;
    let hi = abundant ? transition + (threshold - target) / Math.min(capitalShare, 1 - rho) : transition;
    let v = lo;
    for (let k = 0; k < 40; k++) {
      const current = at(v, abundant);
      const error = current.logPrice - target;
      if (Math.abs(error) < 1e-11) break;
      if (error > 0) lo = v;
      else hi = v;
      const next = v - error / current.slope;
      v = next > lo && next < hi ? next : (lo + hi) / 2;
    }
    const workers = abundant ? Math.exp(Math.log(people) + Math.log(tasks) + v) : people * Math.expm1(v);
    return { workers, slope: (abundant ? workers : people + workers) / at(v, abundant).slope };
  }
  function marginal(workers: number) {
    if (tasks <= 0) return 0;
    const abundant = workers * (1 - tasks) > people * tasks;
    const v = abundant ? Math.log(workers / people / tasks) : Math.log1p(workers / people);
    return Math.exp(at(v, abundant).logPrice);
  }
  return { maxPrice, demand, marginal };
}

/** Solve one rental market with a bracketed Newton step in log price. */
export function clearCompute(curves: ReturnType<typeof demandCurve>[], supply: number) {
  const ceiling = Math.max(...curves.map((c) => c.maxPrice));
  if (supply <= 0 || ceiling <= 0) return { price: 0, workers: curves.map(() => 0) };
  let hi = Math.log(ceiling);
  let lo = Math.log(Number.MIN_VALUE);
  let p = hi - 2;
  for (let k = 0; k < 70; k++) {
    const price = Math.exp(p);
    let quantity = 0;
    let slope = 0;
    const workers = curves.map((c) => {
      const order = c.demand(price);
      quantity += order.workers;
      slope += order.slope;
      return order.workers;
    });
    if (Math.abs(quantity - supply) < 1e-10 * supply) return { price, workers };
    if (quantity > supply) lo = p;
    else hi = p;
    const next = p - (Math.log(quantity) - Math.log(supply)) * (quantity / slope);
    p = next > lo && next < hi ? next : (lo + hi) / 2;
  }
  throw new Error('Compute market failed to clear');
}
