import { storageOverbuild, type powerMarket } from './energy';
import { meter, type Contract } from './interconnect';
import type { Params } from './params';
import { calendarMean } from './solar';
import type { CountryInput } from './types';

export interface SolarDispatch {
  /** Direct and line-delivered TWh on top of the battery-backed block. */
  direct: number;
  /** Wind above the common daily delivery, with or without a battery. */
  windDay: number;
  windNight: number;
  windPotential: number;
  remote: number;
  imported: number;
  /** Usable daylight before clipping to local load, at the buyer. */
  potential: number;
  /** Surplus left at the generator by the line's MW rating, after line losses. */
  congestion: number;
  /** Supplied fraction of all desired load, by typical month and at night. */
  monthly: number[];
  night: number;
  /** Fraction of annual demand left unserved in the darkest hours. */
  nightUnservedTwh: number;
  /** Demand and priority shortfalls by day and night, in TWh per year. */
  priorityDay: number;
  priorityNight: number;
}

type Market = ReturnType<typeof powerMarket>;
type Dispatch = ReturnType<Market['dispatch']>;
interface Slice { weight: number; clean: number }
const monthShare = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].map((x) => x / 365);
const uniform = monthShare.map(() => 1);
const ratio = (x: number) => Math.min(1, Math.max(0, x));

/** All time blocks are specified at annual rates in TWh/year. A very
 * sunny afternoon can displace fuel or run extra hours, never satisfy
 * an evening load after the daily battery charge has been used up. */
