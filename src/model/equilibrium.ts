/** Safeguarded Anderson mixing for prices, saving, purchasing power,
 * investment finance and cross-border transfers. Repeated damped updates
 * alone can stall when a household's extra income feeds back to its own
 * region through a common budget. All steps are numerical. Final accounts
 * still have to clear with the unmodified residual test. */
interface Sample { point: Float64Array; delta: Float64Array }
type Mode =
  | { phase: 'starting' }
  | { phase: 'damped'; history: Sample[] }
  | { phase: 'backtracking'; fraction: number }
  | { phase: 'accelerated'; history: Sample[]; previousError: number; fallback: Float64Array };

/** Only this economic feasibility check is recoverable. A data or coding
 * error should be reported at the trial that produced it. */
export class InfeasibleTrial extends RangeError {}

const relaxation = 0.75;
const historySize = 4;
const dot = (a: Float64Array, b: Float64Array) => {
  let total = 0;
  for (let i = 0; i < a.length; i++) total += a[i]! * b[i]!;
  return total;
};

/** Orthogonalize recent changes in the market residual and carry out
 * the same column operations on changes in the relaxed updates. This
 * avoids normal equations or a poorly conditioned matrix inverse. */
function accelerate(history: Sample[], fallback: Float64Array) {
  const last = history.at(-1)!;
  const basis: { u: Float64Array; v: Float64Array }[] = [];
  const result = fallback.slice();
  for (let j = history.length - 2; j >= 0; j--) {
    const a = history[j]!, b = history[j + 1]!;
    const u = new Float64Array(result.length), v = new Float64Array(result.length);
    for (let i = 0; i < result.length; i++) {
      u[i] = b.delta[i]! - a.delta[i]!;
      v[i] = b.point[i]! - a.point[i]! + relaxation * u[i]!;
    }
    const original = dot(u, u);
    for (const q of basis) {
      const along = dot(u, q.u);
      for (let i = 0; i < result.length; i++) {
        u[i] = u[i]! - along * q.u[i]!;
        v[i] = v[i]! - along * q.v[i]!;
      }
    }
    const squared = dot(u, u);
    if (squared <= original * 1e-12) continue;
    const norm = Math.sqrt(squared);
    const coefficient = dot(u, last.delta) / norm;
    for (let i = 0; i < result.length; i++) {
      u[i] = u[i]! / norm;
      v[i] = v[i]! / norm;
      result[i] = result[i]! - coefficient * v[i]!;
    }
    basis.push({ u, v });
  }
  return result;
}

export class MarketSolver {
  private mode: Mode = { phase: 'starting' };
  get phase() { return this.mode.phase; }

  /** Revert a trial that crossed an infeasible consumption boundary. */
  recover(): Float64Array | undefined {
    if (this.mode.phase !== 'accelerated') return;
    const { fallback } = this.mode;
    this.mode = { phase: 'starting' };
    return fallback;
  }

  /** Transfers are based on the previous trial's tax receipts. After a
   * commodity price shock the first proposed payment can exceed a donor's
   * entire new income, even without acceleration. Backtrack along the
   * complete vector, preserving matched transfers and order volumes. */
  step<T>(point: Float64Array, delta: Float64Array, error: number, evaluate: (v: Float64Array) => T): T {
    let trial = this.next(point, delta, error);
    for (;;) {
      try {
        const value = evaluate(trial);
        if (this.mode.phase === 'backtracking') this.mode = { phase: 'starting' };
        return value;
      } catch (reason) {
        if (!(reason instanceof InfeasibleTrial)) throw reason;
        const fallback = this.recover();
        if (fallback) {
          trial = fallback;
          continue;
        }
        const fraction = this.mode.phase === 'backtracking' ? this.mode.fraction / 2 : 0.5;
        if (fraction < 2 ** -32) throw reason;
        this.mode = { phase: 'backtracking', fraction };
        trial = trial.map((x, i) => point[i]! + (x - point[i]!) / 2);
      }
    }
  }

  next(point: Float64Array, delta: Float64Array, error: number) {
    if (point.length !== delta.length || !Number.isFinite(error)) throw new RangeError('Invalid market update');
    const mode = this.mode;
    if (mode.phase === 'accelerated' && error > mode.previousError * 1.5) {
      this.mode = { phase: 'starting' };
      return mode.fallback;
    }
    const history = mode.phase === 'starting' || mode.phase === 'backtracking' ? [] : mode.history;
    history.push({ point, delta });
    if (history.length > historySize + 1) history.shift();
    const fallback = new Float64Array(point.length);
    for (let i = 0; i < point.length; i++) fallback[i] = point[i]! + relaxation * delta[i]!;
    if (history.length < 2) {
      this.mode = { phase: 'damped', history };
      return fallback;
    }
    const candidate = accelerate(history, fallback);
    // Keep an extrapolation in the neighborhood of the last valid
    // prices. Reject the entire vector so pooled transfers stay paired.
    for (let i = 0; i < point.length; i++) {
      const step = Math.abs(candidate[i]! - point[i]!);
      if (!Number.isFinite(step) || step > Math.max(0.5, 2 * error, 2 * Math.abs(delta[i]!))) {
        this.mode = { phase: 'damped', history: history.slice(-1) };
        return fallback;
      }
    }
    this.mode = { phase: 'accelerated', history, previousError: error, fallback };
    return candidate;
  }
}
