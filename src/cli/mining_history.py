"""Annual world quantities and prices for timing tests, plus USGS
commissioning estimates. Preserve the country-level capacity observations
and units independently of the WMD price-weighted opening account."""
import csv
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from urllib.parse import quote

from archives import OUTPUT, ROOT, get
from workbooks import records

MINES = [
    ('iron ore', 'BJ'), ('aluminium, primary', 'BI'), ('copper, mine', 'BK'),
    ('nickel, mine', 'BN'), ('lead, mine', 'BL'), ('tin, mine', 'BM'), ('zinc, mine', 'BO'),
]
BGS = 'https://ogcapi.bgs.ac.uk/collections/world-mineral-statistics/items?f=csv&limit=12000&bgs_statistic_type_trans=Production&bgs_commodity_trans='
# The API is live and returns rows in different orders. Verify the
# 55 annual aggregates for each metal at whole-tonne precision.
BGS_TOTALS = {
    'aluminium': '1d750ea7bf03bb5a5e87dbc40b5a7d8382a3c7bec9aa1fe9e8b0a00c856bdab8',
    'iron': 'cbc6e1c369ce8c242d7d2d2d9dbdd41fc0b2c51d2f0ba8fdb5553743dabcc228',
    'nickel': '045e53b8ab83e7a5019734bec01419c9b2a6a7521a28fa59fff498015817188d',
    'zinc': 'b3788b4078af5453dc063ba7c24350ffafd9056fb84611ada870fb6f74523647',
    'copper': 'cc87ed8acd3a5035f309a5529fdc81fdcf4430b7a6b0c24241482e0a9307f4f8',
    'lead': '244629edc4b04e458bb2c0ef740c176b40012b8cf737c04ad9ce70af1098cb35',
    'tin': '8a4addde1d1e1f8ff050c8c141f23d8d2e17cf71c8f28fc61c2b2dea88b8895f'
}
PINK = 'https://thedocs.worldbank.org/en/doc/74e8be41ceb20fa0da750cda2f6b9e4e-0050012026/related/CMO-Historical-Data-Annual.xlsx'
ANNUAL = {
    'pink2026.xlsx': (PINK, '5798244121c5dac2bb6254cab7a3b3f7fce13c26c96ad0f9b3f8b835c98e46bc'),
    'aluminum.pdf': ('https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-aluminum.pdf',
                     '2995b3e9e412eed53a9b565743dd8696a7fc0ae10e7f2d95266511a10b1fee30'),
    'historical/usgs2026.csv': (
        'https://www.sciencebase.gov/catalog/file/get/6a56415b1ba49bc3f3161cc4?f=__disk__f7%2F38%2Fb3%2Ff738b3777299b69ce43605ed7963be2a7b16e827',
        '2cbe281fa3e6a8f9c3cd0c02c79d3a3c72d704f4f94a594456064f08516da2f1'),
    'historical/usgs2025.csv': (
        'https://www.sciencebase.gov/catalog/file/get/67b8b168d34e1a2e835b7e6c?f=__disk__f8%2Ff5%2Fa4%2Ff8f5a4708b3451cd0ffcec730f3debdd5f1bf77d',
        'b57e6ffce82a1956fcfe3d6e92b7f9e58b0d731d595cbad47215f5f223bba182'),
}
# USGS MCS 2026 p. 2, production and corresponding year-end smelter
# capacity, estimated 2025, thousand metric tonnes.
ALUMINIUM = {
    'USA': [660, 1310], 'AUS': [1500, 1730], 'BHR': [1600, 1620], 'BRA': [1200, 1280],
    'CAN': [3300, 3310], 'CHN': [45000, 45000], 'ISL': [750, 880], 'IND': [4200, 4200],
    'MYS': [1100, 1080], 'NOR': [1300, 1460], 'RUS': [3900, 4080], 'ARE': [2700, 2790],
    'other': [7000, 11000],
}
COUNTRIES = {
    'Canada': 'CAN', 'Kazakhstan': 'KAZ', 'Mexico': 'MEX', 'Australia': 'AUS', 'Indonesia': 'IDN',
    'Russia': 'RUS', 'Zambia': 'ZMB', 'United States': 'USA', 'China': 'CHN',
    'Peru': 'PER', 'Congo (Kinshasa)': 'COD', 'Chile': 'CHL', 'Rest of the world': 'other',
}


