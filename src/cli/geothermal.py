"""Compress the published country cost curves into 1 euro-cent bands.
D. Franzmann, H. Heinrichs and D. Stolten, 2025, doi:10.17632/sbs8k66bwf.2,
CC BY 4.0. MW are incremental net capacity, not cumulative generation.
"""
import csv
from collections import defaultdict
import hashlib
import io
import json
from pathlib import Path
import sys
import tempfile
from zipfile import ZipFile

from archives import SAMPLE, OUTPUT, get

SOURCE = 'https://data.mendeley.com/public-api/zip/sbs8k66bwf/download/2'
SHA256 = '7cfcb9ad67a2fe7ae518412a217ddceb265f494ea79e17693e94704e7250f7f9'
FILE = '03_Potential_Cost_Curves_per_Country.csv'


def main(directory):
    path = directory / 'geothermal-public.zip'
    get(path, SOURCE)
    with ZipFile(path) as book:
        data = book.read(next(x for x in book.namelist() if x.endswith('/' + FILE)))
    if hashlib.sha256(data).hexdigest() != SHA256:
        raise ValueError('The geothermal cost curve has changed')
    regions = {name: defaultdict(lambda: [0., 0.]) for name in sorted(SAMPLE)}
    world = 0.
    for r in csv.DictReader(io.StringIO(data.decode())):
        capacity = float(r['Pnet_GR_per_LCOE_RANGE[MW]'])
        if capacity <= 0:
            continue
        world += capacity
        if r['gid0'] not in regions:
            continue
        euro = float(r['LCOE_GR_range [EUR/kWh]'])
        band = regions[r['gid0']][round(1000 * euro) // 10]
        band[0] += capacity
        band[1] += capacity * euro
    curves = {k: [[round(mw / 1000, 7), round(weighted / mw, 7)]
                  for _, (mw, weighted) in sorted(series.items()) if mw >= 0.00005]
              for k, series in regions.items()}
    modeled = sum(s[0] for a in curves.values() for s in a)
    if not 12000 < world / 1000 < 13000 or modeled > world / 1000:
        raise ValueError('Unexpected geothermal potential')
    output = dict(doi='10.17632/sbs8k66bwf.2', sha256=SHA256, unit=['GW', 'EUR/kWh'],
                  worldGw=round(world / 1000, 5), sampleGw=round(modeled, 5), country=curves)
    (OUTPUT / 'geothermal.json').write_text(json.dumps(output, separators=(',', ':')) + '\n')
    print(f'{sum(bool(a) for a in curves.values())} countries with {modeled:,.1f} GW, {100000*modeled/world:.1f}% of study potential')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tmp))
