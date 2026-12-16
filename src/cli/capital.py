"""Join the Penn World Table 11.0 asset and national accounts files.

Keep dimensionless levels, capital consumption, service shares and real
growth in the stock of structures. No conversion of local currency between
countries is needed.
"""
import json
import statistics
import sys
from pathlib import Path

from archives import SAMPLE, ROOT, OUTPUT, get
from workbooks import records

FILES = {
    554105: '7b337e94f39dfe304bc459e433f8ce0624496c812707ae0c924888f5142b3ab3',
    554022: '7514e8585e89cb064aaa624417cdc49ecea82786969eb55238836b9bc3f29d04',
    554029: '37c7449ff30a91e4597c2a06fa947c5a4b40376fc6b89d86bc93b1f8ebcbcf2c',
}


def table(folder, number, names, optional=()):
    path = folder / f'pwt110-{number}.xlsx'
    if get(path, f'https://dataverse.nl/api/access/datafile/{number}') != FILES[number]:
        raise ValueError(f'Checksum failed for {path}')
    data = records(path, 3)
    headers = next(data)
    columns = {h: k for k, h in headers.items()}
    keys = [columns[k] for k in names]
    values = {}
    for row in data:
        iso = row[columns['countrycode']]
        year = int(row[columns['year']])
        if iso in SAMPLE and year >= 1980 and all(k in row for k in keys):
            values[iso, year] = [float(row[k]) for k in keys] + [float(row[columns[k]]) if columns[k] in row else None for k in optional]
    return values


def extract(folder):
    categories = ['Nc_' + kind for kind in ('Struc', 'Mach', 'TraEq', 'Other')]
    detail = table(folder, 554029, categories + ['Np_Struc'], ['Ksh_Struc'])
    income = table(folder, 554022, ['v_gdp', 'v_gfcf'])
    main = table(folder, 554105, ['delta', 'rnna', 'rgdpna'])
    output = {}
    for iso in sorted(SAMPLE):
        years = [y for y in range(2021, 2024) if (iso, y) in detail and (iso, y) in main and (iso, y) in income]
        if not years:
            continue
        def utilization(key):
            peak = max(main[code, y][2] for code, y in main if code == iso and y <= key[1])
            return main[key][2] / peak

        def median(metric):
            return round(statistics.median(metric((iso, y)) for y in years), 9)
        def ratios(series):
            # Real growth relative to 2020, using the domestic stock index
            # or nominal structures divided by the matching deflator.
            reference = series((iso, 2020))
            return {y: round(series((iso, y)) / reference, 9) for y in range(1980, 2021, 10)
                    if (iso, y) in detail and (iso, y) in main}
        output[iso] = {
            'first': years[0], 'last': years[-1],
            'stockToGdp': median(lambda key: sum(detail[key][:4]) / income[key][0]),
            'active': median(utilization),
            'wear': median(lambda key: main[key][0]),
            'formation': median(lambda key: income[key][1] / income[key][0]),
            'structureShare': median(lambda key: detail[key][0] / sum(detail[key][:4])),
            'serviceShare': median(lambda key: detail[key][5]) if all(detail[iso, y][5] is not None for y in years) else None,
            'structures': ratios(lambda key: detail[key][0] / detail[key][4]),
            'capital': ratios(lambda key: main[key][1]),
            'output': ratios(lambda key: main[key][2]),
        }
    return output


if __name__ == '__main__':
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / '.cache/pwt'
    folder.mkdir(exist_ok=True, parents=True)
    data = extract(folder)
    (ROOT / 'data/history/capital.json').write_text(json.dumps(data, sort_keys=True, indent=2) + '\n')
    snapshot = {code: {k: v for k, v in row.items() if not isinstance(v, dict)} for code, row in data.items()}
    (OUTPUT / 'capital.json').write_text(json.dumps(snapshot, sort_keys=True, indent=2) + '\n')
    print(len(data), 'markets, missing', ' '.join(sorted(SAMPLE - set(data))))
    for field in ('stockToGdp', 'wear', 'structureShare', 'formation'):
        print(field, min((r[field], c) for c, r in data.items()),
              statistics.median(r[field] for r in data.values()), max((r[field], c) for c, r in data.items()))

