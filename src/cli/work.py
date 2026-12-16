"""Employee schedules and unemployment stocks. No future survey rows."""
import csv
import json
import sys
import tempfile
from collections import defaultdict
from pathlib import Path
from statistics import median

from archives import SAMPLE, OUTPUT, get
from benchmarks import ILO, read_ilo, complete

RATES = 'UNE_2EAP_SEX_AGE_RT_A'
SPELLS = 'UNE_TUNE_SEX_AGE_DUR_NB_A'
HOURS = 'HOW_XEES_SEX_OCU_NB_A'
EMPLOYEES = 'EES_TEES_SEX_OCU_NB_A'
WEEK = 'HOW_2EMP_SEX_NB_A'


def unemp(path, first=2019):
    with path.open(encoding='utf-8-sig', newline='') as file:
        for row in csv.DictReader(file):
            if row['ref_area'] not in SAMPLE or row['sex'] != 'SEX_T' or row['classif1'] != 'AGE_YTHADULT_YGE15':
                continue
            if row['obs_status'] in ('U', 'M') or not row['obs_value'] or int(row['time']) not in range(first, 2026):
                continue
            yield row


def job_search(table, first):
    rates = defaultdict(dict)
    for row in unemp(table(RATES), first):
        rates[row['ref_area']][int(row['time']), row['source']] = float(row['obs_value']) / 100
    durations = defaultdict(lambda: defaultdict(dict))
    for row in unemp(table(SPELLS), first):
        if not row['classif2'].startswith('DUR_AGGREGATE_'):
            continue
        durations[row['ref_area']][int(row['time']), row['source']][row['classif2'][14:]] = float(row['obs_value'])

    return rates, durations


def compatible(x):
    return (all(k in x for k in ('TOTAL', 'MLT6', 'MGE6LT12', 'MGE12')) and x['TOTAL'] > 0 and
            .98 < (x['MLT6'] + x['MGE6LT12'] + x['MGE12']) / x['TOTAL'] < 1.02 and 0 <= x['MGE12'] < x['TOTAL'])


def main(directory):
    hashes = {}

    def table(key):
        path = directory / (key + '.csv')
        hashes[key] = get(path, ILO.format(key))
        return path

    rates, durations = job_search(table, 2019)
    weekly = defaultdict(dict)
    with table(WEEK).open(encoding='utf-8-sig', newline='') as file:
        for row in csv.DictReader(file):
            iso, year = row['ref_area'], int(row['time'])
            if iso in SAMPLE and year in range(2019, 2026) and row['sex'] == 'SEX_T' and row['obs_value']:
                weekly[iso][year, row['source']] = float(row['obs_value'])
    hours = read_ilo('hours', table(HOURS))
    headcount = read_ilo('count', table(EMPLOYEES))
    sample = {}
    for iso in sorted(SAMPLE):
        sample[iso] = r = {}
        if rates[iso]:
            year, src = max(rates[iso])
            r.update(unemployment=round(rates[iso][year, src], 6), rateYear=year, rateSource=src)
        valid = {k: v for k, v in durations[iso].items()
                 if compatible(v)}
        if valid:
            year, src = max(valid)
            v = valid[year, src]
            r.update(longTerm=round(v['MGE12'] / v['TOTAL'], 6), durationYear=year, durationSource=src)
        # Keep the nine occupations and their head counts from one survey.
        hours_by_job, counts = complete(hours[iso]), complete(headcount[iso])
        pairs = hours_by_job.keys() & counts.keys()
        if pairs:
            year, src = max(pairs)
            n, h = counts[year, src], hours_by_job[year, src]
            total = [v*t for v, t in zip(n, h)]
            r.update(office=round(sum(total[:4]) / sum(n[:4]), 3),
                     physical=round(sum(total[4:]) / sum(n[4:]), 3),
                     hoursYear=year, hoursSource=src)
        if weekly[iso]:
            year, src = max(weekly[iso])
            r.update(week=weekly[iso][year, src], weekYear=year, weekSource=src)
    for field in ('unemployment', 'longTerm', 'office', 'physical', 'week'):
        data = [v[field] for v in sample.values() if field in v]
        print(f'{field}: {len(data)}/{len(SAMPLE)}, range {min(data):.3f}–{max(data):.3f}, median {median(data):.3f}')
    out = dict(source=ILO, sha256=hashes, country=sample)
    (OUTPUT / 'work.json').write_text(json.dumps(out, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as work:
        main(Path(sys.argv[1] if len(sys.argv) > 1 else work))
