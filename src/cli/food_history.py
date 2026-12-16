"""Annual observed food availability, farm shares, spending and prices."""
import csv
import io
import json
import statistics
import sys
import tempfile
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile

from archives import ROOT, SAMPLE, get
from history import extract, URL as WDI, INPUTS, FIRST
from workbooks import records, NAMES
from market_history import FILES

BEGIN, END = 1990, 2024
ANNUAL = {
    'spending': ('NE.CON.PRVT.PP.KD', '4aefc49a9ac1767c7f7f7617b46b79f99134c8e501b403b7a8ad90c2066dbd03'),
    'production': ('AG.PRD.FOOD.XD', '013998974f9198cd67889cc16b45012ca04538b40d59d398c7c95a0b940ae917'),
    'population': INPUTS['people'],
}
GRAPHS = {
    'calories': ('daily-per-capita-caloric-supply', '94b25c9e85907172622d40b0c24480ad88c4bf9589ef2de549f5ae4bba127360'),
    'protein': ('daily-per-capita-protein-supply', 'a73a8e5bf294876b5aeaf9210d1acaabfbc2562dba135aefd7b9d8b9ae25992a'),
    'basket': ('cost-healthy-diet', '2d17b0055fa15a8b0e9c4b3597afb12e965fb920e2a6a0ceab9773af5423c08e'),
}
FARM = ('https://bulks-faostat.fao.org/production/Value_shares_industry_primary_factors_E_All_Data_(Normalized).zip',
        '4b82530ebe79dab1f8ed97e4092e54982d52dd8d5db89f58e715efaebd8ad529')
FFPI = ('https://www.fao.org/media/docs/worldfoodsituationlibraries/wfs-library/'
        'food_price_index_nominal_real.xlsx?sfvrsn=78b6121d_73',
        '50fd94c73ee41e17ff5dde9474b0a65c9087230c81568ded25246263e2dcd0ac')
NAMES_FAO = {
    **NAMES, 'China, mainland': 'CHN', 'China, Taiwan Province of': 'TWN',
    'Netherlands (Kingdom of the)': 'NLD', 'Republic of Korea': 'KOR', 'Russian Federation': 'RUS',
    'United Kingdom of Great Britain and Northern Ireland': 'GBR', 'United Republic of Tanzania': 'TZA',
    'United States of America': 'USA', 'Viet Nam': 'VNM',
}


def acquire(path, record):
    url, digest = record
    if get(path, url) != digest:
        raise ValueError(f'Check the source vintage of {path.name} before updating the comparison')
    return path


def annual(path, iso):
    table = defaultdict(dict)
    with path.open(encoding='utf-8-sig', newline='') as fp:
        reader = csv.reader(fp)
        if next(reader)[:3] != ['Entity', 'Code', 'Year']:
            raise ValueError(f'Check the country-year columns in {path.name}')
        for _, name, year, value in reader:
            if name in iso and value and BEGIN <= int(year) <= END:
                if int(year) in table[name] or float(value) <= 0:
                    raise ValueError(f'Check {name} {year} in {path.name}')
                table[name][int(year)] = float(value)
    return {i: [table[i].get(y) for y in range(BEGIN, END + 1)] for i in iso}


def farm_shares(path):
    pairs = defaultdict(dict)
    with ZipFile(path) as book:
        name, = [s for s in book.namelist() if '(Normalized)' in s]
        source = io.TextIOWrapper(book.open(name), encoding='cp1252')
        for r in csv.DictReader(source):
            if r['Element'] != 'Industry share' or r['Factor'] != 'Primary Factors Total':
                continue
            industry = r['Industry'].split()[0].rstrip(',')
            if industry not in ('Agriculture', 'Accommodation'):
                continue
            form = r['Food Value'].split('(')[1][:-1]
            pairs[(r['Area'], int(r['Year']))][(form, industry)] = float(r['Value']) / 100
    home, adjusted, overlap = defaultdict(dict), defaultdict(dict), []
    for (area, year), values in sorted(pairs.items()):
        direct = values.get(('FAH', 'Agriculture'))
        farm = values.get(('FAAFH', 'Agriculture'))
        services = values.get(('FAAFH', 'Accommodation'))
        proxy = farm / (1 - services) if farm is not None and services is not None and services < 1 else None
        if proxy is not None and direct is not None:
            overlap.append([round(proxy, 8), direct])
        iso = NAMES_FAO.get(area)
        if iso not in SAMPLE:
            continue
        if direct is not None:
            home[iso][year] = direct
        if proxy is not None:
            adjusted[iso][year] = round(proxy, 8)
    result = {}
    for iso in SAMPLE:
        obs = home[iso] or adjusted[iso]
        if obs:
            result[iso] = {'farm': obs[max(obs)], 'year': max(obs), 'source': 'home' if home[iso] else 'adjusted'}
    return result, overlap


def main(directory):
    directory.mkdir(parents=True, exist_ok=True)
    (directory / 'historical').mkdir(exist_ok=True)
    samples = SAMPLE | {'WLD'}
    tables, sources = {}, {}
    for k, (code, digest) in ANNUAL.items():
        path = directory / 'historical' / (code + '.zip')
        sources[k] = (WDI.format(code), digest)
        get(path, sources[k][0])
        tables[k] = extract(path, code, digest, samples)[1]
    for k, (slug, digest) in GRAPHS.items():
        sources[k] = (f'https://ourworldindata.org/grapher/{slug}.csv?v=1&csvType=full&useColumnShortNames=false', digest)
        tables[k] = annual(acquire(directory / (slug + '.csv'), sources[k]), SAMPLE)
    sources.update(farm=FARM, prices=FFPI, cpi=FILES['cpi-dec.csv'])
    chain, comparison = farm_shares(acquire(directory / 'gfdi.zip', FARM))
    ffpi = records(acquire(directory / 'ffpi.xlsx', FFPI), 1)
    prices = {int(r['A']): float(r['C']) for r in ffpi if r.get('A', '').isdecimal() and 'C' in r}
    with acquire(directory / 'cpi-dec.csv', sources['cpi']).open() as fp:
        index = {x['observation_date']: float(x['CPIAUCNS']) for x in csv.DictReader(fp) if x['CPIAUCNS']}
    annual_cpi = [v for k, v in index.items() if k.startswith('2021-')]
    assert len(annual_cpi) == 12
    cpi = index['2025-12-01'] / statistics.mean(annual_cpi)

    def wdi(key, iso):
        return tables[key].get(iso, [None] * (END - FIRST + 1))[BEGIN - FIRST:END + 1 - FIRST]

    def consumption(iso):
        return [round(v / p, 4) if v and p else None for v, p in zip(wdi('spending', iso), wdi('population', iso))]

    country = {iso: {**{k: tables[k][iso] for k in GRAPHS}, 'spending': consumption(iso)} for iso in SAMPLE}
    world = {'production': wdi('production', 'WLD'), 'population': wdi('population', 'WLD'),
             'spending': consumption('WLD'), 'price': [round(prices[y], 7) for y in range(BEGIN, END + 1)]}
    result = dict(first=BEGIN, last=END, sources=sources, country=country, world=world, cpi=cpi,
                  margins=chain, overlap=comparison)
    path = ROOT / 'data/history/food.json'
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(result, sort_keys=True, separators=(',', ':'), allow_nan=False) + '\n')
    print(f'{len(country)} economies, {len(chain)} farm shares, {len(comparison)} comparisons')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as work:
        main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(work))
