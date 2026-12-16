import type { EquityRecord } from './market';
import { expansionSignal, newListings } from '../model/listings';

export interface ListingRecord {
  year: number; deals: number; market: number; value: number; proceeds: number;
}

/** Value at the first public close less offer proceeds, relative to the
 * preceding December's listed capitalization. This is a market proxy.
 * The sources do not identify value previously accessible to a fund. */
export function listingAudit(records: ListingRecord[], history: EquityRecord[]) {
  const earnings = (x: EquityRecord) => (x.saving + x.paid) / x.cpi;
  const accounts = new Map(history.map(x => [x.year, x]));
  let peak = 0;
  const peaks = new Map(history.map(x => [x.year, peak = Math.max(peak, earnings(x))]));
  const series = records.map((r, i) => {
    const prev = accounts.get(r.year - 1);
    if (!prev || !peaks.has(r.year) || (i > 0 && records[i - 1]!.year !== r.year - 1) ||
        !(r.deals > 0 && r.market > 0 && r.value > r.proceeds && r.proceeds >= 0)) {
      throw new RangeError('Check annual listing and corporate accounts for ' + r.year);
    }
    return {
      year: r.year, deals: r.deals,
      net: Math.log1p((r.value - r.proceeds) / r.market), gross: Math.log1p(r.value / r.market),
      earlier: peaks.get(prev.year)!, peak: peaks.get(r.year)!,
      signal: expansionSignal(prev.investment, prev.depreciation, prev.operating, 0),
    };
  });
  type Window = typeof series;
  const sum = (rows: Window, read: (x: Window[number]) => number) => rows.reduce((s, x) => s + read(x), 0);
  const cumulative = (r: Window[number], share: number) =>
    Math.log1p(newListings('profits', share, r.signal, r.earlier, r.peak, 0));
  const fit = (rows: Window) => {
    const value = sum(rows, x => x.net), scale = sum(rows, x => x.signal);
    // Compare the same cumulative entry for the two theories of its
    // timing. In each case calibrate only on the fitting period.
    let low = 0, high = 1;
    for (let k = 0; k < 48; k++) {
      const mid = (low + high) / 2;
      if (sum(rows, x => cumulative(x, mid)) < value) low = mid;
      else high = mid;
    }
    return {
      from: rows[0]!.year, to: rows.at(-1)!.year, deals: sum(rows, x => x.deals),
      investment: value / scale, gross: sum(rows, x => x.gross) / scale,
      profits: (low + high) / 2, steady: value / rows.length,
    };
  };
  const training = fit(series.filter(x => x.year <= 2004));
  const after = series.filter(x => x.year > training.to);
  const tests = [1, 5, 10].map(years => {
    const windows = after.slice(years - 1).map((_, i) => after.slice(i, i + years));
    // Error in log points of extra market value, not stock returns.
    const loss = (read: (x: Window[number]) => number) =>
      100 * windows.reduce((s, w) => s + Math.abs(sum(w, x => read(x) - x.net)), 0) / windows.length;
    return {
      years, count: windows.length, investment: loss(x => x.signal * training.investment),
      steady: loss(() => training.steady), profits: loss(x => cumulative(x, training.profits)),
      original: loss(x => cumulative(x, 0.5)),
    };
  });
  const before2000 = fit(series.filter(x => x.year < 2000));
  return { before2000, training, later: fit(after), full: fit(series), tests };
}
