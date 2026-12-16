"""Join wage dispersion, employee pay and employee counts within surveys."""
import csv
import json
import sys
import tempfile
from collections import defaultdict
from pathlib import Path

from archives import ROOT, SAMPLE, get
from benchmarks import ILO, complete

# Dimensionless statistics use only one survey's local currency in each ratio.
SERIES = {
    'mean': ('EAR_EMTA_SEX_CUR_NB_A', '38b67d19d484a16b29e21e593481a9acd07f5e12775834338e85e75e9727bd88'),
    'median': ('EAR_EMTM_SEX_CUR_NB_A', '1778dcfcd6a125729d61cdd46575944422db2a6c24780f5391593ab69f6b545c'),
    'gini': ('EAR_EMTG_SEX_NB_A', '73d45229c72445a62e936377a8fae08fe6173b457fc550af17c9cb7e09617aa3'),
    'jobs': ('EES_TEES_SEX_OCU_NB_A', '7a440184bb5e02191f220886ec0b922d7b83e845247552cf57849f039e082514'),
    'meanRole': ('EAR_EMTA_SEX_OCU_CUR_NB_A', '591e02f94912e0479c0e749ccbd301162a379c891a2e4c4267b26a92e8c5d673'),
    'medianRole': ('EAR_EMTM_SEX_OCU_CUR_NB_A', '954e2413f1151d00b6076c46a858ad0c034163c78443775c9f3b270984f6a548'),
    'giniRole': ('EAR_EMTG_SEX_OCU_NB_A', 'a2100a4a64698a419690b5d7a5c4ce182703a5ef4e031ba3a85e6f8ef5b7990d'),
}

DECILES = 'https://sdmx.oecd.org/public/rest/data/OECD.ELS.SAE,DSD_EARNINGS@DEC_I,1.0/?startPeriod=2010&format=csvfilewithlabels'
OECD_SHA = '4a4d41f326d7e72c2055e3daa99e407c847276fef3bb49733614e8a16a288e32'


def survey(root, kind, series, digest, breaks, scopes):
    path = root / (series + '.csv')
    if get(path, ILO.format(series)) != digest:
        raise ValueError(f'Check revisions to {series}')
    grouped = 'OCU' in series
    obs = defaultdict(dict)
    with path.open(encoding='utf-8-sig', newline='') as f:
        for r in csv.DictReader(f):
            iso, year, source = r['ref_area'], int(r['time']), r['source']
            if iso not in SAMPLE or r['sex'] != 'SEX_T' or not 1990 <= year <= 2025:
                continue
            if 'CUR' in series and r['classif2' if grouped else 'classif1'] != 'CUR_TYPE_LCU':
                continue
            if not r['obs_value'] or r['obs_status'] in ('U', 'M') or float(r['obs_value']) <= 0:
                continue
            tags = set(r['note_indicator'].split('_'))
            if tags.intersection({'T9:131', 'T10:139'}) or (kind.startswith('mean') and 'T8:128' in tags):
                continue
            group = 'all'
            if grouped:
                if not r['classif1'].startswith('OCU_ISCO08_'):
                    continue
                group = r['classif1'].split('_')[-1]
                if group not in set('123456789'):
                    continue
            key = iso, year, source
            if r['obs_status'] == 'B' or any(n.startswith('I11:') for n in tags):
                breaks.add(key)
            scopes[key].update(n for n in tags if n.startswith(('T11:', 'T12:', 'T30:')))
            obs[key][group] = float(r['obs_value'])
    return complete(obs) if grouped else {k: v['all'] for k, v in obs.items()}


def deciles(root):
    path = root / 'deciles.csv'
    if get(path, DECILES) != OECD_SHA:
        raise ValueError('Check revisions to OECD earnings ratios')
    tab = defaultdict(dict)
    with path.open(encoding='utf-8-sig', newline='') as f:
        for r in csv.DictReader(f):
            if r['REF_AREA'] in SAMPLE and r['SEX'] == '_T' and r['OBS_VALUE']:
                tab[r['REF_AREA'], int(r['TIME_PERIOD'])][r['AGGREGATION_OPERATION']] = float(r['OBS_VALUE'])
    result = {}
    for iso, year in sorted(tab):
        v = tab[iso, year]
        if 'D9_5' in v and 'D5_1' in v and 2019 <= year <= 2025:
            result[iso] = {'year': year, 'upper': v['D9_5'], 'lower': v['D5_1']}
    return result


def import_data(root):
    root.mkdir(exist_ok=True, parents=True)
    breaks, scopes = set(), defaultdict(set)
    t = {name: survey(root, name, *file, breaks, scopes) for name, file in SERIES.items()}
    wages = t['meanRole'].keys() & t['medianRole'].keys() & t['giniRole'].keys()
    totals = t['mean'].keys() & t['median'].keys() & t['gini'].keys()
    counts = defaultdict(list)
    for iso, year, source in t['jobs']:
        counts[iso, year].append(source)
    rows = []
    for k in sorted(totals | wages):
        iso, year, source = k
        r = {'iso': iso, 'year': year, 'source': source}
        if k in totals:
            r.update(ratio=t['median'][k] / t['mean'][k], gini=t['gini'][k])
        if k in wages and counts[iso, year]:
            # Prefer the same survey. Keep a second source visible if
            # employee counts for that year come from a different one.
            src = max(counts[iso, year], key=lambda s: (s == source, s))
            jobs = t['jobs'][iso, year, src]
            group = list(zip(jobs, t['meanRole'][k], t['medianRole'][k], t['giniRole'][k], strict=True))
            total = sum(jobs)
            mean = sum(n * pay for n, pay, _, _ in group) / total
            r.update(counts=src, groups=[[n / total, pay / mean, med / pay, g] for n, pay, med, g in group])
        if 'ratio' in r or 'groups' in r:
            if k in breaks:
                r['break'] = True
            r['scope'] = '_'.join(sorted(scopes[k]))
            rows.append(r)
    return {'sources': {id_: sha for id_, sha in SERIES.values()}, 'decilesUrl': DECILES, 'decilesSha': OECD_SHA,
            'deciles': deciles(root), 'rows': rows}


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        result = import_data(Path(sys.argv[1] if len(sys.argv) > 1 else tmp))
    out = ROOT / 'data/history/dispersion.json'
    out.write_text(json.dumps(result, separators=(',', ':')) + '\n')
    print(len(result['rows']), 'country surveys', sum('groups' in r for r in result['rows']), 'occupation profiles')

