"""Observed external positions and investment income. Preserve missing
components as missing and retain the sign on reinvested losses.
"""
import csv
import hashlib
import json
import shutil
import statistics
import sys
import tempfile
from collections import defaultdict
from pathlib import Path
from urllib.request import Request, urlopen

from archives import OUTPUT, SAMPLE, get
from workbooks import NAMES, records

EWN = 'https://www.brookings.edu/wp-content/uploads/2026/11/EWN-dataset-October-23-2026.xlsx'
SHA256 = '769f7408d33a990a9e5a96f054a2f4bfd9e46fc696a276a8ffe4f3a5a18286b6'
IIP = ('https://api.imf.org/external/sdmx/3.0/data/dataflow/IMF.STA/IIP/13.0.0/'
       '*.L_P.D_F5+P_F5_MV+IIP+F_F7_T+D_FL+P_F3_MV+O+D+P_MV.USD.A?lastNObservations=7&attributes=none')
IMF = ('https://api.imf.org/external/sdmx/3.0/data/dataflow/IMF.STA/BOP/21.0.0/'
       '*.CD_T+DB_T._T_F_D4P+D_F5_D4S+P_F5_D4S+D_F_D4P+P_F_D4P.USD.A?lastNObservations=7&attributes=none')
ALIASES = {
    **NAMES, "Côte d'Ivoire": 'CIV', 'Czech Republic': 'CZE',
    'Afghanistan, I.R. of': 'AFG', 'China,P.R.: Mainland': 'CHN',
    'Congo, Dem. Rep. of': 'COD', 'Iran, Islamic Republic of': 'IRN',
    'Korea': 'KOR', 'Turkey': 'TUR', 'Venezuela, Rep. Bol.': 'VEN', 'Yemen, Republic of': 'YEM',
}
ENTRIES = {'CD_T': 'received', 'DB_T': 'paid'}
FIELDS = {'_T_F_D4P': 'total', 'D_F5_D4S': 'direct', 'P_F5_D4S': 'portfolio',
          'D_F_D4P': 'allDirect', 'P_F_D4P': 'allPortfolio'}


def positions(path):
    if get(path, EWN) != SHA256:
        raise ValueError('check the vintage of the External Wealth of Nations workbook')
    out = {}
    for row in records(path, 5):
        country = ALIASES.get(row.get('A'))
        if not country or not all(row.get(k) for k in ('C', 'M', 'N')):
            continue
        year = int(row['C'])
        if not 2020 <= year <= 2025 or year <= out.get(country, {}).get('year', 0):
            continue
        keys = {'D': 'portfolioAssets', 'E': 'portfolioLiabilities', 'F': 'directAssets',
                'G': 'directLiabilities', 'M': 'assets', 'N': 'liabilities'}
        out[country] = {'year': year, **{v: round(float(row[k]) * 1e6) for k, v in keys.items() if k in row}}
    return out


def external_history(path):
    """Keep annual current accounts separate from valuation changes in the IIP."""
    if get(path, EWN) != SHA256:
        raise ValueError('check the vintage of the External Wealth of Nations workbook')
    first, last = 1990, 2025
    series = {}
    workbook = records(path, 5)
    fields = next(workbook)
    if fields['W'] != 'Current account balance' or fields['Q'] != 'GDP (US$)':
        raise ValueError('unexpected EWN column order')
    for row in workbook:
        iso = ALIASES.get(row.get('A'))
        if iso not in SAMPLE or not row.get('W') or not row.get('Q') or not row.get('C'):
            continue
        year, gdp = int(row['C']), float(row['Q'])
        if first <= year <= last and gdp > 0:
            amounts = series.setdefault(iso, [None] * (last - first + 1))
            if amounts[year - first] is not None:
                raise ValueError(f'duplicate EWN account for {iso} in {year}')
            amounts[year - first] = round(-float(row['W']) / gdp, 9)
    count = sum(x is not None for values in series.values() for x in values)
    if len(series) < 100 or count < 3500:
        raise ValueError('unexpectedly low coverage for external flow history')
    content = {'source': EWN, 'sha256': SHA256, 'first': first, 'last': last,
               'unit': 'Current account deficit as a share of GDP. Negative values are surpluses.',
               'deficits': series}
    dest = OUTPUT.parent / 'history' / 'external.json'
    dest.parent.mkdir(exist_ok=True, parents=True)
    dest.write_text(json.dumps(content, separators=(',', ':'), sort_keys=True) + '\n')
    print(f'{len(series)} economies with {count} observed current accounts')


def sdmx(path, url):
    if not path.exists():
        req = Request(url, headers={'Accept': 'application/vnd.sdmx.data+csv;version=2.0.0'})
        with urlopen(req, timeout=180) as src, path.open('wb') as out:
            shutil.copyfileobj(src, out)


