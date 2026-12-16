"""Annual fuels in primary EJ. Annual production and economically recoverable
reserves are separate. Resources exclude the proved reserve category.
BGR Energiedaten 2025, A-3, A-8, A-15, A-23, A-30 and EIA INTL, 2024.
"""
import hashlib
import json
import sys
import tempfile
from http.cookiejar import CookieJar
from pathlib import Path
from urllib.request import build_opener, HTTPCookieProcessor
from zipfile import ZipFile

from archives import OUTPUT, SAMPLE, get
from metals import PINK
from workbooks import NAMES, records

BGR = ('https://www.bgr.bund.de/DE/Themen/Rohstoffe/Downloads/Downloads_EN/'
       'Energiedaten/energiedaten_2025.xlsx?__blob=publicationFile&v=1')
BGR_SHA = '9feb211b33e44f5f9167867cb81963a8a1873bdc8e8295a942cededa71e65ba8'
EIA = 'https://api.eia.gov/bulk/INTL.zip'
EIA_SHA = '2a79be689b8d93787745b129630b1a5a97365ecb4528381d02da490264628857'
ALIASES = {
    'Algerien': 'DZA', 'Argentinien': 'ARG', 'Australien': 'AUS', 'Bangladesch': 'BGD',
    'Belgien': 'BEL', 'Bolivien': 'BOL', 'Botsuana': 'BWA', 'Brasilien': 'BRA', "Côte d'Ivoire": 'CIV',
    'Deutschland': 'DEU', 'Dominikanische Republik': 'DOM', 'Dänemark': 'DNK', 'Estland': 'EST',
    'Frankreich': 'FRA', 'Griechenland': 'GRC', 'Indien': 'IND', 'Indonesien': 'IDN', 'Irak': 'IRQ',
    'Irland': 'IRL', 'Italien': 'ITA', 'Jemen': 'YEM', 'Jordanien': 'JOR', 'Kambodscha': 'KHM',
    'Kanada': 'CAN', 'Kasachstan': 'KAZ', 'Katar': 'QAT', 'Kenia': 'KEN', 'Kolumbien': 'COL',
    'Kongo, Demokratische Republik': 'COD', 'Korea, Republik': 'KOR', 'Kuba': 'CUB',
    'Madagaskar': 'MDG', 'Marokko': 'MAR', 'Mexiko': 'MEX', 'Mongolei': 'MNG', 'Mosambik': 'MOZ',
    'Neuseeland': 'NZL', 'Niederlande': 'NLD', 'Norwegen': 'NOR', 'Papua-Neuguinea': 'PNG',
    'Philippinen': 'PHL', 'Polen': 'POL', 'Ruanda': 'RWA', 'Rumänien': 'ROU', 'Russische Föderation': 'RUS',
    'Sambia': 'ZMB', 'Saudi-Arabien': 'SAU', 'Schweden': 'SWE', 'Serbien': 'SRB', 'Spanien': 'ESP',
    'Südafrika': 'ZAF', 'Tansania': 'TZA', 'Tschechien': 'CZE', 'Türkei': 'TUR', 'Ungarn': 'HUN',
    'Usbekistan': 'UZB', 'Vereinigte Arabische Emirate': 'ARE', 'Vereinigte Staaten': 'USA',
    'Vereinigtes Königreich': 'GBR', 'Ägypten': 'EGY', 'Äthiopien': 'ETH', 'Österreich': 'AUT',
}
CODES = {**NAMES, **ALIASES}
KINDS = ['oil', 'gas', 'coal']
KEYS = {'INTL.4415-2-QBTU.A': 'oil', 'INTL.4413-2-QBTU.A': 'gas', 'INTL.4411-2-QBTU.A': 'coal'}


ELECTRICITY = {'INTL.32-12-BKWH.A': 'oil', 'INTL.31-12-BKWH.A': 'gas', 'INTL.30-12-BKWH.A': 'coal'}


def amount(raw):
    value = raw.strip()
    if value in ('–', 'k. A.'):
        return 0
    if value.startswith('<'):
        return float(value[1:].replace(',', '.')) / 2
    return float(value)


def extract(book):
    # Use the per-fuel implied EJ conversion from A-3, consistent with the
    # source's production basis. Lignite has a lower energy density.
    energy = next(row for row in records(book, 5) if row['A'] == 'Welt')
    result = {iso: {key: [0., 0., 0.] for key in KINDS} for iso in sorted(SAMPLE | {'world'})}
    for page, key, column, values in [(10, 'oil', 'B', 'CEF'), (18, 'gas', 'C', 'CEF'),
                                      (27, 'coal', 'D', 'CDE'), (35, 'coal', 'E', 'CDE')]:
        rows = list(records(book, page))
        world = next(row for row in rows if row.get('B') == 'Welt')
        factor = float(energy[column]) / float(world['C'])
        seen = set()
        for row in rows:
            name = row.get('B', '').strip()
            iso = 'world' if name == 'Welt' else CODES.get(name)
            if iso is None:
                continue
            if iso in seen:
                raise ValueError(f'Duplicate {iso} in table {page}')
            seen.add(iso)
            for i, col in enumerate(values):
                result[iso][key][i] += factor * amount(row[col])
    return result


