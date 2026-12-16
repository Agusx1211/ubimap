"""Reproduce the lithium account from the USGS MCS 2026 two-page table.

All stocks and flows use tonnes of contained Li. A reserve is already part
of measured and indicated resources. Preserve withheld production as null.
"""
import json
from pathlib import Path
import sys
import tempfile

from archives import OUTPUT, SAMPLE, get
from benchmarks import CPI

PDF = 'https://pubs.usgs.gov/periodicals/mcs2026/mcs2026-lithium.pdf'
SHA = '53f92ea45c367c36f05919151f7784feda5776095afaf3a25aec795a27be106f'
# Manual transcription, p. 2, checked against the pinned source. Leading
# superscripts on Argentina, Australia and Chile are footnote markers.
#                         2024     2025e            reserves
MINE = {
    'USA': (None, None, 4_400_000),
    'ARG': (13_800, 23_000, 4_400_000),
    'AUS': (82_700, 92_000, 8_400_000),
    'BRA': (10_200, 12_000, 540_000),
    'CAN': (4_820, 5_600, 1_600_000),
    'CHL': (48_900, 56_000, 9_200_000),
    'CHN': (41_400, 62_000, 4_600_000),
    'MLI': (770, 9_400, 370_000),
    'PRT': (380, 380, 60_000),
    'ZWE': (20_000, 28_000, 500_000),
}
# Resources in thousands of tonnes, including reserves, p. 2.
RESOURCE = {
    'USA': 30_000, 'ARG': 28_000, 'BOL': 23_000, 'CHL': 13_000, 'AUS': 10_000,
    'CHN': 10_000, 'DEU': 8_900, 'CAN': 8_100, 'COD': 3_000, 'MEX': 1_700,
    'BRA': 1_400, 'CZE': 1_300, 'MLI': 1_200, 'SRB': 1_200, 'FRA': 1_000,
    'PER': 1_000, 'RUS': 1_000, 'ZWE': 860, 'ESP': 320, 'PRT': 260, 'NAM': 230,
    'GHA': 200, 'GBR': 61, 'AUT': 60, 'FIN': 55, 'KAZ': 45,
}
# USGS footnote 7 names these countries collectively. No individual
# reserve estimate is published in this table. Apportion only this pool.
GROUP = 'AUT COD CZE FIN DEU GHA MEX NAM SRB ESP'.split()
RESERVES = 2_400_000

def main(directory):
    if get(directory / 'mcs2026-lithium.pdf', PDF) != SHA:
        raise ValueError('Review the lithium table against the new USGS vintage')
    group = sum(RESOURCE[k] for k in GROUP)
    out = {}
    for iso, stock in RESOURCE.items():
        if iso not in SAMPLE:
            continue
        earlier, tonnes, reserve = MINE.get(iso, (0, 0, 0))
        if iso in GROUP:
            reserve = RESERVES * stock / group
        if stock * 1000 < reserve:
            raise ValueError(f'{iso} reserves exceed measured resources')
        out[iso] = dict(production2024=earlier, production=tonnes, reserve=reserve,
                        allocated=iso in GROUP, resource=stock * 1000)
    # $/tonne battery grade lithium carbonate, rebased to the model's USD.
    # Initial investment per annual tonne from the two engineering studies
    # referenced in the data guide. Match each to its product's Li fraction.
    carbonate = 73.89 / (2 * 6.94)
    hydroxide_monohydrate = 41.96 / 6.94
    data = dict(source=PDF, sha256=SHA, worldMine=290_000, worldUse=263_000, batteryShare=0.88,
                otherReserve=RESERVES, tLcePerTonne=carbonate,
                referenceUsd=9000 * CPI[2026] / CPI[2025] * carbonate,
                gridGwh=307, capitalBrine=1_013_675_846 / 40_000 * carbonate,
                capitalRock=988e6 * CPI[2026] / CPI[2021] / 30_000 * hydroxide_monohydrate,
                country=out)
    (OUTPUT / 'lithium.json').write_text(json.dumps(data, indent=2, allow_nan=False) + '\n')
    print(len(out), 'countries with deposits')
    for key in ['production', 'reserve', 'resource']:
        print(key, round(sum(x[key] or 0 for x in out.values())))

if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as temp:
        main(Path(sys.argv[1] if len(sys.argv) > 1 else temp))

