"""Freeze the original WDI annual observations used in the hindcasts.

Raw downloads can be passed as a directory of original downloaded archives.
Hash the CSV payload since archive timestamps can change independently.
"""
import csv
import hashlib
import io
import json
import math
import sys
import tempfile
import zipfile
from pathlib import Path

from archives import SAMPLE, ROOT, get

URL = 'https://api.worldbank.org/v2/en/indicator/{}?downloadformat=csv'
FIRST, LAST = 1960, 2025
INPUTS = {
    'gdp': ('NY.GDP.MKTP.KD', 'd09f8adfadddcf7cda07d2260ea062793a837a7c1b1614e29f8aac5e18bd051a'),
    'people': ('SP.POP.TOTL', '6a3173ab4dec5889c67e0f40911323db43e6f1a6cb72d15945f1800e7d137941'),
    'workingAge': ('SP.POP.1564.TO', '7d26fb90a69dab516e09e545798a053c93c85f33bfe15f372a4565352f13944c'),
    'investment': ('NE.GDI.TOTL.ZS', '65bf52eb4a0f7f6bb74eae990e997d32b0f1e74c8a764abf66029f669f5d64cc'),
}


def number(x):
    if not x:
        return None
    v = float(x)
    if not math.isfinite(v):
        raise ValueError(f'not a finite value {x}')
    return int(v) if v.is_integer() else v


def extract(path, code, digest, sample=SAMPLE):
    with zipfile.ZipFile(path) as archive:
        name, = [name for name in archive.namelist() if name.startswith('API_') and name.endswith('.csv')]
        payload = archive.read(name)
    if hashlib.sha256(payload).hexdigest() != digest:
        raise ValueError(f'{code} data vintage changed. Review the release before updating historical comparisons.')
    stream = io.StringIO(payload.decode('utf-8-sig'))
    rows = csv.reader(stream)
    title = next(rows)
    next(rows)
    updated = next(rows)[1]
    next(rows)
    if title[1] != 'World Development Indicators':
        raise ValueError(f'Unexpected source of {code}')
    result = {}
    for row in csv.DictReader(stream):
        iso = row['Country Code']
        if iso not in sample:
            continue
        if row['Indicator Code'] != code or iso in result:
            raise ValueError(f'Invalid historical record {iso}/{code}')
        result[iso] = [number(row[str(y)]) for y in range(FIRST, LAST + 1)]
    return updated, result


def main(directory):
    country, series = {}, {}
    for key, (code, digest) in INPUTS.items():
        path = directory / (code + '.zip')
        get(path, URL.format(code))
        issued, values = extract(path, code, digest)
        series[key] = dict(indicator=code, updated=issued, sha256=digest)
        for iso, row in values.items():
            country.setdefault(iso, {})[key] = row
    if set(country) != SAMPLE - {'TWN'} or any(set(row) != set(series) for row in country.values()):
        raise ValueError('Historical coverage changed')
    path = ROOT / 'data/history/wdi.json'
    path.parent.mkdir(exist_ok=True, parents=True)
    data = dict(first=FIRST, last=LAST, country=country, series=series)
    path.write_text(json.dumps(data, sort_keys=True, separators=(',', ':'), allow_nan=False) + '\n')
    print(f'{len(country)} economies, {len(series)} annual series, {FIRST}–{LAST}')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as temp:
        main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(temp))
