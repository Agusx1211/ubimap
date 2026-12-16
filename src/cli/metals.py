"""Aggregate industrial metal tonnage for the economies in the model.

World Mining Data 2026, Austrian Federal Ministry of Finance, Table 6.4.
Use WMD's metal-content basis. Value iron at its Fe content, and primary
aluminium at the smelter, so that bauxite is not counted twice.
"""
import json
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET

from archives import OUTPUT, SAMPLE, get
from workbooks import NAMES, NAMESPACE, cells

SOURCE = ('https://www.world-mining-data.info/wmd/downloads/XLS/'
          '6.4.%20Production_of_Mineral_Raw_Materials_of_individual_Countries_by_Minerals.xlsx')
SHA256 = 'bd891017a7e6d970291a28803016c903ee79aa81d0f85131f341110d19d6b98a'
PINK = ('https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/'
        'related/CMO-Pink-Sheet-December-2026.pdf')
NAMES = {**NAMES, 'Czech Republic': 'CZE', 'Congo, D.R.': 'COD', "Cote d'Ivoire": 'CIV', 'Korea, South': 'KOR'}
# USD per metric tonne. First three quarters of 2026, then Oct and Nov.
# World Bank iron quote is for one dry tonne of ore containing 62% Fe.
PRICES = {
    'Iron (Fe)': (102.9, 105.2, 97.4, 90.8, 90.6),
    'Aluminium': (3193, 3568, 3232, 3061, 3093),
    'Copper': (12831, 13349, 14114, 14508, 13109),
    'Nickel': (17339, 18119, 16575, 15436, 15646),
    'Lead': (1930, 1956, 1857, 1860, 1837),
    'Tin': (48519, 51802, 54023, 51696, 44151),
    'Zinc': (3240, 3462, 3831, 3818, 3735),
}


def quantities(book, words, sheet):
    records = {}
    for row in cells(book, 'worksheets/sheet' + sheet, 'row'):
        if int(row.get('r')) <= 1:
            continue
        data = {}
        for cell in row:
            key = cell.attrib['r'][:-len(row.attrib['r'])]
            value = cell.findtext(NAMESPACE + 'v', '')
            data[key] = words[int(value)] if cell.get('t') == 's' else value
        if data.get('A') == 'Country':
            if [int(data[k]) for k in 'CDEFG'] != list(range(2020, 2025)):
                raise ValueError('unexpected WMD date range')
            continue
        if not data.get('A'):
            continue
        if data['B'] != 'metr. t':
            raise ValueError(f'check unit of {data["A"]}')
        # A blank before a country's first reported zero contributes
        # nothing to the WMD world total. Reject interior gaps.
        raw = [data.get(k, '') for k in 'CDEFG']
        if '' in raw and next((x for x in raw if x), '') != '0':
            raise ValueError(f'check gaps for {data["A"]}')
        values = [float(x or 0) for x in raw]
        if data['A'] == 'Total':
            for j, v in enumerate(values):
                if abs(sum(r[j] for r in records.values()) - v) > 1:
                    raise ValueError('inconsistent world production')
            return records, values
        if data['A'] in records or min(values) < 0:
            raise ValueError(f'invalid production for {data["A"]}')
        records[data['A']] = values
    raise ValueError('missing world total')


def main(directory):
    directory.mkdir(exist_ok=True, parents=True)
    OUTPUT.mkdir(exist_ok=True, parents=True)
    path = directory / 'wmd6.4.xlsx'
    if get(path, SOURCE) != SHA256:
        raise ValueError('WMD workbook changed. Inspect the vintage before updating.')
    prices = [(sum(row[:3]) * 3 + sum(row[3:])) / 11 / (0.62 if name == 'Iron (Fe)' else 1)
              for name, row in PRICES.items()]
    countries = {iso: [] for iso in sorted(SAMPLE)}
    world = []
    with ZipFile(path) as book:
        words = [''.join(n.itertext()) for n in cells(book, 'sharedStrings', 'si')]
        sheets = ET.fromstring(book.read('xl/workbook.xml')).find(NAMESPACE + 'sheets')
        index = {x.get('name'): str(i) for i, x in enumerate(sheets, 1)}
        for name in PRICES:
            records, total = quantities(book, words, index[name])
            world.append(total)
            local = {NAMES[k]: v for k, v in records.items() if k in NAMES}
            if sum(v[-1] for v in local.values()) < .9 * total[-1]:
                raise ValueError('too few producers covered for ' + name)
            for iso in countries:
                countries[iso].append(local.get(iso, [0] * 5))
    data = dict(attribution='World Mining Data 2026, Austrian Federal Ministry of Finance, Table 6.4',
                source=SOURCE, sha256=SHA256, pricesSource=PINK, priceMonths='2026-01 through 2026-11',
                years=list(range(2020, 2025)), metals=list(PRICES), usdPerTonne=[round(p, 6) for p in prices],
                world=world, country=countries)
    (OUTPUT / 'metals.json').write_text(json.dumps(data, separators=(',', ':')) + '\n')
    def value(rows):
        return sum(p * t[-1] for p, t in zip(prices, rows))
    group = sum(value(rows) for rows in countries.values())
    print(f'{len(prices)} metals, {sum(value(r) > 0 for r in countries.values())} producing economies, '
          f'${group / 1e9:,.1f}bn, {group / value(world):.1%} of world production at 2026 prices')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as work:
        main(Path(sys.argv[1] if len(sys.argv) > 1 else work))
