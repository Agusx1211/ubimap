import history from '../../data/benchmarks/swings.json';
import { monthAt } from '../model/swings';

export const swings = history;

export function checkSwings() {
  const { from, to, deviations, annualReal, worstDrop } = swings;
  if (from !== 200803 || to !== 202512 || monthAt(from, deviations.length) !== to ||
    !deviations.every(Number.isFinite) || Math.abs(deviations.reduce((a, b) => a + b, 0)) > 1e-9 ||
    !Number.isFinite(annualReal) || annualReal <= -1) throw new Error('Invalid real monthly return sample');
  const monthly = Math.log1p(annualReal) / 12;
  let x = 1, high = 1, peak = from, loss = 0, start = from, end = from;
  deviations.forEach((v, j) => {
    x *= Math.exp(v + monthly);
    const date = monthAt(from, j + 1);
    if (x > high) { high = x; peak = date; }
    if (1 - x / high > loss) { loss = 1 - x / high; start = peak; end = date; }
  });
  if (worstDrop.from !== start || worstDrop.to !== end || Math.abs(loss - worstDrop.loss) > 1e-9) {
    throw new Error('Monthly returns disagree with the observed peak and trough');
  }
}