def output(path, commodity):
    key = commodity.split(',')[0].split()[0]
    file = path / ('bgs-' + key + '.csv')
    get(file, BGS + quote(commodity))
    amounts = {y: 0. for y in range(1970, 2025)}
    with file.open(encoding='utf-8-sig', newline='') as stream:
        seen = set()
        for row in csv.DictReader(stream):
            y = int(row['year'][:4])
            if y not in amounts:
                continue
            if (row['synthetic_id'] in seen or row['bgs_commodity_trans'] != commodity
                    or row['bgs_statistic_type_trans'] != 'Production' or not row['units'].startswith('tonnes')):
                raise ValueError(f'Unexpected BGS observation in {commodity}')
            seen.add(row['synthetic_id'])
            amounts[y] += float(row['quantity'] or 0)
    tonnes = [round(x) for x in amounts.values()]
    if hashlib.sha256(','.join(map(str, tonnes)).encode()).hexdigest() != BGS_TOTALS[key]:
        raise ValueError(f'BGS {key} totals have changed. Check for revisions or missing records.')
    return tonnes


def outlook(path, edition, commodity):
    with (path / f'usgs{edition}.csv').open(encoding='utf-8-sig', newline='') as stream:
        rows = [r for r in csv.DictReader(stream) if r['Mineral_Commodity'] == commodity]
    capacity = {}
    countries = {}
    for row in rows:
        year = int(row['Year'])
        region = row['Geographic_Region']
        if region == 'World' and row['Data_type'] == 'Capacity' and year >= 2025:
            if row['Unit_MEAS'].lower() != 'thousand metric tons':
                raise ValueError(row)
            capacity[year] = float(row['Quantity'])
        if commodity == 'Copper' and year == 2025 and region != 'World':
            iso = COUNTRIES.get(region, 'other')
            k = ['Production', 'Capacity'].index(row['Data_type'])
            countries.setdefault(iso, [0., 0.])[k] += float(row['Quantity'])
    if len(capacity) != edition - 2020 or sorted(capacity) != list(range(2025, edition + 5)):
        raise ValueError('Missing world capacity estimate')
    return countries, [capacity[y] for y in sorted(capacity)]


def run(root):
    path = root / 'historical'
    path.mkdir(parents=True, exist_ok=True)
    for name, (url, sha) in ANNUAL.items():
        if get(root / name, url) != sha:
            raise ValueError(f'Check release for {name}')
    data = list(records(root / 'pink2026.xlsx', 4))
    if 'real 2010 US dollars' not in data[1]['A']:
        raise ValueError('Wrong price sheet')
    real = {int(r['A']): r for r in data[6:]}
    series = []
    for commodity, field in MINES:
        price = [float(real[y][field]) for y in range(1970, 2026)]
        series.append(dict(commodity=commodity, production=output(path, commodity), price=price))
    copper, copper_outlook = outlook(path, 2026, 'Copper')
    _, lithium_outlook = outlook(path, 2025, 'Lithium')
    if len(copper) != 13 or abs(sum(x[1] for x in copper.values()) - copper_outlook[0]) > 0.01:
        raise ValueError('Copper capacity does not match the global total')
    history = ROOT / 'data/history/metals.json'
    history.write_text(json.dumps(dict(start=1970, series=series), separators=(',', ':')) + '\n')
    stocks = dict(copper=copper, aluminium=ALUMINIUM, worldCopper=copper_outlook, worldLithium=lithium_outlook)
    (OUTPUT / 'mine-capacity.json').write_text(json.dumps(stocks, sort_keys=True, indent=1) + '\n')
    print(f'{len(series)} metals, 1970–2024 production and 1970–2025 real prices')
    print(f'World copper capacity {copper_outlook} kt. Lithium {lithium_outlook} kt.')


if __name__ == '__main__':
    if len(sys.argv) > 1:
        run(Path(sys.argv[1]))
    else:
        with tempfile.TemporaryDirectory() as temp:
            run(Path(temp))