def demand(archive, countries):
    # Two geographies may have the same ISO label. Keep the primary
    # national series. Petroleum includes other liquid fuels.
    seen = set()
    revised = []
    electricity = {iso: {} for iso in countries}
    with ZipFile(archive) as z, z.open('INTL.txt') as lines:
        for line in lines:
            if b'"series_id":"INTL.7-6-BWA-MST.A"' in line:
                # Botswana's BGR hard-coal reserves are unavailable. Use
                # EIA short tons, converted at the table A-3 heat content.
                estimate = dict(json.loads(line)['data'])['2024'] * 0.90718474 * 194.8 / 8038.7
                countries['BWA']['coal'][1] = estimate
                countries['BWA']['coal'][2] -= estimate
                revised.append(['BWA', 'coal', 'INTL.7-6-BWA-MST.A'])
            if b'-BKWH.A"' in line and b'"series_id"' in line:
                x = json.loads(line)
                code = x.get('geoset_id')
                if code in ELECTRICITY and x.get('geography') in SAMPLE and x['series_id'] == code.replace('BKWH', x['geography'] + '-BKWH'):
                    reported = dict(x['data']).get('2024')
                    if isinstance(reported, (int, float)):
                        electricity[x['geography']][ELECTRICITY[code]] = round(max(0, reported), 8)
            if b'-2-QBTU.A"' not in line or b'"geoset_id"' not in line:
                continue
            x = json.loads(line)
            iso = x.get('geography')
            code = x['geoset_id']
            if iso not in SAMPLE or code not in KEYS or x['series_id'] != code.replace('QBTU', iso + '-QBTU'):
                continue
            v = dict(x['data']).get('2024')
            if v is None or v in ('NA', '--'):
                continue
            if (iso, code) in seen:
                raise ValueError(f'Duplicate {iso} in series {code}')
            seen.add((iso, code))
            countries[iso][KEYS[code]].append(max(0, float(v)) * 1.055055853)
    missing = []
    for iso, row in countries.items():
        for key in KINDS:
            if len(row[key]) == 3:
                row[key].append(0)
                missing.append([iso, key])
    if len(revised) != 1:
        raise ValueError('Missing BWA replacement')
    for iso, row in countries.items():
        for key in KINDS:
            x = row[key]
            if x[0] > x[1]:
                # At least one observed year can be supplied. Flag instead
                # of inferring a decades-long reserve from a small flow.
                x[2] = max(0, x[2] - (x[0] - x[1]))
                x[1] = x[0]
                revised.append([iso, key, 'One year of observed production'])
    return missing, revised, electricity


def weighted(*observations):
    return (3 * sum(observations[:3]) + sum(observations[3:])) / 11


def main(directory):
    book = directory / 'bgr.xlsx'
    archive = directory / 'INTL.zip'
    if not book.exists():
        session = build_opener(HTTPCookieProcessor(CookieJar()))
        with session.open(BGR, timeout=100) as response:
            book.write_bytes(response.read())
    if hashlib.sha256(book.read_bytes()).hexdigest() != BGR_SHA or get(archive, EIA) != EIA_SHA:
        raise ValueError('Fuel tables have changed. Check release year and column definitions.')
    countries = extract(book)
    world = countries.pop('world')
    missing, revised, electricity = demand(archive, countries)
    # $/GJ. January through November 2026 quotes, equal weight for each
    # benchmark. Gas regions have very different transport costs, so use a
    # geometric mean to avoid letting an expensive region set the whole price.
    coal = (weighted(122.3, 135.4, 138.1, 152.3, 146.4) + weighted(91.9, 95.6, 97.1, 100, 100.8)) / 2
    gas = (weighted(4.75, 2.95, 2.87, 2.96, 2.94) * weighted(13.63, 15.58, 21.53, 28.5, 28.37)
           * weighted(11.41, 13.44, 15.12, 16.20, 16.66)) ** (1 / 3)
    price = dict(oil=weighted(75.7, 95.3, 88.9, 108.5, 90.8) / 6.12, gas=gas / 1.055055853,
                 coal=coal / (6_000 * 4.1868 / 1_000))
    for key in KINDS:
        coverage = sum(row[key][0] for row in countries.values()) / world[key][0]
        consumers = sum(row[key][3] > 0 for row in countries.values())
        print(f'{key}: {coverage:.1%} of world production, {consumers} consumer countries, ${price[key]:.2f}/GJ')
        if not (0.75 < coverage <= 1):
            raise ValueError('Check producer coverage')
    for row in countries.values():
        for key in KINDS:
            row[key] = [round(x, 8) for x in row[key]]
    doc = dict(source='BGR Energiedaten 2025, Hannover, 2026, tables A-3, A-8, A-15, A-23 and A-30',
               doi='10.25928/es-2025-tab', bgr=BGR, bgrSha256=BGR_SHA, eia=EIA, eiaSha256=EIA_SHA,
               consumptionIndicators=KEYS, electricityIndicators=ELECTRICITY, pricesSource=PINK, priceMonths='2026-01 through 2026-11',
               year=2024, units='EJ', columns=['production', 'reserves', 'resources', 'consumption'],
               pricesUsdPerGj=price, world=world, missingConsumption=missing, revisedReserves=revised, country=countries,
               fossilElectricityTwh=electricity)
    print(f'{len(missing)} unavailable consumption series')
    (OUTPUT / 'fuels.json').write_text(json.dumps(doc, separators=(',', ':'), ensure_ascii=False) + '\n')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tmp))
