"""Preserve domestic earnings, occupation and price histories for tests.

Keep survey identifiers and break flags. A synthetic occupation premium
must never join salaries to headcounts from a different survey or year.
"""
import csv
import json
import math
import sys
import tempfile
from collections import defaultdict
from pathlib import Path
from statistics import median
from work import RATES, SPELLS, job_search, compatible

from archives import ROOT, SAMPLE, get
from benchmarks import SERIES, ILO
from history import extract, URL, FIRST, LAST

START = 1990
HASHES = {
    RATES: '0ea17a83ae5c9c5335e2fd286a5b1998bf4589ed4279fd20922c0835bab19cbc',
    SPELLS: 'da59fa4ef817bb82b6a4b40d831f760c73e11537b6fe8e3033933b1fce983974',
    'pay': '591e02f94912e0479c0e749ccbd301162a379c891a2e4c4267b26a92e8c5d673',
    'total': '38b67d19d484a16b29e21e593481a9acd07f5e12775834338e85e75e9727bd88',
    'workers': '7d86be40025107e2f9b6de9f7baba27cbd4e311f5633fadf04188a3b63c46cf3',
    'employees': '7a440184bb5e02191f220886ec0b922d7b83e845247552cf57849f039e082514',
}
# ILOSTAT T30 currency notes identify euro reports made outside the
# euro area, including EU-SILC household surveys.
EURO_REPORTS = {'CZE': 387, 'DNK': 388, 'HUN': 389, 'ISL': 390, 'NOR': 391,
                'POL': 392, 'ROU': 393, 'SRB': 394, 'SWE': 395}
WDI = {
    'exchange': ('PA.NUS.FCRF', '897cb6de86cf03bdbb69b596508f2775a289b4c04496f24bfbd8035289f1bdc5'),
    'cpi': ('FP.CPI.TOTL', '59db167ce005a7563f6deec87453585fc86f23cfa13beb605c1fbf10ccc14053'),
    'perWorker': ('SL.GDP.PCAP.EM.KD', 'ca520d1335b9c2309c5bb3d047c410f1e519000f74dd967795aee86f85c6aa24'),
}


def survey(series, path, rates):
    groups, definitions = defaultdict(dict), {}
    breaks = set()
    with path.open(encoding='utf-8-sig', newline='') as fp:
        for x in csv.DictReader(fp):
            iso = x['ref_area']
            if iso not in SAMPLE or x['sex'] != 'SEX_T' or not START <= int(x['time']) <= LAST:
                continue
            if series == 'total':
                if x['classif1'] != 'CUR_TYPE_LCU':
                    continue
                group = 0
            else:
                role = x['classif1']
                if not role.startswith('OCU_ISCO08_') or role[11:] not in '123456789' or len(role) != 12:
                    continue
                if series == 'pay' and x['classif2'] != 'CUR_TYPE_LCU':
                    continue
                group = int(role[11:])
            key = iso, x['source'], int(x['time'])
            notes = set(x['note_indicator'].split('_'))
            if x['obs_status'] == 'B' or any(n.startswith('I11:') for n in notes):
                breaks.add(key)
            if x['obs_status'] not in ('', 'B') or not x['obs_value']:
                continue
            value = float(x['obs_value'])
            if value <= 0 or not math.isfinite(value):
                continue
            if series in ('total', 'pay'):
                # Reported medians, real amounts and net pay cannot be
                # mixed with a nominal gross mean series.
                if notes.intersection(('T8:128', 'T9:131', 'T10:139')):
                    breaks.add(key)
                    continue
                year = key[2]
                if f'T30:{EURO_REPORTS.get(iso)}' in notes:
                    local = rates[iso][year-FIRST]
                    euro = rates['DEU'][year-FIRST]
                    if not local or not euro:
                        continue
                    value *= local / euro
                elif 'T30:405' in notes:
                    continue  # USD outside a dollar economy
                definitions[key] = sorted(n for n in notes if n.startswith(('T11:', 'T12:', 'T30:')))
            if group in groups[key]:
                raise ValueError(f'Ambiguous {key}, {group}, {series}')
            groups[key][group] = value
    previous = {}
    for key, definition in sorted(definitions.items()):
        source = key[:2]
        if source in previous and previous[source] != definition:
            breaks.add(key)
        previous[source] = definition
    return {k: [row[j] for j in sorted(row)] for k, row in groups.items()
            if len(row) == (1 if series == 'total' else 9)}, breaks


def main(directory):
    country = {iso: dict(observations=[]) for iso in sorted(SAMPLE)}
    sources, rates = {}, {}
    folder = directory / 'historical'
    folder.mkdir(exist_ok=True, parents=True)
    for name, (code, digest) in WDI.items():
        path = folder / (code + '.zip')
        get(path, URL.format(code))
        date, values = extract(path, code, digest)
        sources[name] = dict(series=code, sha256=digest, date=date)
        if name == 'exchange':
            rates = values
            continue
        for iso, row in values.items():
            country[iso][name] = row[START-FIRST:]
    def local_table(code):
        path = directory / (code + '.csv')
        digest = get(path, ILO.format(code))
        if digest != HASHES[code]:
            raise ValueError('Check the vintage of ' + code)
        sources[code] = dict(series=code, sha256=digest)
        return path

    rates_by_year, spells = job_search(local_table, START)
    for iso, hist in country.items():
        path = defaultdict(list)
        for (year, _), v in spells[iso].items():
            if compatible(v):
                path[year].append(v['MGE12'] / v['TOTAL'])
        search = {}
        for (year, _), rate in sorted(rates_by_year[iso].items()):
            if path[year]:
                if year in search:
                    raise ValueError(f'Ambiguous unemployment rate for {year}/{iso}')
                search[year] = [rate, median(path[year])]
        if search:
            hist['search'] = search
    data, broken = {}, {}
    for kind, code in SERIES.items():
        path = directory / (code + '.csv')
        digest = get(path, ILO.format(code))
        if digest != HASHES[kind]:
            raise ValueError('Check the vintage of ' + code)
        sources[kind] = dict(series=code, sha256=digest)
        data[kind], broken[kind] = survey(kind, path, rates)
    keys = set().union(*(table.keys() for table in data.values()), *broken.values())
    for key in sorted(keys):
        iso, source, year = key
        entry = dict(source=source, year=year)
        if key in data['total']:
            entry['mean'] = data['total'][key][0]
        if key in data['workers']:
            n = data['workers'][key]
            entry['officeShare'] = sum(n[:4]) / sum(n)
        if key in data['employees'] and key in data['pay']:
            n, pay = data['employees'][key], data['pay'][key]
            bill = [a*b for a, b in zip(n, pay)]
            entry.update(office=sum(bill[:4]) / sum(n[:4]), physical=sum(bill[4:]) / sum(n[4:]),
                         employeeShare=sum(n[:4]) / sum(n))
        if key in broken['workers']:
            entry['jobsBreak'] = True
        if key in broken['total']:
            entry['meanBreak'] = True
        if key in broken['pay'] or key in broken['employees']:
            entry['rolesBreak'] = True
        if len(entry) > 2:
            country[iso]['observations'].append(entry)
    result = dict(first=START, last=LAST, country=country, sources=sources)
    path = ROOT / 'data/history/wages.json'
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_text(json.dumps(result, sort_keys=True, separators=(',', ':'), allow_nan=False) + '\n')
    for key in ['mean', 'office', 'officeShare']:
        print(key, sum(key in row for c in country.values() for row in c['observations']), 'country-survey-years')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as temp:
        main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(temp))
