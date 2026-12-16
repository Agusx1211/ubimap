import { describe, expect, it } from 'vitest';
import { makeParams, simulate } from '../src/model';
import { readScenario, scenarioKey, standard, stepRun, summarize, visibleResult, type Run } from '../src/app/scenario';
import { Archive, annualPage, loadSeries, makeView, publication, splitSummary, yearbook } from '../src/app/snapshots';
import { scenarioCsv } from '../src/app/export';
import { planRuns } from '../src/app/runner';
import { toyWorld } from './fixture';

const original = simulate(toyWorld(), makeParams('base', {}, { endYear: 2032 }));
const json = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const book = json(yearbook(original));
const restore = (date: number) => json(annualPage(original, date - 2026));
const base = standard('base');

describe('published and local projections', () => {
  it('only uses a matching edition for a supported preset', () => {
    const test = (query: string) => publication(readScenario(new URLSearchParams(query)));
    expect(test('')).toBe('base');
    expect(test('p=slow&t=earlyRobots')).toBe('slow-early');
    expect(test('p=fast&t=earlyRobots')).toBe('fast-early');
    for (const change of ['ore=20', 't=aiPremium', 't=earlyRobots,fusion', 'hours=20']) expect(test(change)).toBeUndefined();
    const planned = planRuns(readScenario(new URLSearchParams('p=fast&t=fusion')));
    expect(planned.map((x) => [scenarioKey(x.scenario), x.full])).toEqual([
      ['p=fast&t=fusion', true], ['p=fast', false], ['p=slow&t=fusion', false], ['p=base&t=fusion', false],
    ]);
  });

  it('loads the map without financial histories and adds those exactly once, without loss', async () => {
    const s = summarize(original);
    const files = splitSummary(s);
    const calls: string[] = [];
    const read = async <K extends keyof typeof files>(key: K) => {
      calls.push(key);
      return json(files[key]);
    };
    const first = await loadSeries('map', read);
    expect(first.level).toBe('map');
    expect(first.ubi).toEqual(s.ubi);
    expect('markets' in first).toBe(false);
    expect(calls).toEqual(['summary']);
    const second = await loadSeries('finance', read, first);
    expect(second.level).toBe('finance');
    expect('robots' in second).toBe(false);
    expect(calls).toEqual(['summary', 'finance']);
    const all = await loadSeries('full', read, second);
    expect(all).toEqual(json(s));
    expect(await loadSeries('map', read, all)).toBe(all);
    expect(await loadSeries('full', read, all)).toBe(all);
    expect(calls).toEqual(['summary', 'finance', 'robots']);
  });

  it('shares in-flight dates and reconstructs the exact financial, household and shipping accounts', async () => {
    const reads: number[] = [];
    const archive = new Archive(book, async (date) => {
      reads.push(date);
      return restore(date);
    });
    const [later, first] = await Promise.all([archive.view(2032, 2029), archive.view(2029, 2026)]);
    expect(later.world[3]).toBe(first.world[3]);
    expect(later.world[1]).toBeUndefined();
    expect(later.countries.BBB![6]!.stock).toEqual(original.countries.BBB![6]!.stock);
    const all = await archive.complete();
    expect(reads.sort()).toEqual(original.years.slice(1));
    expect(all).toEqual(json(original));
    expect(scenarioCsv(all, base)).toBe(scenarioCsv(original, base));
    expect(summarize(all)).toEqual(summarize(original));
  });

  it('rejects mixed dates, missing or reassigned countries and a wrong page from a cache', async () => {
    const page = restore(2030);
    page.records.AAA!.year = 2032;
    expect(() => makeView(book, [page])).toThrow(/dates/);
    delete page.records.AAA;
    expect(() => makeView(book, [page])).toThrow(/Incomplete/);
    page.records.EEE = restore(2030).records.AAA!;
    expect(() => makeView(book, [page])).toThrow(/countries/);
    const archive = new Archive(book, async () => restore(2028));
    await expect(archive.view(2029, 2026)).rejects.toThrow(/date/);
  });

  it('ignores stale worker jobs and late responses while seeking, exporting or switching assumptions', async () => {
    const archive = new Archive(book, async (y) => restore(y));
    const key = scenarioKey(base);
    const summary = summarize(original);
    const job = stepRun({ phase: 'idle' }, { type: 'request', key });
    const event = { type: 'snapshot' as const, key, archive, summary, result: await archive.view(2028, 2026) };
    const first = stepRun(job, event);
    expect(visibleResult(first, 2028, 2026)).toBe(event.result);
    expect(visibleResult(first, 2028, 2027)).toBeUndefined();
    const request = { type: 'page' as const, key, year: 2032, from: 2029 };
    const paging = stepRun(first, request);
    expect(paging.phase).toBe('paging');
    expect(stepRun(paging, request)).toBe(paging);
    expect(stepRun(paging, event)).toBe(paging);
    const done = stepRun(paging, { type: 'result', key, result: original });
    expect(visibleResult(done, 2031, 2027)).toBe(original);
    expect(stepRun(done, event)).toBe(done);
    const next: Run = stepRun(paging, { type: 'request', key: 'p=fast' });
    expect(stepRun(next, event)).toBe(next);
    expect(stepRun(next, { type: 'failed', key, message: 'late' })).toBe(next);
    expect(stepRun(next, { type: 'failed', key: 'p=fast', message: 'missing' }).phase).toBe('failed');
  });
});
