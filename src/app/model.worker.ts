import { loadDataset } from './data';
import { buildInputs } from '../model/inputs';
import { simulate } from '../model/engine';
import { scenarioKey, scenarioParams, summarize, type ModelReply, type ModelRequest, type Progress } from './scenario';

const dataReady = loadDataset();
const reply = (message: ModelReply | Progress) => self.postMessage(message);

self.onmessage = async ({ data }: MessageEvent<ModelRequest>) => {
  const key = scenarioKey(data.scenario);
  try {
    const dataset = await dataReady;
    const params = scenarioParams(data.scenario);
    const result = simulate(buildInputs(dataset, dataset.geo, params), params,
      data.full ? (year) => reply({ type: 'progress', key, year }) : undefined);
    const error = result.issues.find((issue) => issue.level === 'error');
    if (error) throw new Error(`${error.year} ${error.iso3 ?? ''} · ${error.message}`);
    if (data.full) reply({ type: 'result', key, result });
    else reply({ type: 'summary', key, summary: summarize(result) });
  } catch (error) {
    reply({ type: 'failed', key, message: (error as Error).message });
  }
};
