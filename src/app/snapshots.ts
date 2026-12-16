import type { CountryYear, ProjectionView, SimulationResult, WorldYear } from '../model/types';
import { FIRST_YEAR } from '../model/horizon';
import { scenarioKey, standard, sufficient, type Scenario, type Summary, type Overview, type Finance, type Sample, type DetailLevel } from './scenario';

/** The two capability settings × three standard paces have saved annual
 * accounts. Every other combination runs on the user's own device. */
export function publication(scenario: Scenario) {
  const ordinary = standard(scenario.pace);
  ordinary.toggles.earlyRobots = scenario.toggles.earlyRobots;
  if (scenarioKey(scenario) !== scenarioKey(ordinary)) return undefined;
  return scenario.pace + (scenario.toggles.earlyRobots ? '-early' : '');
}

export interface AnnualPage {
  year: number;
  records: Record<string, CountryYear>;
  world: WorldYear;
}
export interface Yearbook extends Omit<ProjectionView, 'world' | 'countries'> { initial: AnnualPage }
export function annualPage(result: SimulationResult, t: number): AnnualPage {
  return { year: result.years[t]!, records: Object.fromEntries(result.inputs.map((c) => [c.iso3, result.countries[c.iso3]![t]!])), world: result.world[t]! };
}
export function yearbook(result: SimulationResult): Yearbook {
  const { inputs, params, issues, years } = result;
  return { inputs, params, issues, years, initial: annualPage(result, 0) };
}

/** A snapshot can only serve years it actually contains. No interpolation
 * or display rounding enters the saved projections. */
export function makeView(book: Yearbook, pages: AnnualPage[]): ProjectionView {
  const { inputs, params, issues, years } = book;
  const world: Record<number, WorldYear> = {};
  const countries: Record<string, Record<number, CountryYear>> = {};
  for (const c of inputs) countries[c.iso3] = {};
  for (const page of [book.initial, ...pages]) {
    const t = page.year - FIRST_YEAR;
    if (years[t] !== page.year || page.world.year !== page.year || inputs.length !== Object.keys(page.records).length) {
      throw new Error('Incomplete projection page');
    }
    world[t] = page.world;
    for (const { iso3 } of inputs) {
      const row = page.records[iso3];
      if (row?.year !== page.year) throw new Error('Inconsistent projection dates or countries');
      countries[iso3]![t] = row;
    }
  }
  return { inputs, params, issues, years, world, countries };
}

const edition: string | undefined = import.meta.env?.VITE_PROJECTIONS;
export function hasPublication(s: Scenario) {
  return Boolean(edition && publication(s) && typeof DecompressionStream !== 'undefined');
}

async function read<T>(s: Scenario, file: string, signal?: AbortSignal): Promise<T> {
  const url = import.meta.env.BASE_URL + 'assets/projections-' + edition + '/' + publication(s) + '/' + file + '.json.gz';
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error('Projection unavailable');
  const bytes = new Uint8Array(await response.arrayBuffer());
  const payload = bytes[0] === 31 && bytes[1] === 139
    ? new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))) : new Response(bytes);
  const item: { edition: string; key: string; data: T } = await payload.json();
  if (item.edition !== edition || item.key !== scenarioKey(s)) throw new Error('Incompatible projection');
  return item.data;
}

interface SeriesFiles { summary: Overview; finance: Finance; robots: Summary['robots'] }

export function splitSummary(s: Summary): SeriesFiles {
  const { indicators, ubi, pop, markets, households, entry, rule, robots } = s;
  return { summary: { indicators, ubi, pop }, finance: { markets, households, entry, rule }, robots };
}

/** Published layers are additive and lossless. An upgrade reads only
 * missing layers. Keep the prior result usable until all files arrive. */
export async function loadSeries(level: DetailLevel, file: <K extends keyof SeriesFiles>(k: K) => Promise<SeriesFiles[K]>,
  prior?: Sample): Promise<Sample> {
  if (prior && sufficient(prior, level)) return prior;
  const [base, money, robots] = await Promise.all([
    prior ?? file('summary'),
    level === 'map' ? undefined : prior && prior.level !== 'map' ? prior : file('finance'),
    level === 'full' ? file('robots') : undefined,
  ]);
  if (!money) return { ...base, level: 'map' };
  const joined = { ...base, ...money };
  return robots ? { ...joined, level: 'full', robots } : { ...joined, level: 'finance' };
}

export const readSummary = (s: Scenario, signal: AbortSignal, level: DetailLevel, prior?: Sample) =>
  loadSeries(level, (name) => read(s, name, signal), prior);
export function selectedDates(year: number, from: number) {
  return from > FIRST_YEAR && from < year ? [year, from] : [year];
}

/** Reuse each fetch when dragging the timeline, returning to a date or
 * downloading the entire run. The browser never has to recalculate a
 * published year, including for cash-flow comparisons and CSV exports. */
export class Archive {
  private readonly pages = new Map<number, Promise<AnnualPage>>();

  constructor(readonly book: Yearbook, private readonly load: (year: number) => Promise<AnnualPage>,
    prefetched: AnnualPage[] = []) {
    this.pages.set(FIRST_YEAR, Promise.resolve(book.initial));
    for (const page of prefetched) this.pages.set(page.year, Promise.resolve(page));
  }

  private read(year: number): Promise<AnnualPage> {
    let page = this.pages.get(year);
    if (!page) {
      page = this.load(year).then((p) => {
        if (p.year !== year) throw new Error('Projection date unavailable');
        return p;
      });
      this.pages.set(year, page);
    }
    return page;
  }

  async view(year: number, from: number) {
    const pages = await Promise.all(selectedDates(year, from).map((date) => this.read(date)));
    return makeView(this.book, pages);
  }

  async complete(): Promise<SimulationResult> {
    const { years } = this.book;
    const pages: AnnualPage[] = [];
    // Bound in-flight requests so an export never monopolizes the server.
    let index = 0;
    const fetchNext = async () => {
      while (index < years.length) {
        const t = index++;
        pages[t] = await this.read(years[t]!);
      }
    };
    await Promise.all(Array.from({ length: 4 }, fetchNext));
    const view = makeView(this.book, pages);
    const world = pages.map((p) => p.world);
    const countries = Object.fromEntries(view.inputs.map(({ iso3 }) =>
      [iso3, pages.map((p) => p.records[iso3]!) ]));
    return { ...view, world, countries };
  }
}

export async function openArchive(s: Scenario, signal: AbortSignal, year: number, from: number) {
  const dates = selectedDates(year, from).filter((date) => date !== FIRST_YEAR);
  const load = (date: number) => read<AnnualPage>(s, String(date), signal);
  const [book, pages] = await Promise.all([read<Yearbook>(s, 'start', signal), Promise.all(dates.map(load))]);
  if (pages.some((p, i) => p.year !== dates[i])) throw new Error('Projection date unavailable');
  return new Archive(book, load, pages);
}
