"""Aggregate EMPD v1.0 bills by metal. Keep the six plant designs separate.

NLR, Energy Materials Properties Database, US DOE, CC BY 4.0.
The public CSV bundle on the 1.2 site is the July 2023 v1.0 extract.
"""
import csv
import io
import json
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile

from archives import OUTPUT, get
from metals import PRICES

SOURCE = 'https://apps.openei.org/EMPD/public/zip/empd-v1.0.csv.zip'
SHA256 = '003d15cd83c3df192ce7260d4e5121dc4a78425beb379b5b6ddcefd406a691e0'
TECHNOLOGY = {'land-based wind': 'onshore', 'offshore wind': 'offshore',
              'Solar PV - CdTe UPV': 'thinFilm', 'Solar PV - c-Si UPV': 'silicon',
              'Solar PV - Commercial Rooftop': 'commercial', 'Solar PV - Residential Rooftop': 'residential'}
METALS = {'iron': 'Iron (Fe)', 'cast iron': 'Iron (Fe)', 'aluminum': 'Aluminium',
          'copper': 'Copper', 'nickel': 'Nickel', 'lead': 'Lead', 'tin': 'Tin', 'zinc': 'Zinc'}


def main(directory):
    source = directory / 'empd.zip'
    if get(source, SOURCE) != SHA256:
        raise ValueError('EMPD contents changed. Review the release and plant boundaries.')
    weights = {use: dict.fromkeys(PRICES, 0) for use in TECHNOLOGY.values()}
    with ZipFile(source) as db:
        raw = db.open('rempd.csv/current_material_quantity_per_plant.20230714112607.csv')
        for component in csv.DictReader(io.TextIOWrapper(raw, encoding='utf-8-sig')):
            asset = TECHNOLOGY[component['facility_id']]
            name = component['material_type_id']
            metal = 'Iron (Fe)' if component['level_1_analysis_group'] == 'steel' else METALS.get(name)
            if not metal:
                continue
            # Steel and cast-iron masses approximate Fe at this resolution.
            capacity = 1000 * float(component['assumed_plant_size_mw'])
            weights[asset][metal] += float(component['kg_per_plant']) / capacity
    arrays = {asset: [round(x, 8) for x in row.values()] for asset, row in weights.items()}
    for asset, masses in arrays.items():
        if not (all(x >= 0 for x in masses) and 0 < sum(masses) < 500 and masses[2] > 0):
            raise ValueError('Check capacity and mass units for ' + asset)
        print(f'{asset:12} {sum(masses):6.1f} kg/kW, including {masses[2]:.2f} kg/kW copper')
    data = dict(attribution='NLR, Energy Materials Properties Database, U.S. DOE, CC BY 4.0',
                source=SOURCE, sha256=SHA256, edition='v1.0, July 2023', metals=list(PRICES), kgPerKw=arrays)
    (OUTPUT / 'equipment.json').write_text(json.dumps(data, separators=(',', ':')) + '\n')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as work:
        main(Path(sys.argv[1] if len(sys.argv) > 1 else work))
