import calibration from '../../data/benchmarks/listings.json';

export const listingEvidence = calibration;
export const ENTRY_PERCENT = Math.round(100 * calibration.full.investment);
export const STEADY_ENTRY = calibration.full.steady;

export function checkListings() {
  const { before2000, training, later, full, tests } = calibration;
  if (before2000.to !== 1999 || training.to !== 2004 || later.from !== 2005 || full.from !== 1980 || full.to !== 2025 ||
      full.deals !== 9345 || full.deals !== training.deals + later.deals ||
      [before2000, training, later, full].some((x) => !(x.investment > 0 && x.investment < x.gross &&
        x.gross <= 1 && x.steady > 0 && x.steady < 1 && x.profits > 0 && x.profits < 1)) ||
      tests.length !== 3 || tests.some((x, i) => x.years !== [1, 5, 10][i] || x.count !== later.to - later.from + 2 - x.years ||
        ![x.investment, x.profits, x.original, x.steady].every((v) => Number.isFinite(v) && v >= 0))) {
    throw new Error('Invalid US IPO calibration or test periods');
  }
}
