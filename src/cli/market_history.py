"""Annual US nonfinancial corporate accounts for the equity valuation replay."""
import csv
import io
import json
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile

from archives import ROOT, get

FILES = {
    'z1.zip': ('https://www.federalreserve.gov/releases/z1/20261210/z1_csv_files.zip',
               '4e203bd1e3140a190fd4f27ce583b5167fc2e051a021e963c9c6ad34df5f1878'),
    'gs10.csv': ('https://fred.stlouisfed.org/graph/fredgraph.csv?id=GS10&cosd=1953-04-01&coed=2025-12-01',
                 '15742ff809f7d5100436a2c1415406716137f9c2751aa46bcab280aa8a961d9c'),
    'ebp.csv': ('https://www.federalreserve.gov/econresdata/notes/feds-notes/2016/files/ebp_csv.csv',
                '99de1986c02484dbe21e2918f358a8d1a1d59ae4973ed4584b952575629f8d71'),
    'cpi-dec.csv': ('https://fred.stlouisfed.org/graph/fredgraph.csv?id=CPIAUCNS&cosd=1945-12-01&coed=2025-12-01',
                    '6dcc22db86f60bc894eca940c8da3984f018437bc945896db2a596299c9b2f32'),
}

# S11.1.i.a, $ million. Both equity and the dividends paid are on the
# liability side. The revaluation account excludes new financial flows.
SERIES = {
    'saving': 'FU106012095', 'paid': 'FU106121001', 'taxes': 'FU106220001',
    'depreciation': 'FU106300003', 'investment': 'FU105019085',
    'capitalization': 'LM103164105', 'netIssues': 'FU103164105', 'revaluation': 'FR103164105',
}
# S11.1.b end-Q4 historical book values of residential and nonresidential
# structures, equipment and intellectual property. Exclude land and inventories.
BOOK = ('FL105012613', 'FL105013613', 'FL105013213', 'FL105013715')


def december(path, date, measure):
    with path.open() as source:
        return {int(r[date][:4]): float(r[measure]) for r in csv.DictReader(source)
                if r[date].endswith('-12-01')}


def main(directory):
    for name, (url, digest) in FILES.items():
        if get(directory / name, url) != digest:
            raise ValueError(f'Check the vintage of {name} before updating the historical comparison')
    prices = december(directory / 'cpi-dec.csv', 'observation_date', 'CPIAUCNS')
    yields = december(directory / 'gs10.csv', 'observation_date', 'GS10')
    spreads = december(directory / 'ebp.csv', 'date', 'gz_spread')
    with ZipFile(directory / 'z1.zip') as archive:
        def table(code):
            return csv.DictReader(io.StringIO(archive.read(f'csv/S11_1_{code}.csv').decode()))

        book = {int(row['date'][:4]): sum(int(row[k + '.Q']) for k in BOOK)
                for row in table('b') if row['date'].endswith('Q4')}
        rows = []
        for source in table('i_a'):
            year = int(source['date'])
            if year == 1945:
                previous = int(source['LM103164105.A'])
                continue
            values = {k: int(source[name + '.A']) for k, name in SERIES.items()}
            row = dict(year=year, cpi=prices[year], operating=book[year - 1],
                       treasury=yields.get(year), spread=spreads.get(year), **values)
            # Volume changes and reclassifications are not trading gains.
            residual = row['capitalization'] - previous - row['netIssues'] - row['revaluation']
            if abs(residual) > 0.002 * previous or row['saving'] + row['paid'] <= 0:
                raise ValueError(f'Unexpected sector accounts for {year}')
            previous = row['capitalization']
            rows.append(row)
    if [r['year'] for r in rows] != list(range(1946, 2026)):
        raise ValueError('Missing annual accounts')
    data = dict(files={k: dict(url=url, sha256=d) for k, (url, d) in FILES.items()},
                series=SERIES, book=BOOK, rows=rows)
    destination = ROOT / 'data/history/us-equities.json'
    destination.parent.mkdir(exist_ok=True, parents=True)
    destination.write_text(json.dumps(data, allow_nan=False, indent=1) + '\n')
    print(f'{len(rows)} annual US nonfinancial business and equity accounts, 1946–2025')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as temp:
        main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(temp))
