"""Extract only active construction by source and scheduled year.

Derived from Global Energy Monitor, Global Integrated Power Tracker,
August 2026 release, CC BY 4.0. See data/README.md for the source and changes.
Run with an optional directory of unmodified source files.
"""
import json
import sys
import tempfile
from collections import defaultdict
from pathlib import Path
from zipfile import ZipFile

from archives import OUTPUT, SAMPLE, get
from workbooks import NAMES as COMMON_NAMES, NAMESPACE, cells

SOURCE = ('https://raw.githubusercontent.com/GlobalEnergyMonitor/gipt-dashboard/'
          'ce7a02742c4026a5b116b24dac10cc3253dda943/Global%20Integrated%20Power%20August%202026%20III.xlsx')
SHA256 = '432757ffdcae7ffd204258b064a46a0483f10b07dbf66c5ae0b2434d83fabe87'

NAMES = COMMON_NAMES.copy()
NAMES['Czech Republic'] = 'CZE'
TECHNOLOGY = {'coal': 'coalPlant', 'oil/gas': 'thermal', 'bioenergy': 'bio',
              'utility-scale solar': 'solar', 'wind': 'wind', 'hydropower': 'hydro',
              'geothermal': 'geothermal', 'nuclear': 'nuclear'}


def facilities(path):
    with ZipFile(path) as book:
        words = [''.join(n.itertext()) for n in cells(book, 'sharedStrings', 'si')]
        for row in cells(book, 'worksheets/sheet2', 'row'):
            values = {}
            for cell in row:
                key = cell.attrib['r'][:-len(row.attrib['r'])]
                if key not in ('A', 'B', 'I', 'J', 'K', 'M', 'V', 'W', 'X', 'Y'):
                    continue
                v = cell.findtext(NAMESPACE + 'v', '')
                values[key] = words[int(v)] if cell.get('t') == 's' else v
                if key == 'J' and values[key] != 'construction':
                    break
            if values.get('J') == 'construction':
                yield values


def main(directory):
    directory.mkdir(exist_ok=True, parents=True)
    OUTPUT.mkdir(exist_ok=True, parents=True)
    path = directory / 'plants.xlsx'
    if get(path, SOURCE) != SHA256:
        raise ValueError('unexpected GEM source, inspect before changing the vintage')
    amounts = defaultdict(float)
    names = set()
    for row in facilities(path):
        location = row['B']
        names.add(location)
        if 'pumped' in row.get('M', '') or row.get('M') == 'fusion':
            continue
        tech = TECHNOLOGY[row['A']]
        year = int(row.get('K') or 0)
        if year > 2100:
            raise ValueError(f'check start year {year}')
        parts = [(location, float(row['I']))]
        if row.get('W'):
            # Shared hydro stations report separate allocations for each grid.
            parts = [(row['V'], float(row.get('X') or 0)), (row['W'], float(row.get('Y') or 0))]
            if abs(sum(x for _, x in parts) - float(row['I'])) > 1:
                raise ValueError('check allocation of cross-border power')
        for area, mw in parts:
            if area in NAMES and mw > 0:
                amounts[NAMES[area], tech, year] += mw / 1000
    by_iso = {iso: [] for iso in sorted(SAMPLE)}
    for (iso, tech, year), gw in sorted(amounts.items()):
        by_iso[iso].append(dict(source=tech, start=year, gw=round(gw, 8)))
    reported = len([iso for iso in by_iso if by_iso[iso]])
    if reported < 75:
        raise ValueError('unexpectedly low construction coverage')
    data = dict(source=SOURCE, sha256=SHA256, attribution='Global Energy Monitor, Global Integrated Power Tracker, August 2026 release',
                license='https://creativecommons.org/licenses/by/4.0/', country=by_iso)
    (OUTPUT / 'construction.json').write_text(json.dumps(data, indent=1) + '\n')
    print(f'{reported} economies with power projects under construction, {sum(amounts.values()):,.1f} GW')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as work:
        main(Path(sys.argv[1] if len(sys.argv) > 1 else work))

