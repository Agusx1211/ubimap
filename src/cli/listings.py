"""Annual value of companies newly listed in the US market, 1980–2025.

Use Table 1a's first close across all share classes. Preserve both proceeds
and post-issue market value to expose the sensitivity to new money.
"""
import csv
import io
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile

from archives import ROOT, get

RITTER = 'https://site.warrington.ufl.edu/ritter/files/IPO-Statistics.pdf'
WFE = 'https://api.worldbank.org/v2/en/indicator/CM.MKT.LCAP.CD?downloadformat=csv'
SOURCES = {
    'IPO-Statistics.pdf': (RITTER, 'bbb9e4151c607335bc03240ff6a232abb769f7dd79c52c03b482e40a879bffc6'),
    'historical/CM.MKT.LCAP.CD.zip': (WFE, 'e5383a8dad1dcc270568897df914b667a304dbc400cfba1ee0911e5d95379391'),
}


def listings(path):
    table = subprocess.check_output(['pdftotext', '-layout', '-f', '4', '-l', '4', str(path), '-'], text=True)
    if 'Table 1a (December 14, 2026)' not in table or '1st closing' not in table:
        raise ValueError('Check the first-close table')
    row = re.compile(r'^\s*(\d{4})\s+(\d+)\s+[-\d.]+%\s+[\d.]+%\s+[\d.]+%\s+'
                     r'\$([\d.]+) billion\s+\$([\d.]+) billion', re.M)
    return {int(y): (int(n), float(p), float(v)) for y, n, p, v in row.findall(table.replace(',', ''))}


def us_cap(path):
    with ZipFile(path) as book:
        with book.open(next(p for p in book.namelist() if p.startswith('API_'))) as data:
            rows = list(csv.reader(io.TextIOWrapper(data, encoding='utf-8-sig')))
    title = next(r for r in rows if r and r[0] == 'Country Name')
    us = next(r for r in rows if len(r) > 3 and r[1] == 'USA' and r[3] == 'CM.MKT.LCAP.CD')
    return {int(y): int(v) for y, v in zip(title[4:], us[4:]) if y and v}


def main(directory):
    for name, (url, digest) in SOURCES.items():
        path = directory / name
        path.parent.mkdir(parents=True, exist_ok=True)
        if get(path, url) != digest:
            raise ValueError(f'Check release and table format before changing {name}')
    market = us_cap(directory / 'historical/CM.MKT.LCAP.CD.zip')
    sales = listings(directory / 'IPO-Statistics.pdf')
    rows = []
    for year in range(1980, 2026):
        count, proceeds, value = sales[year]
        if not (count > 0 and value > proceeds > 0 and market[year - 1] > 0):
            raise ValueError(f'Invalid listing data in {year}')
        rows.append(dict(year=year, deals=count, market=market[year - 1],
                         value=round(value * 1e9), proceeds=round(proceeds * 1e9)))
    path = ROOT / 'data/history/listings.json'
    path.write_text(json.dumps(dict(sources=SOURCES, rows=rows), indent=1) + '\n')
    print(len(rows), 'years and', sum(x['deals'] for x in rows), 'US IPOs')


if __name__ == '__main__':
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.gettempdir()) / 'ubi-market')
