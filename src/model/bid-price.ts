/** Solve a decreasing excess-demand curve for a positive price. Used
 * when a single quote requires clearing all the underlying power markets.
 * Secants in log prices handle very different bid scales. Keep a bracket
 * even if the limiting buyer changes or the supply curve is nearly flat. */
export function bidPrice(excess: (price: number) => number, guess: number, scale: number) {
  if (!(guess > 0) || !Number.isFinite(guess)) throw new RangeError('Price search requires a positive starting value');
  const tolerance = 1e-12 * scale;
  let left = Math.log(guess), right = left;
  let high = excess(guess), low = high;
  if (Math.abs(high) <= tolerance) return guess;
  let step = Math.LN2;
  while (low > 0 || high < 0) {
    if (low > 0) {
      left = right;
      high = low;
      right += step;
      if (!Number.isFinite(Math.exp(right))) throw new RangeError('Demand exceeds supply at every finite price');
      low = excess(Math.exp(right));
    } else {
      right = left;
      low = high;
      left -= step;
      if (Math.exp(left) === 0) throw new RangeError('Supply exceeds demand at every positive price');
      high = excess(Math.exp(left));
    }
    step *= 2;
  }
  for (let k = 0; k < 180; k++) {
    if (Math.abs(high) <= tolerance) return Math.exp(left);
    if (Math.abs(low) <= tolerance) return Math.exp(right);
    if (right - left <= 1e-12) break;
    // Force progress on flat portions and at kinks. Away from the root
    // both sides shrink, even when successive secants hit the same end.
    const share = k % 3 === 2 ? 0.5 : high / (high - low);
    const mid = left + (right - left) * share;
    const value = excess(Math.exp(mid));
    if (value > 0) {
      left = mid;
      high = value;
    } else {
      right = mid;
      low = value;
    }
  }
  return Math.exp((left + right) / 2);
}
