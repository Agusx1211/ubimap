"""Download ILOSTAT pay and employment, and aggregate equity domiciles.
Run with an optional directory of archived, unmodified CSVs to reproduce a vintage.
"""
import csv
import json
import sys
import tempfile
from collections import defaultdict
from pathlib import Path
from archives import ROOT, SAMPLE, OUTPUT, get
from history import extract, URL, FIRST

SERIES = {
    'pay': 'EAR_EMTA_SEX_OCU_CUR_NB_A',
    'total': 'EAR_EMTA_SEX_CUR_NB_A',
    'workers': 'EMP_TEMP_SEX_OCU_NB_A',
    'employees': 'EES_TEES_SEX_OCU_NB_A',
}
HOLDINGS = 'https://www.ishares.com/us/products/239600/ishares-msci-acwi-etf/latest-holdings.csv'
ILO = 'https://rplumber.ilo.org/data/indicator/?id={}&lang=en&type=code&format=csv'
# BLS CPI-U US city average. Arithmetic mean of available months. Oct 2025
# unavailable, 2026 through November. Rebase current private-consumption PPP.
CPI = dict(enumerate((255.657, 258.811, 270.970, 292.655, 304.702, 313.689, 321.943, 333.067), 2019))
LOCATIONS = {
    'United States': 'USA', 'Japan': 'JPN', 'United Kingdom': 'GBR', 'Canada': 'CAN',
    'Taiwan': 'TWN', 'China': 'CHN', 'Switzerland': 'CHE', 'France': 'FRA', 'Korea (South)': 'KOR',
    'Germany': 'DEU', 'India': 'IND', 'Australia': 'AUS', 'Netherlands': 'NLD', 'Spain': 'ESP',
    'Sweden': 'SWE', 'Italy': 'ITA', 'Brazil': 'BRA', 'Hong Kong': 'HKG', 'Denmark': 'DNK',
    'Singapore': 'SGP', 'South Africa': 'ZAF', 'Saudi Arabia': 'SAU', 'Belgium': 'BEL',
    'Israel': 'ISR', 'Finland': 'FIN', 'Mexico': 'MEX', 'United Arab Emirates': 'ARE',
    'Norway': 'NOR', 'Poland': 'POL', 'Thailand': 'THA', 'Malaysia': 'MYS', 'Ireland': 'IRL',
    'Austria': 'AUT', 'Kuwait': 'KWT', 'Greece': 'GRC', 'Qatar': 'QAT', 'Indonesia': 'IDN',
    'Portugal': 'PRT', 'Peru': 'PER', 'Chile': 'CHL', 'Turkey': 'TUR', 'Hungary': 'HUN',
    'New Zealand': 'NZL', 'Philippines': 'PHL', 'Colombia': 'COL', 'Czech Republic': 'CZE',
    'Egypt': 'EGY', 'Russian Federation': 'RUS',
}


def equities(directory):
    path = directory / 'holdings.csv'
    digest = get(path, HOLDINGS)
    values = defaultdict(float)
    with path.open(encoding='utf-8-sig', newline='') as file:
        title = next(file)
        if 'iShares MSCI ACWI ETF' not in title:
            raise ValueError('unexpected holdings file')
        date = next(csv.reader(file))[1]
        for line in file:
            if line.startswith('Ticker,'):
                break
        for row in csv.DictReader(file, fieldnames=next(csv.reader([line]))):
            if row['Asset Class'] == 'Equity':
                values[LOCATIONS[row['Location']]] += float(row['Market Value'].replace(',', ''))
    total = sum(values.values())
    covered = sum(v for code, v in values.items() if code in SAMPLE)
    if covered < .95 * total or covered <= 0:
        raise ValueError('partial equity snapshot')
    # Exclude securities carried at zero. Only positive weights enter the fund.
    weights = {k: round(v / covered, 12) for k, v in values.items() if k in SAMPLE and v > 0}
    print(f'{len(weights)} equity markets, {covered / total:.3%} of equity value')
    return dict(asOf=date, url=HOLDINGS, sha256=digest, coverage=covered / total, weights=weights)


OECD = ('https://sdmx.oecd.org/public/rest/data/OECD.CTP.TPS,DSD_TAX_CIT@DF_CIT,2.0/'
        '?startPeriod=2025&format=csvfilewithlabels')
TAX_FOUNDATION = 'https://taxfoundation.org/wp-content/uploads/2026/12/rates_final-2.csv'


