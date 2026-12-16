import type { SimulationResult } from '../model/types';
import { otherRobots, trialStep, type Trial } from './robot-trial';
import { calculate, parallelism } from './worker-pool';
import { hasPublication, openArchive, readSummary } from './snapshots';
import { PACES, scenarioKey, standard, stepRun, sufficient, summarize, visibleResult, type ModelReply, type ModelRequest, type Run, type Scenario, type SnapshotReply, type Sample } from './scenario';

/** Only the visible run needs full accounts. Compute its comparisons in the background. */
export function planRuns(scenario: Scenario): ModelRequest[] {
  const ordinary = standard(scenario.pace);
  const runs: ModelRequest[] = [{ scenario, full: true }];
  if (scenarioKey(scenario) !== scenarioKey(ordinary)) runs.push({ scenario: ordinary, full: false });
  for (const pace of PACES) if (pace !== scenario.pace) runs.push({ scenario: { ...scenario, pace }, full: false });
  return runs;
}

function remember<T>(map: Map<string, T>, key: string, value: T, max: number) {
  map.delete(key);
  map.set(key, value);
  if (map.size > max) map.delete(map.keys().next().value!);
}

export class ModelRunner {
  run: Run = { phase: 'idle' };
  trial: Trial = { phase: 'idle' };
  private readonly cache = new Map<string, SimulationResult>();
  private readonly summaries = new Map<string, Sample>();
  private level: 'map' | 'finance' = 'map';
  private controller?: AbortController;
  readonly failed = new Set<string>();

  start(scenario: Scenario, onChange: () => void, year: number, from: number, local = false, level: 'map' | 'finance' = this.level): void {
    // Drop stale jobs as a unit. A queued reply cannot overwrite a more recent selection.
    this.controller?.abort();
    const { signal } = this.controller = new AbortController();
    this.level = !local && hasPublication(scenario) ? level : 'finance';
    this.failed.clear();
    this.trial = { phase: 'idle' };
    const key = scenarioKey(scenario);
    this.run = stepRun(this.run, { type: 'request', key });
    const cached = this.cache.get(key);
    if (cached) this.accept({ type: 'result', key, result: cached });
    onChange();
    const queue = planRuns(scenario).filter((r) => r.full ? !cached : !this.summary(r.scenario));
    if (!queue.length) return;
    // Serve all preset comparisons and all dates from the same edition.
    // On missing assets or old browsers the local calculation remains
    // self-contained. Changing scenarios aborts every pending read.
    if (!local && hasPublication(scenario)) {
      for (const { scenario: s, full } of queue) {
        const job = async () => {
          const key = scenarioKey(s);
          const sample = this.summary(s) ?? readSummary(s, signal, this.level, this.summaries.get(key));
          if (!full) return { type: 'summary' as const, key, summary: await sample };
          const [view, summary] = await Promise.all([
            openArchive(s, signal, year, from).then(async (archive) => ({ archive, result: await archive.view(year, from) })),
            sample,
          ]);
          return { type: 'snapshot' as const, key, ...view, summary };
        };
        void job().then((data) => {
          if (signal.aborted) return;
          this.accept(data);
          onChange();
        }, () => {
          if (!signal.aborted) this.start(scenario, onChange, year, from, true);
        });
      }
      return;
    }
    // Prefer a saved reference over a fourth local simulation. Queue the
    // fallback last so the network can finish before a worker needs it.
    const reference = (r: ModelRequest) => !local && !r.full && hasPublication(r.scenario);
    const ordered = [...queue.filter((r) => !reference(r)), ...queue.filter(reference)];
    for (const { scenario: s } of queue.filter(reference)) {
      void readSummary(s, signal, 'finance', this.summaries.get(scenarioKey(s))).then((summary) => {
        if (signal.aborted) return;
        this.accept({ type: 'summary', key: scenarioKey(s), summary });
        onChange();
      }, () => undefined);
    }
    const device = navigator as Navigator & { deviceMemory?: number };
    calculate(ordered, parallelism(device.hardwareConcurrency, device.deviceMemory), signal,
      (request) => Boolean(this.summary(request.scenario)), (data) => {
        if (signal.aborted) return;
        if (data.type === 'progress') this.run = stepRun(this.run, data);
        else this.accept(data);
        if (this.run.phase === 'failed') this.controller?.abort();
        onChange();
      });
  }