def funding_mix(path, gross):
    """Split direct investment into claims on equity and on debt. Derivatives
    have no place in this issue mix. Keep a single common year per country."""
    sdmx(path, IIP)
    series = defaultdict(lambda: defaultdict(dict))
    with path.open(newline='') as file:
        for record in csv.DictReader(file):
            country = record['COUNTRY']
            year = int(record['TIME_PERIOD'] or 0)
            if country not in SAMPLE or not record['OBS_VALUE'] or not 2020 <= year <= 2025:
                continue
            assert record['UNIT'] == 'USD' and record['FREQUENCY'] == 'A' and record['BOP_ACCOUNTING_ENTRY'] == 'L_P'
            series[country][year][record['INDICATOR']] = float(record['OBS_VALUE'])
    split = {}
    direct = equity = 0
    for iso, years in series.items():
        valid = [y for y, row in years.items() if {'D', 'D_F5', 'P_MV', 'P_F5_MV', 'O'} <= row.keys()]
        if not valid:
            continue
        row = years[max(valid)]
        all_debt_equity = row['D'] + row['P_MV'] + row['O']
        stock = row['D_F5'] + row['P_F5_MV']
        if not 0 <= stock <= all_debt_equity or all_debt_equity <= 0:
            raise ValueError(f'check equity share in {iso}')
        split[iso] = {'equity': round(stock / all_debt_equity, 7), 'year': max(valid), 'source': 'IMF'}
        direct += row['D']
        equity += row['D_F5']
    if len(split) < 80:
        raise ValueError('insufficient coverage of international funding')
    typical = statistics.median(x['equity'] for x in split.values())
    for iso in SAMPLE - split.keys():
        row = gross.get(iso)
        if row and row['liabilities'] > 0 and 'directLiabilities' in row and 'portfolioLiabilities' in row:
            fraction = (row['directLiabilities'] * equity / direct + row['portfolioLiabilities']) / row['liabilities']
            if 0 <= fraction <= 1:
                split[iso] = {'equity': round(fraction, 7), 'year': row['year'], 'source': 'EWN'}
                continue
        split[iso] = {'equity': typical, 'source': 'median'}
    content = {'source': IIP, 'hash': hashlib.sha256(path.read_bytes()).hexdigest(),
               'directEquity': equity / direct, 'median': typical, 'mix': split}
    (OUTPUT / 'funding.json').write_text(json.dumps(content, separators=(',', ':'), sort_keys=True) + '\n')
    print('Funding mix', {s: sum(x['source'] == s for x in split.values()) for s in ('IMF', 'EWN', 'median')})


def incomes(path):
    sdmx(path, IMF)
    series = defaultdict(lambda: defaultdict(lambda: {'received': {}, 'paid': {}}))
    with path.open(newline='') as file:
        for record in csv.DictReader(file):
            country = record['COUNTRY']
            year = int(record['TIME_PERIOD'] or 0)
            if country not in SAMPLE or not record['OBS_VALUE'] or not 2020 <= year <= 2025:
                continue
            assert record['UNIT'] == 'USD' and record['FREQUENCY'] == 'A'
            side = ENTRIES[record['BOP_ACCOUNTING_ENTRY']]
            key = FIELDS[record['INDICATOR']]
            series[country][year][side][key] = round(float(record['OBS_VALUE']))
    out = {}
    for country, account in series.items():
        valid = [y for y, data in account.items() if all('total' in x for x in data.values())]
        if valid:
            year = max(valid)
            out[country] = {'year': year, **account[year]}
    return out


def main(directory):
    directory.mkdir(exist_ok=True, parents=True)
    OUTPUT.mkdir(exist_ok=True, parents=True)
    gross = positions(directory / 'EWN.xlsx')
    external_history(directory / 'EWN.xlsx')
    funding_mix(directory / 'iipmix.csv', gross)
    path = directory / 'income.csv'
    income = incomes(path)
    if len(gross) < 100 or len(income) < 90:
        raise ValueError('unexpectedly low coverage for external accounts')
    combined = {
        'positionsSource': EWN, 'positionsHash': SHA256, 'incomeSource': IMF,
        'incomeHash': hashlib.sha256(path.read_bytes()).hexdigest(),
        'period': 'Latest common year for payments and receipts, through 2025, current USD',
        'positions': gross, 'income': income,
    }
    (OUTPUT / 'ownership.json').write_text(json.dumps(combined, separators=(',', ':'), sort_keys=True) + '\n')
    print(f'{len(gross)} economies with gross positions and {len(income)} with reported investment income')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as work:
        main(Path(sys.argv[1] if len(sys.argv) > 1 else work))