def corporate_rates(directory):
    primary = directory / 'tax.csv'
    secondary = directory / 'rates.csv'
    hashes = {'OECD': get(primary, OECD), 'Tax Foundation': get(secondary, TAX_FOUNDATION)}
    rates = {}
    with secondary.open(encoding='utf-8-sig', newline='') as file:
        for r in csv.DictReader(file):
            key = r['iso_3']
            if key in SAMPLE and r['2025'] not in ('NA', ''):
                rates[key] = dict(percent=float(r['2025']), source='Tax Foundation', year=2025)
    with primary.open(encoding='utf-8-sig', newline='') as file:
        for r in csv.DictReader(file):
            key = r['REF_AREA']
            if (key in SAMPLE and r['MEASURE'] == 'CIT_C' and r['TARGETING'] == 'ST'
                    and r['SECTOR'] == 'S13' and r['OBS_VALUE'] and int(r['TIME_PERIOD']) in (2025, 2026)):
                y = int(r['TIME_PERIOD'])
                if key not in rates or y >= rates[key]['year']:
                    rates[key] = dict(percent=float(r['OBS_VALUE']), source='OECD', year=y)
    print(f'{len(rates)} statutory business tax rates, missing {sorted(SAMPLE - set(rates))}')
    return dict(sha256=hashes, country=rates, sources={'OECD': OECD, 'Tax Foundation': TAX_FOUNDATION})


def read_ilo(kind, path):
    groups = defaultdict(lambda: defaultdict(dict))
    with path.open(encoding='utf-8-sig', newline='') as file:
        for row in csv.DictReader(file):
            iso = row['ref_area']
            year = int(row['time'])
            if iso not in SAMPLE or row['sex'] != 'SEX_T' or year not in CPI or year == 2026:
                continue
            if row['obs_status'] in ('U', 'M') or not row['obs_value'] or float(row['obs_value']) <= 0:
                continue
            if kind == 'total':
                # Never rebase a median or previously deflated figure as
                # nominal mean pay. Full-time-only series are flagged.
                if set(row['note_indicator'].split('_')).intersection(('T8:128', 'T9:131', 'T10:139')):
                    continue
                if row['classif1'] != 'CUR_TYPE_PPP':
                    continue
                group = 'TOTAL'
            else:
                if kind == 'pay' and row['classif2'] != 'CUR_TYPE_PPP':
                    continue
                if not row['classif1'].startswith('OCU_ISCO08_'):
                    continue
                group = row['classif1'].split('_')[-1]
            record = groups[iso][year, row['source']]
            record[group] = float(row['obs_value'])
            if kind == 'total':
                tags = set(row['note_indicator'].split('_'))
                if 'T12:146' in tags:
                    record['scope'] = 'Full-time employees only.'
                if 'T12:1516' in tags:
                    record['scope'] = 'Wages expressed in full-time equivalents.'
    return groups


def complete(data):
    return {k: [v[str(i)] for i in range(1, 10)] for k, v in data.items()
            if all(str(i) in v for i in range(1, 10))}


def employee_premium(n, pay):
    if len(n) != 9 or len(pay) != 9 or min(n + pay) <= 0:
        raise ValueError('Expected positive values for all nine occupations')
    amounts = [a*b for a, b in zip(n, pay)]
    ratio = (sum(amounts[:4]) / sum(n[:4])) / (sum(amounts[4:]) / sum(n[4:]))
    return dict(premium=round(ratio, 6), employeeOfficeFraction=round(sum(n[:4]) / sum(n), 6))


def national_reports(directory, result, hashes):
    # Input figures audited against the links in each record. Keep the
    # local nominal amounts so conversions can be audited independently.
    path = ROOT / 'data/history/earnings.json'
    reports = json.loads(path.read_text())
    code = 'PA.NUS.PRVT.PP'
    digest = '183ed08092e90ca8a0f18be63e1b2148cf05296487932aad09e052611969c8dc'
    archive = directory / 'historical' / (code + '.zip')
    archive.parent.mkdir(parents=True, exist_ok=True)
    get(archive, URL.format(code))
    _, parity = extract(archive, code, digest)
    hashes[code] = digest
    for iso, r in reports.items():
        year = r['year']
        row = result.setdefault(iso, {})
        if year <= row.get('payYear', 0) or not r['links'] or iso not in SAMPLE:
            raise ValueError(f'Review the source or a newer ILOSTAT observation for {iso}')
        if len({'annual', 'monthly', 'weekly'} & r.keys()) != 1:
            raise ValueError(f'Ambiguous income unit for {iso}')
        if 'weekly' in r:
            amount = 52 * sum(r['weekly']) / len(r['weekly'])
        elif 'annual' in r:
            amount = r['annual']
        else:
            amount = r['monthly'] * 12
        local = parity[iso][year - FIRST]
        if not local or local <= 0 or amount <= 0:
            raise ValueError(f'Missing local price or earnings data for {iso}')
        row.update(monthlyPPP=round(amount / 12 / local, 5), payYear=year, paySource=r['agency'],
                   source=dict(agency=r['agency'], scope=r['scope'], links=r['links']),
                   annual2026=round(amount / local * CPI[2026] / CPI[year], 2))
        if 'employees' in r:
            row.update(**employee_premium(r['employees'], r['wages']), splitYear=year,
                       splitSource=r['agency'], countsSource=r['agency'], splitAgency=r['agency'])
    print(f'{len(reports)} local reports at World Bank household consumption parity')