  /** Keep the existing annual pages when someone opens a financial
   * view. A later year selection can supersede this request as usual. */
  finance(s: Scenario, onChange: () => void, year: number, from: number) {
    if (this.level === 'finance') return;
    this.level = 'finance';
    const current = this.run, signal = this.controller?.signal;
    if (!signal || signal.aborted || (current.phase !== 'snapshot' && current.phase !== 'ready')) {
      this.start(s, onChange, year, from);
      return;
    }
    if (!hasPublication(s)) return;
    if (current.phase === 'snapshot' && !this.summary(s)) {
      this.run = stepRun(current, { type: 'request', key: current.key });
    }
    for (const { scenario, full } of planRuns(s)) {
      if (this.summary(scenario)) continue;
      const key = scenarioKey(scenario);
      void readSummary(scenario, signal, 'finance', this.summaries.get(key)).then((summary) => {
        if (signal.aborted) return;
        if (full && current.phase === 'snapshot') this.accept({ ...current, type: 'snapshot', summary });
        else this.accept({ type: 'summary', key, summary });
        onChange();
      }, () => { if (!signal.aborted) this.start(s, onChange, year, from, true); });
    }
  }

  /** An extra simulation is only needed if someone opens the comparison.
   * Reuse the default pace run when an early frontier is the only change. */
  compareRobots(scenario: Scenario, onChange: () => void, retry = false) {
    const signal = this.controller?.signal;
    if (!signal || signal.aborted || this.run.phase === 'idle' || this.run.key !== scenarioKey(scenario)) return;
    if (this.trial.phase !== 'idle' && !(retry && this.trial.phase === 'failed')) return;
    const opposite = otherRobots(scenario);
    const key = scenarioKey(opposite);
    this.trial = trialStep(this.trial, { type: 'request', key });
    // The pair is available only when both sides have their full series.
    // Retry an unavailable saved layer with a local summary calculation.
    const complete = async (target: Scenario) => {
      const id = scenarioKey(target);
      const prior = this.summaries.get(id);
      if (prior?.level === 'full') return prior;
      if (hasPublication(target)) {
        try {
          const saved = await readSummary(target, signal, 'full', prior);
          if (saved.level === 'full') return saved;
        } catch (reason) { if (signal.aborted) throw reason; }
      }
      return new Promise<Extract<Sample, { level: 'full' }>>((resolve, reject) => {
        signal.throwIfAborted();
        const abort = () => reject(signal.reason);
        signal.addEventListener('abort', abort, { once: true });
        calculate([{ scenario: target, full: false }], 1, signal, () => false, (data) => {
          if (data.type === 'progress') return;
          signal.removeEventListener('abort', abort);
          if (data.type === 'summary' && data.summary.level === 'full') resolve(data.summary);
          else reject(new Error(data.type === 'failed' ? data.message : 'Incomplete comparison.'));
        });
      });
    };
    void (async () => {
      try {
        const active = await complete(scenario);
        const summary = await complete(opposite);
        if (signal.aborted) return;
        remember(this.summaries, scenarioKey(scenario), active, 12);
        remember(this.summaries, key, summary, 12);
        this.trial = trialStep(this.trial, { type: 'summary', key, summary });
      } catch (e) {
        if (signal.aborted) return;
        this.trial = trialStep(this.trial, { type: 'failed', key, message: (e as Error).message });
      }
      onChange();
    })();
  }

  /** A late page for a skipped year must never replace a newer selection. */
  select(s: Scenario, year: number, from: number, onChange: () => void): void {
    const current = this.run;
    if (current.phase !== 'snapshot' && current.phase !== 'paging') return;
    if (visibleResult(current, year, from)) return;
    const { archive, key } = current;
    const pending = stepRun(current, { type: 'page', key, year, from });
    if (pending === current) return;
    this.run = pending;
    void archive.view(year, from).then((result) => {
      if (this.run !== pending) return;
      this.accept({ type: 'snapshot', key, result, archive, summary: this.summary(s)! });
      onChange();
    }, () => {
      if (this.run === pending) this.start(s, onChange, year, from, true);
    });
  }

  async forDownload() {
    const current = this.run;
    if (current.phase === 'ready') return current.result;
    if (current.phase !== 'snapshot') return;
    const { archive, key } = current;
    const result = await archive.complete();
    const active: Run = this.run;
    if ((active.phase !== 'snapshot' && active.phase !== 'paging') || archive !== active.archive) return;
    this.accept({ type: 'result', key, result });
    return result;
  }

  private accept(reply: ModelReply | SnapshotReply): void {
    this.run = stepRun(this.run, reply);
    if (reply.type === 'failed') {
      this.failed.add(reply.key);
      return;
    }
    if (reply.type === 'result') remember(this.cache, reply.key, reply.result, 2);
    const sample = reply.type === 'result' ? summarize(reply.result) : reply.summary;
    this.failed.delete(reply.key);
    const prior = this.summaries.get(reply.key);
    // Revisit old scenarios without letting later comparison requests
    // evict the series that backs the visible annual page.
    remember(this.summaries, reply.key, prior && sufficient(prior, sample.level) ? prior : sample, 12);
  }

  summary(s: Scenario) {
    const key = scenarioKey(s);
    const sample = this.summaries.get(key);
    if (!sample || !sufficient(sample, this.level)) return;
    remember(this.summaries, key, sample, 12);
    return sample;
  }
}
