"""USGS reserve estimates and production observations for seven ores.
All stocks and annual flows in metric tonnes, iron by Fe content and
aluminium by dry bauxite. The model never sums these unlike tonnages.
"""
import csv
import json
import sys
import tempfile
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from archives import ROOT, SAMPLE, get
from metals import NAMES, NAMESPACE, cells, quantities, PRICES, SOURCE, SHA256

MCS = 'https://www.sciencebase.gov/catalog/file/get/69837e43b66b01367d7ec7c7?name=MCS2026_Commodities_Data.csv'
DIGEST = '582a0aa231aea53d8a97dc8d1cd3dfa5f885cf3760353e3d029d7f0ae4fbaaf5'
CHAPTERS = ['IRON ORE', 'BAUXITE AND ALUMINA', 'COPPER', 'NICKEL', 'LEAD', 'TIN', 'ZINC']
UNITS = {'metric tons': 1, 'thousand metric tons': 1000, 'thousand metric dry tons': 1000,
         'million metric tons': 1_000_000}
CODES = {**NAMES, 'Congo (Kinshasa)': 'COD', 'Turkey': 'TUR', 'Burma': 'MMR', 'Vietnam': 'VNM',
         'Korea, Republic of': 'KOR', 'New Caledonia': 'NCL', 'Jamaica': 'JAM',
         'Mauritania': 'MRT', 'Guinea': 'GIN'}


def reserve_data(records, chapter):
    values, lower = {}, []
    for row in records:
        if row['MCS chapter'] != chapter or row['Year'] != '2025' or not row['Section'].startswith('World'):
            continue
        label = row['Statistics_detail']
        if chapter == 'IRON ORE' and 'Iron content' not in label:
            continue
        if chapter == 'BAUXITE AND ALUMINA' and 'Bauxite' not in label:
            continue
        country = row['Country']
        if row['Statistics'] == 'Production' and country == 'World total' and 'mine' in label.lower():
            key = 'output'
        elif row['Statistics'] == 'Reserves':
            if row['Value'] in ('NA', '—'):
                continue
            key = {'World total': 'reserves', 'Other countries': 'other'}.get(country) or CODES[country]
        else:
            continue
        if row['Value'].startswith('>'):
            lower.append(key)
        value = int(row['Value'].replace(',', '').removeprefix('>')) * UNITS[row['Unit']]
        if value <= 0 or key in values:
            raise ValueError(f'Check {chapter} {key}')
        values[key] = value
    observed = {k: v for k, v in values.items() if k in SAMPLE}
    outside = {k: v for k, v in values.items() if len(k) == 3 and k not in SAMPLE}
    return dict(country=observed, outside=outside, lower=lower, world=values['reserves'],
                other=values['other'], production=values['output'])


def main(directory):
    directory.mkdir(exist_ok=True, parents=True)
    path, source = directory / 'wmd6.4.xlsx', directory / 'mcs.csv'
    if get(path, SOURCE) != SHA256 or get(source, MCS) != DIGEST:
        raise ValueError('Check WMD and USGS vintages before updating')
    with source.open(encoding='cp1252', newline='') as stream:
        rows = list(csv.DictReader(stream))
    data = [reserve_data(rows, key) for key in CHAPTERS]
    # Use bauxite mining to infer unlisted locations. Smelting can
    # occur in a country with no local bauxite production at all.
    with ZipFile(path) as book:
        words = [''.join(n.itertext()) for n in cells(book, 'sharedStrings', 'si')]
        sheets = ET.fromstring(book.read('xl/workbook.xml')).find(NAMESPACE + 'sheets')
        index = {x.get('name'): str(i) for i, x in enumerate(sheets, 1)}
        for j, name in enumerate(PRICES):
            records, _ = quantities(book, words, index['Bauxite' if j == 1 else name])
            data[j]['metal'] = name
            data[j]['recent'] = {NAMES[k]: round(sum(v) / len(v), 4) for k, v in records.items()
                                 if k in NAMES and NAMES[k] in SAMPLE and sum(v) > 0}
    out = ROOT / 'data/history/deposits.json'
    out.write_text(json.dumps(dict(mcs=MCS, sha=DIGEST, wmd=SOURCE, book=SHA256, records=data),
                              sort_keys=True, separators=(',', ':')) + '\n')
    print([(x['metal'], len(x['country']), round(x['world'] / x['production'], 1)) for x in data])


if __name__ == '__main__':
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.gettempdir()) / 'ubi-market')

