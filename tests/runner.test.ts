import { describe, expect, it } from 'vitest';
import { makeParams, simulate } from '../src/model';
import { scenarioKey, standard, stepRun, type ModelRequest, type Run } from '../src/app/scenario';
import { calculate, parallelism } from '../src/app/worker-pool';
import { toyWorld } from './fixture';

const requests = ['base', 'fast', 'slow'].map((pace, i): ModelRequest => ({
  scenario: standard(pace as 'base' | 'fast' | 'slow'), full: !i,
}));

function pool(lanes: number, saved = false) {
  const events: string[] = [];
  const controller = new AbortController();
  const workers: Array<{
    run?: string; ended: boolean; postMessage(job: ModelRequest): void; terminate(): void;
    onmessage?: (event: unknown) => void; onerror?: (event: unknown) => void;
  }> = [];
  const open = () => {
    const index = workers.length;
    workers.push({
      postMessage({ scenario }) { this.run = scenarioKey(scenario); }, ended: false,
      terminate() { this.ended = true; },
    });
    return workers[index] as unknown as Worker;
  };
  calculate(requests, lanes, controller.signal, () => saved, (event) => events.push(event.type + ' ' + event.key), open);
  const reply = (n: number, type: string, key = workers[n]!.run) => workers[n]!.onmessage!({ data: { type, key } });
  return { workers, events, controller, reply };
}

describe('local projection scheduling', () => {
  it('respects device resources and never needs more than three jobs at once', () => {
    expect(parallelism(2, 8)).toBe(1);
    expect(parallelism(8, 2)).toBe(1);
    expect(parallelism(4, 4)).toBe(2);
    expect(parallelism(16, 8)).toBe(3);
    expect(parallelism(12)).toBe(2);
  });

  it('retains a worker through progress messages and ignores stale or cancelled replies', () => {
    const { workers, events, reply, controller } = pool(2);
    expect(workers.map((x) => x.run)).toEqual(['p=base', 'p=fast']);
    reply(0, 'progress');
    expect(workers[0]!.run).toBe('p=base');
    reply(1, 'summary');
    expect(workers[1]!.run).toBe('p=slow');
    reply(1, 'summary', 'p=fast');
    reply(0, 'result');
    expect(workers[0]!.ended).toBe(true);
    controller.abort();
    reply(1, 'summary');
    expect(events).toEqual(['progress p=base', 'summary p=fast', 'result p=base']);
    expect(workers.every((x) => x.ended)).toBe(true);
  });

  it('skips comparisons already in memory and closes a failed worker before recovering the queue', () => {
    const cached = pool(1, true);
    cached.reply(0, 'result');
    expect(cached.workers).toHaveLength(1);
    expect(cached.workers[0]!.ended).toBe(true);
    const { workers, reply, events } = pool(1);
    reply(0, 'result');
    workers[0]!.onerror!({});
    expect(workers[0]!.ended).toBe(true);
    reply(1, 'summary');
    expect(events).toEqual(['result p=base', 'failed p=fast', 'summary p=slow']);
  });

  it('reports real completed years in order and cannot move progress backwards or overwrite a result', () => {
    const years: number[] = [];
    const result = simulate(toyWorld(), makeParams('base', {}, { endYear: 2030 }), (year) => years.push(year));
    expect(years).toEqual(result.years);
    const key = 'p=base';
    const initial: Run = { phase: 'running', key };
    const progress = { type: 'progress' as const, key, year: 2029 };
    const active = stepRun(initial, progress);
    expect(active).toEqual({ phase: 'running', key, completed: 2029 });
    for (const year of [2025, 2028, 2029, 2155, NaN]) expect(stepRun(active, { ...progress, year })).toBe(active);
    expect(stepRun(active, { ...progress, year: 2030, key: 'p=fast' })).toBe(active);
    const done = stepRun(active, { type: 'result', key, result });
    expect(stepRun(done, { ...progress, year: 2030 })).toBe(done);
  });
});
