"""Monthly real return deviations used in the investment stress test."""
import csv
import hashlib
import html
import json
import math
import sys
import tempfile
from pathlib import Path

from archives import OUTPUT, get
from market_history import FILES

PAGE = 'https://www.ishares.com/us/products/239600/ishares-msci-acwi-etf'
# Pin the chart observations instead of a page with changing daily quotes.
CHART = '2248a4eb5cf591cefe1539a70e84c58b626133a465357aea184cc8373001f20d'


def data(root):
    root.mkdir(exist_ok=True, parents=True)
    get(root / 'acwi.html', PAGE)
    document = html.unescape((root / 'acwi.html').read_text())
    start = document.index('{"name":"performanceData","fullName":"performance.performanceData","visible":true')
    chart = json.JSONDecoder().raw_decode(document[start:])[0]
    # The share class launched March 26. Begin at the first month-end close.
    points = [[date // 100, float(v)] for date, v in zip(chart['asOfDate'], chart['value'], strict=True)
              if 20080331 <= date <= 20251231]
    digest = hashlib.sha256(json.dumps(points, separators=(',', ':')).encode()).hexdigest()
    if digest != CHART:
        raise ValueError(f'Check changes in the ACWI growth chart before updating the snapshot ({digest})')

    cpi_file = root / 'cpi-dec.csv'
    url, expected = FILES[cpi_file.name]
    if get(cpi_file, url) != expected:
        raise ValueError('Check for revisions to CPIAUCNS')
    with cpi_file.open() as f:
        cpi = {int(row['observation_date'][:7].replace('-', '')): float(row['CPIAUCNS'])
               for row in csv.DictReader(f) if row['CPIAUCNS']}
    # BLS did not publish this index for October 2025. Split the two-month
    # inflation rate evenly. Never fill in missing investment returns.
    if 202510 in cpi:
        raise ValueError('October 2025 CPI has changed')
    cpi[202510] = math.sqrt(cpi[202509] * cpi[202511])
    dates = [d for d, _ in points]
    months = [d // 100 * 12 + d % 100 for d in dates]
    if months != list(range(2008 * 12 + 3, 2025 * 12 + 13)):
        raise ValueError('Missing month in the fund chart')
    real = [value / cpi[d] for d, value in points]
    logs = [math.log(b / a) for a, b in zip(real, real[1:])]
    drift = math.fsum(logs) / len(logs)
    # Independent reference from adjacent real balances for validation.
    high = loss = 0
    peak = trough = None
    for d, wealth in zip(dates, real):
        if wealth > high:
            high, start = wealth, d
        if 1 - wealth / high > loss:
            loss, peak, trough = 1 - wealth / high, start, d
    return {
        'fund': 'iShares MSCI ACWI ETF', 'url': PAGE, 'chartSha256': CHART, 'cpi': url,
        'cpiSha256': expected, 'imputedCpi': 202510, 'from': dates[0], 'to': dates[-1],
        'annualReal': math.expm1(12 * drift), 'worstDrop': {'loss': loss, 'from': peak, 'to': trough},
        'deviations': [round(x - drift, 12) for x in logs],
    }


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        result = data(Path(sys.argv[1] if len(sys.argv) > 1 else tmp))
    (OUTPUT / 'swings.json').write_text(json.dumps(result, indent=2) + '\n')
    print(len(result['deviations']), 'monthly changes', result['from'], result['to'], result['worstDrop'])