def earnings(directory):
    hashes, tables = {}, {}
    for kind, series in SERIES.items():
        path = directory / f'{series}.csv'
        hashes[series] = get(path, ILO.format(series))
        tables[kind] = read_ilo(kind, path)
    result = {}
    for iso in sorted(SAMPLE):
        population = complete(tables['workers'][iso])
        wages = complete(tables['pay'][iso])
        counts = complete(tables['employees'][iso])
        row = {}
        if population:
            (year, src), n = max(population.items(), key=lambda item: (item[0][0], item[0] in wages, item[0][1]))
            row.update(officeFraction=round(sum(n[:4]) / sum(n), 6), jobsYear=year, jobsSource=src)
        matched = [k for k in population.keys() & counts.keys()
                   if sum(counts[k]) <= sum(population[k]) * 1.00001]
        if matched:
            y, s = max(matched)
            employees = sum(counts[y, s])
            row.update(employeeFraction=round(min(1, employees / sum(population[y, s])), 6),
                       employmentYear=y, employmentSource=s)
        # Within each comparison, keep all nine pay observations together
        # and weight by the same year's employee counts. Prefer matching surveys.
        pairs = [(y, s == t, s, t) for y, s in wages for z, t in counts if y == z]
        if pairs:
            y, _, source, cnt = max(pairs)
            n, pay = counts[y, cnt], wages[y, source]
            row.update(**employee_premium(n, pay), splitYear=y, splitSource=source, countsSource=cnt)
        totals = tables['total'][iso]
        # MDG BX:220 reports just 0.43 PPP dollars per month in 2022.
        # Unresolved scale, so use only its dimensionless within-series ratios.
        if totals and not (iso == 'MDG' and max(totals) == (2022, 'BX:220')):
            (y, src), v = max(totals.items(), key=lambda x: (x[0][0], x[0] in wages, x[0][1]))
            if 'scope' in v:
                row['source'] = dict(agency='ILOSTAT', scope=v['scope'], links=['https://ilostat.ilo.org/data/'])
            row.update(monthlyPPP=v['TOTAL'], payYear=y, paySource=src,
                       annual2026=round(12 * v['TOTAL'] * CPI[2026] / CPI[y], 2))
        if row:
            result[iso] = row
    national_reports(directory, result, hashes)
    for field in ('annual2026', 'premium', 'officeFraction'):
        print(f'{field}: {sum(field in r for r in result.values())}/{len(SAMPLE)}')
    return dict(sha256=hashes, country=result)


TAX_CURVES = ('https://sdmx.oecd.org/public/rest/data/OECD.CTP.TPS,DSD_TAX_WAGES_DECOMP@DF_TW_DECOMP,2.1/'
              '.GWE+EESSC+IT_CG+IT_LG.XDC.S_C0...A?startPeriod=2025&endPeriod=2025&format=csvfile')


def payroll(directory):
    """OECD Taxing Wages. Personal tax and employee contributions in
    national currency are negative flows in the decomposition tables.
    Keep the income grid as fractions of average gross pay. Exclude
    employer contributions and family benefits from take-home pay.
    """
    filename = directory / 'earntax.csv'
    digest = get(filename, TAX_CURVES)
    items = defaultdict(lambda: defaultdict(dict))
    with filename.open(encoding='utf-8-sig', newline='') as file:
        for record in csv.DictReader(file):
            iso = record['REF_AREA']
            if iso not in SAMPLE:
                continue
            if (record['HOUSEHOLD_TYPE'], record['TIME_PERIOD'], record['UNIT_MEASURE']) != ('S_C0', '2025', 'XDC'):
                raise ValueError('check the OECD reporting basis')
            step = int(record['INCOME_PRINCIPAL'][2:])
            items[iso][step][record['MEASURE']] = float(record['OBS_VALUE'])
    result = {}
    for iso, table in sorted(items.items()):
        rates = []
        for step in range(50, 251):
            x = table[step]
            gross = x['GWE']
            if abs(gross / table[100]['GWE'] - step / 100) > 0.0001:
                raise ValueError(f'check gross pay for {iso}')
            rates.append(round(-(x['IT_CG'] + x['IT_LG'] + x['EESSC']) / gross, 7))
        result[iso] = {'rates': rates, 'lowContributions': round(-table[50]['EESSC'] / table[50]['GWE'], 7)}
    print(f'{len(result)} OECD personal tax schedules, {201 * len(result):,} observations')
    return {'source': TAX_CURVES, 'year': 2025, 'sha256': digest, 'country': result}


def main(directory):
    directory.mkdir(exist_ok=True, parents=True)
    OUTPUT.mkdir(exist_ok=True, parents=True)
    for name, result in [('equity', equities(directory)), ('pay', earnings(directory)), ('tax', corporate_rates(directory))]:
        (OUTPUT / f'{name}.json').write_text(json.dumps(result, sort_keys=True, indent=2) + '\n')
    (OUTPUT / 'payroll.json').write_text(json.dumps(payroll(directory), sort_keys=True, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as work:
        main(Path(sys.argv[1] if len(sys.argv) > 1 else work))
