import { ENTRY_PERCENT, listingEvidence, STEADY_ENTRY } from '../data/listings';
import recovery from '../../data/benchmarks/market-tests.json';
import type { ListingRule } from '../model/listings';
import type { EntryLedger } from '../model/entry-path';
import { entryComparison } from './entry-report';
import type { View } from './panel';
import { money, pct } from './format';
import { amount, facts, fold, note } from './panel-parts';

const pace = pct(Math.expm1(STEADY_ENTRY), 2);
export function ruleLabel(r: ListingRule) {
  switch (r.listingBasis) {
    case 'profits': return pct(r.entrantShare) + ' of record gains';
    case 'investment': return pct(r.entrantShare / 100, 2) + ' per 1% expansion';
    case 'steady': return pace + ' a year';
  }
}

export function entryPanel(book: EntryLedger, view: View) {
  const { t, selected, metric } = view;
  const paths = entryComparison(book, selected, view);
  const reference = paths.find((p) => p.selected)!.positions[t]!;
  const account = metric === 'return' && reference.principal > 0;
  const values = paths.map((p) => account ? p.positions[t]!.reinvested : p.fund.etf[t]!);
  const top = Math.max(...values), low = Math.min(...values);
  const range = money(low) === money(top) ? 'Compare assumptions' : money(low) + ' – ' + money(top) + (account ? '' : ' / share');
  const prompt = `<button id="open-ownership" type="button" class="entry-note">
    <span>Who owns new growth?</span><b>${range} →</b></button>`;
  const name = { investment: 'After investment', profits: 'At profit records', steady: 'Historical pace' };
  const rows = paths.map(({ rule, selected, fund, positions }, j) => {
    const v = positions[t]!;
    const quote = fund.etf[t]!;
    const price = quote >= 10_000 ? money(quote) : quote.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
    const main = account ? amount(v.reinvested) : price;
    const second = account ? price + ' / share' : v.principal ? amount(v.reinvested) + ' reinvested' : '';
    const action = selected ? '<strong>In use</strong>' :
      `<button type="button" class="entry-run" data-entry-rule="${rule.listingBasis}" aria-label="Rerun with ${name[rule.listingBasis].toLowerCase()} · ${ruleLabel(rule)}">Rerun →</button>`;
    return `<div class="entry-option${selected ? ' chosen' : ''}">
      <div><b>${name[rule.listingBasis]}</b><b>${main}</b></div>
      <div><span>${ruleLabel(rule)}</span><span>${second}</span></div>
      <div><i aria-hidden="true"><i style="width:${100 * values[j]! / top}%"></i></i>${action}</div></div>`;
  }).join('');
  const tests = listingEvidence.tests.find((x) => x.years === 5)!;
  const miss = recovery.full[0]!.all;
  const body = note('A fund that already owns a winner gets the gain. If the winner is private, the fund must buy in at the new price. That can leave two investors with very different balances in the same economy.') +
    `<h4>${reference.year} · ${account ? 'With dividends reinvested' : 'Real price per share'}</h4>` + rows +
    note('This comparison holds profits, investment and country weights fixed. Rerun changes ownership throughout the economy. Overseas earnings, funding and the final balance can then change too.') +
    '<button type="button" class="inline-action" id="download-entry">Save all years ↓</button> <button type="button" class="inline-action" data-market-settings>Adjust the rules →</button>' +
    '<h4>How much goes to new owners?</h4>' +
    note(`The first rule uses last year’s investment after wear. A 1% expansion brings in about ${(ENTRY_PERCENT / 100).toFixed(2)}% of privately owned value at the default setting. The second gives outsiders a share of each new profit record. The third adds ${pace} every year.`) +
    note('All three keep the money firms raise for new investment separate. Each uses your purchase date, deposits and fund fee. These examples carry no probabilities.') +
    '<h4>Which matched US listings better?</h4>' +
    note('We measured new companies at their first closing price, less offer proceeds, relative to the market at the previous year-end. A US sample covers 9,345 listings from 1980 to 2025.') +
    facts([['After investment', tests.investment.toFixed(2)], ['50% of record gains', tests.original.toFixed(2)],
      ['Constant pace', tests.steady.toFixed(2)]]) +
    note(`Lower is better. Average error in cumulative new listings, in log points, for ${tests.count} overlapping five-year periods in 2005–25. The investment and constant rules used estimates through 2004 for this check.`) +
    note(`US listings are an imperfect guide to future private ownership worldwide. Even given actual profits, the base return model caught only ${miss.matchedFalls} of ${miss.falling} years with losses in the US replay.`) +
    '<p class="sources"><a target="_blank" rel="noopener" href="https://site.warrington.ufl.edu/ritter/files/IPO-Statistics.pdf#page=4">Ritter IPO data ↗</a> · <a target="_blank" rel="noopener" href="https://data.worldbank.org/indicator/CM.MKT.LCAP.CD?locations=US">Market size ↗</a> · <a target="_blank" rel="noopener" href="https://www.federalreserve.gov/releases/z1/20261210/">Corporate accounts ↗</a></p>';
  return { prompt, details: fold('ownership', 'Who owns new growth?', body) };
}
