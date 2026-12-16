import calibration from '../../data/benchmarks/credit.json';

export function checkCredit() {
  const { fitted, persistence, data } = calibration;
  if (data.length !== 53 || data.some(({ year, treasury, spread }, t) => year !== 1973 + t ||
    !Number.isFinite(treasury) || !Number.isFinite(spread) || !(spread >= 0))) {
    throw new Error('Expected consecutive Treasury yields and corporate spreads from 1973 through 2025');
  }
  for (const k of ['treasury', 'spread'] as const) {
    if (!(persistence[k] >= 0 && persistence[k] < 1 && Number.isFinite(fitted[k]))) {
      throw new Error('Invalid credit response or persistence');
    }
  }
}

export const bondRates = new Map(calibration.data.map((r) => [r.year, r]));
export const sensitivity = calibration.fitted;
export const persistence = calibration.persistence;
