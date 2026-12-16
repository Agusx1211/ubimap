"""Food at the border and the farm income it carries, in US dollars."""
import csv
import hashlib
import io
import json
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile

from archives import ROOT, SAMPLE, get
from history import extract, URL as WDI, FIRST
from food_history import acquire, NAMES_FAO

ORIGINS = {
    'trade': ('https://bulks-faostat.fao.org/production/Trade_CropsLivestock_E_All_Data_(Normalized).zip',
              'effb07f6ee6c1f086e2dd4c11742d2ba9495552fb11c11ea64aa7edbd7a32380'),
    'agti': ('https://sdmx.oecd.org/sti-public/rest/data/OECD.STI.PIE,DSD_TIVA_FDVA@DF_FDVA,1.1/FDVA..A01+A.._T.USD.A?startPeriod=2020&endPeriod=2022&format=csvfile',
             '888d8ace52f68db633e928d480e31c1eee544a5032241065800ce8b3119a721c'),
    'fdfood': ('https://sdmx.oecd.org/sti-public/rest/data/OECD.STI.PIE,DSD_TIVA_FDVA@DF_FDVA,1.1/FDVA..A01..A01+C10T12+I.USD.A?startPeriod=2020&endPeriod=2022&format=csvfile',
               'b75a2c49fcc8df3081c08dc5233555c1cf3b41d27dbf1bcf6f0d1f78f1e26b6f'),
    'agriculture': (WDI.format('NV.AGR.TOTL.CD'), '28061496371a6cdc2ec09312c275c5aefdb13ac88b209a1abb59fecd3dc310b7'),
}

# Only mainland China. The archive also contains a combined China total.
NAMES = {**NAMES_FAO, 'Bolivia (Plurinational State of)': 'BOL', "Côte d'Ivoire": 'CIV',
         'Venezuela (Bolivarian Republic of)': 'VEN', 'Iran (Islamic Republic of)': 'IRN',
         'Democratic Republic of the Congo': 'COD'}
NAMES.pop('China', None)
BEGIN, END = 2020, 2024


def border(path):
    code = "1982"
    elements = {'5622': 'imports', '5922': 'exports'}
    values = {}
    with ZipFile(path) as book:
        areas, = [name for name in book.namelist() if name.endswith('_AreaCodes.csv')]
        index = {x['Area Code']: NAMES.get(x['Area'].replace(';', ',')) for x in
                 csv.DictReader(io.TextIOWrapper(book.open(areas), encoding='utf-8-sig'))}
        name, = [name for name in book.namelist() if '(Normalized)' in name]
        tag = f'"{code}","\'F{code}"'.encode()
        with book.open(name) as source:
            columns = next(source).decode('utf-8-sig').strip().split(',')
            rows = csv.DictReader((line.decode('cp1252') for line in source if tag in line), fieldnames=columns)
            for x in rows:
                iso, year = index[x['Area Code']], int(x['Year'])
                item = elements.get(x['Element Code'])
                if iso not in SAMPLE or not BEGIN <= year <= END or not item or not x['Value']:
                    continue
                key = (iso, year, item)
                if x['Item Code'] != code or key in values or x['Unit'] not in ('1000 US$', '1000 USD'):
                    raise ValueError(f'Check {key}, {x}')
                values[key] = round(float(x['Value']) * 1000)
    return values


def accounts(directory, source, industries):
    path = directory / (source + '.csv')
    link, digest = ORIGINS[source]
    get(path, link)
    # The dissemination API can change record order between requests.
    if hashlib.sha256(b'\n'.join(sorted(path.read_bytes().splitlines()))).hexdigest() != digest:
        raise ValueError(f'Check release and contents for {source}')
    matrix = {}
    areas = SAMPLE | {'W'}
    with path.open(newline='') as fp:
        for x in csv.DictReader(fp):
            s, d, y = x['VALUE_ADDED_SOURCE_AREA'], x['FINAL_DEMAND_AREA'], int(x['TIME_PERIOD'])
            act, use = x['VALUE_ADDED_SOURCE_ACTIVITY'], x['FINAL_DEMAND_ACTIVITY']
            if s not in areas or d not in areas or (act, use) not in industries:
                continue
            if (x['MEASURE'], x['UNIT_MEASURE'], x['UNIT_MULT']) != ('FDVA', 'USD', '6'):
                raise ValueError('Check OECD measure and units')
            key = s, d, y
            matrix[key] = matrix.get(key, 0) + round(float(x['OBS_VALUE']) * 1_000_000)
    return matrix


def main(directory):
    directory.mkdir(parents=True, exist_ok=True)
    (directory / 'historical').mkdir(exist_ok=True)
    path = directory / 'historical/NV.AGR.TOTL.CD.zip'
    get(path, ORIGINS['agriculture'][0])
    bank = extract(path, 'NV.AGR.TOTL.CD', ORIGINS['agriculture'][1])[1]
    data = border(acquire(directory / 'food-trade.zip', ORIGINS['trade']))
    agriculture = accounts(directory, 'agti', {('A', '_T')})
    food = accounts(directory, 'fdfood', {('A01', use) for use in ['A01', 'C10T12', 'I']})
    measured = sorted(iso for iso in SAMPLE if (iso, 'W', BEGIN) in food)
    countries = {}
    for iso in sorted(SAMPLE):
        country = []
        for y in range(BEGIN, END + 1):
            values = bank.get(iso, [])
            recent = next((v for v in reversed(values[BEGIN - FIRST:y + 1 - FIRST]) if v), None)
            row = dict(exports=data[iso, y, 'exports'], imports=data[iso, y, 'imports'],
                       agriculture=round(recent) if recent else None)
            if iso in measured and y <= 2022:
                at_home = food[iso, iso, y]
                row['measured'] = dict(total=agriculture[iso, 'W', y], sold=food[iso, 'W', y] - at_home,
                                       bought=food['W', iso, y] - at_home, domestic=at_home,
                                       partners={to: food[iso, to, y] for to in measured if to != iso})
            country.append(row)
        countries[iso] = country
    rows = dict(first=BEGIN, last=END, country=countries, sources=ORIGINS)
    path = ROOT / 'data/history/food-trade.json'
    path.write_text(json.dumps(rows, sort_keys=True, separators=(',', ':'), allow_nan=False) + '\n')
    print(f'{len(countries)} trading economies, {len(measured)} with OECD farm income links')


if __name__ == '__main__':
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.gettempdir()) / 'ubi-market')