export function seasonalSupply(
  market: Market, buyers: CountryInput[], buyer: number, circuits: Contract[],
  directSolar: number, firm: number, coverage: number, thermal: number, p: Params,
  wind?: { day: number[]; night: number[] },
) {
  const night = p.storage.hours / 24;
  const day = 1 - night;
  const rawPerFirm = storageOverbuild(p);
  const local = buyers[buyer]!.solarSites?.seasonal ?? uniform;
  // The fraction backed by live batteries runs at a steady rate, with
  // charging losses already included. All other PV can sell in daylight.
  const sunny = (profile: number, k: number) => (profile - coverage) * k * rawPerFirm / day;
  const extra = local.map((s) => sunny(s, directSolar));
  const links = circuits.map(({ route, delivered }) => {
    const source = buyers[route.host]!.solarSites?.seasonal ?? uniform;
    const spare = delivered * (1 / p.energyImport.utilization - coverage);
    const daylight = source.map((s, m) => {
      const rate = Math.min(spare, sunny(s, delivered));
      extra[m]! += rate;
      return rate;
    });
    const congestion = (calendarMean(source) - coverage) * rawPerFirm * delivered - day * calendarMean(daylight);
    return { route, daylight, congestion };
  });

  const additional = Math.max(0, market.wanted - firm);
  const slices: Slice[] = [];
  let windDay = 0, windNight = 0;
  // Daylight and overnight power are independent loads each month.
  // Sun and wind share any spare daylight demand in proportion to output.
  const active = extra.map((sun, i) => {
    const weight = day * monthShare[i]!;
    const gust = wind?.day[i] ?? 0;
    const rate = sun + gust;
    slices.push({ weight, clean: firm + Math.min(additional, rate) });
    const usage = rate > 0 ? weight * Math.min(1, additional / rate) : 0;
    windDay += gust * usage;
    return usage;
  });
  for (let i = 0; i < 12; i++) {
    const weight = night * monthShare[i]!;
    const gust = Math.min(additional, wind?.night[i] ?? 0);
    slices.push({ weight, clean: firm + gust });
    windNight += gust * weight;
  }
  const windPotential = wind ? day * calendarMean(wind.day) + night * calendarMean(wind.night) : 0;
  const harvest = (rates: number[]) => rates.reduce((s, x, m) => s + x * active[m]!, 0);
  const sales = new Map<number, number>();
  let remote = 0, imported = 0, congestion = 0;
  for (const link of links) {
    const amount = harvest(link.daylight);
    sales.set(meter(link.route), amount);
    if (link.route.domestic) remote += amount;
    else imported += amount;
    congestion += Math.max(0, link.congestion);
  }
  const direct = harvest(local.map((s) => sunny(s, directSolar)));
  const potential = day * calendarMean(extra);

  const forLoad = (level: number) =>
    slices.reduce((sum, s) => sum + s.weight * Math.min(thermal, Math.max(0, level - s.clean)), 0);
  const fuel = forLoad(market.wanted), priority = forLoad(market.firm);
  const schedule = (allocated: number) => {
    if (allocated > fuel + 1e-8 * Math.max(1, fuel)) throw new RangeError('Fuel exceeds dispatchable demand');
    // Use scarce fuel to bring the least supplied blocks up first.
    // The fossil fleet has a power limit in each block and one annual fuel budget.
    let low = Math.min(firm, market.wanted), high = market.wanted;
    if (allocated <= 0) high = low;
    else if (allocated < fuel) {
      for (let j = 0; j < 48; j++) {
        const mid = 0.5 * (low + high);
        if (forLoad(mid) > allocated) high = mid;
        else low = mid;
      }
    }
    // Coal, gas and oil are committed once. Repeating an auction can
    // reallocate the resulting power without drawing a second unit of fuel.
    const blocks: { capacity: number; weight: number; flexible: boolean }[] = [];
    const periods = slices.map((s) => {
      const capacity = Math.min(market.wanted, Math.max(s.clean, Math.min(high, s.clean + thermal)));
      let index = blocks.findIndex((b) => b.capacity === capacity);
      if (index < 0) index = blocks.push({ capacity, weight: 0, flexible: capacity > market.firm && capacity < market.wanted }) - 1;
      blocks[index]!.weight += s.weight;
      return index;
    });
    const bid = (multiple: number) => blocks.map((b) => market.dispatch(b.capacity, multiple));
    return { blocks, periods, bid };
  };
  const settle = ({ blocks, periods, bid }: ReturnType<typeof schedule>, multiple: number) => {
    const allocated = bid(multiple);
    const served = periods.map((i) => allocated[i]!);
    const first = served.reduce((a, b) => a.unserved > b.unserved ? a : b);
    function block(start: number, f: (x: Dispatch) => number) {
      let total = 0;
      for (let m = 0; m < 12; m++) total += monthShare[m]! * f(served[start + m]!);
      return total;
    }
    const fraction = (q: Dispatch) => market.wanted > 0 ? ratio(q.total / market.wanted) : 1;
    const season: SolarDispatch = {
      direct, remote, imported, congestion, potential, windDay, windNight, windPotential,
      monthly: monthShare.map((_, m) => day * fraction(served[m]!) + night * fraction(served[12 + m]!)),
      night: block(12, fraction), nightUnservedTwh: night * block(12, (x) => x.unserved),
      priorityDay: day * block(0, (x) => x.shortfall), priorityNight: night * block(12, (x) => x.shortfall),
    };
    if (blocks.length === 1) return { ...first, season };
    const average = (f: (x: Dispatch) => number) => day * block(0, f) + night * block(12, f);
    const demand = { ...first.demand }, powered = { ...first.powered };
    for (const k of Object.keys(demand) as (keyof typeof demand)[]) demand[k] = average((x) => x.demand[k]);
    for (const k of Object.keys(powered) as (keyof typeof powered)[]) powered[k] = ratio(average((x) => x.powered[k]));
    // First is the least supplied block, so its regime records the
    // worst shortage. Metered flows and operating hours use the whole year.
    return {
      ...first, season, demand, powered, industry: ratio(average((x) => x.industry)),
      utilisation: ratio(average((x) => x.utilisation)), total: average((x) => x.total),
      shortfall: average((x) => x.shortfall), unserved: average((x) => x.unserved),
    };
  };
  const dispatch = (allocated: number, multiple = 1) => settle(schedule(allocated), multiple);
  return { fuel, priority, sales, dispatch, schedule, settle, additional: direct + remote + imported + windDay + windNight };
}
