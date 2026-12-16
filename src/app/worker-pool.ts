import { scenarioKey, type ModelRequest, type ModelReply, type Progress } from './scenario';

/** Smaller devices do one simulation at a time. A desktop can handle
 * the visible result and the two alternative paces together. */
export function parallelism(cores: number, memory?: number) {
  if (cores < 4 || (memory !== undefined && memory < 4)) return 1;
  return cores >= 6 && (memory ?? 0) >= 8 ? 3 : 2;
}

type Slot = { phase: 'available' } | { phase: 'calculating'; key: string } | { phase: 'closed' };

export function calculate(
  requests: ModelRequest[], limit: number, signal: AbortSignal,
  haveSummary: (request: ModelRequest) => boolean, accept: (result: ModelReply | Progress) => void,
  open = () => new Worker(new URL('./model.worker.ts', import.meta.url), { type: 'module' }),
) {
  const queue = [...requests];
  function lane() {
    const worker = open();
    let state: Slot = { phase: 'available' };
    const close = () => {
      if (state.phase === 'closed') return;
      state = { phase: 'closed' };
      signal.removeEventListener('abort', close);
      worker.terminate();
    };
    signal.addEventListener('abort', close);
    const next = () => {
      if (state.phase !== 'available') return;
      while (queue.length && !queue[0]!.full && haveSummary(queue[0]!)) queue.shift();
      const request = queue.shift();
      if (!request) return close();
      state = { phase: 'calculating', key: scenarioKey(request.scenario) };
      worker.postMessage(request);
    };
    worker.onmessage = ({ data }: MessageEvent<ModelReply | Progress>) => {
      if (state.phase !== 'calculating' || data.key !== state.key) return;
      if (data.type === 'progress') return accept(data);
      state = { phase: 'available' };
      accept(data);
      next();
    };
    worker.onerror = (error) => {
      if (state.phase !== 'calculating') return;
      const key = state.key;
      close();
      accept({ type: 'failed', key, message: error.message || 'Could not load the simulation.' });
      if (!signal.aborted && queue.length) lane();
    };
    next();
  }
  for (let i = 0; i < limit && queue.length && !signal.aborted; i++) lane();
}
