import { ENTRY_PERCENT } from '../data/listings';

/** Extra share count at the closing price for companies joining the
 * public market. Separate from new shares sold to finance investment. */
export const LISTING_BASES = ['investment', 'profits', 'steady'] as const;
export type ListingBasis = typeof LISTING_BASES[number];
export type ListingRule = { listingBasis: ListingBasis; entrantShare: number };
export const isListingBasis = (value: string | null): value is ListingBasis => LISTING_BASES.some((basis) => basis === value);

export function defaultShare(basis: ListingBasis) {
  return basis === 'profits' ? 50 : ENTRY_PERCENT;
}

export function expansionSignal(investment: number, wear: number, operating: number, pending: number) {
  return Math.log1p(Math.max(0, investment - wear) / (operating + pending));
}

export function newListings(
  basis: ListingBasis, sensitivity: number, signal: number, earlierPeak: number, peak: number, steady: number,
) {
  switch (basis) {
    // At 25%, a 1% expansion in operating assets and unfinished work
    // implies about 0.25% more value from firms entering the basket.
    case 'investment': return Math.expm1(sensitivity * signal);
    case 'steady': return Math.expm1(steady);
    case 'profits': {
      const outsiders = sensitivity * (peak - earlierPeak) / peak;
      return outsiders / (1 - outsiders);
    }
  }
}
