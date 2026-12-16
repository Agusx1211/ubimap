"""Country totals for non-residential structures. Run only on the pinned,
compressed GHSL archives. National model runs never open the rasters."""
import hashlib
import json
import sys
import zipfile
from pathlib import Path

import numpy as np
from rasterio.features import rasterize
from rasterio.io import MemoryFile
from rasterio.windows import Window

from archives import ROOT
from solar import COUNTRIES, world_shapes

# Pesaresi and Politis, European Commission JRC 2023, R2023A v1.0.
BASE = 'https://jeodpp.jrc.ec.europa.eu/ftp/jrc-opendata/GHSL/'
FILES = {
    'S1980': '5640b2fb5bddfc9947a3e75648a2f33b57636029b3a8ca3623892d620abadedf',
    'S1990': '1d32c91ba7c8be4d251c47333ed372895a5d4de6172b0e17bd5036267b99b775',
    'S2000': 'c42ace9ee8dd2c7fd32769de675df18f4d97d2c3e8c0052a4e5198d2fa54cb21',
    'S2010': '5c12dc4a768b749fed657710afc6586a95298beb8a4eff45d10c16167bbd503f',
    'S2020': '22b39f250e230da0130e6ad99763cd30dd293e4fef3d6589978725dba25f3a34',
    'V2020': '63d5590ce7ffa37814ceda0008b767d8a6560e5b27c44803edcc1ac4aaa74dcc',
}


def archive(key):
    k, year = key[0], key[1:]
    part = f'GHS_BUILT_{k}_NRES_E{year}_GLOBE_R2023A_4326_30ss'
    name = f'{part}_V1_0'
    return f'gh-{k}_NRES-{year}.zip', f'{BASE}GHS_BUILT_{k}_GLOBE_R2023A/{part}/V1-0/{name}.zip', name + '.tif'


def totals(directory, files=FILES):
    countries, transform = None, None
    results = {}
    for key in files:
        filename, url, image = archive(key)
        path = directory / filename
        if not path.exists():
            raise FileNotFoundError(f'Save {url} as {path}')
        with path.open('rb') as f:
            if hashlib.file_digest(f, 'sha256').hexdigest() != FILES[key]:
                raise ValueError(f'Checksum failed for {path}')
        with zipfile.ZipFile(path) as src, MemoryFile(src.read(image)) as mem, mem.open() as raster:
            if raster.crs.to_epsg() != 4326 or raster.dtypes != ('uint32',):
                raise ValueError(f'Unexpected units or CRS for {path}')
            # The GHSL grid has a small offset from the conventional 30"
            # alignment. Rasterize at the provided cell centres exactly.
            if countries is None:
                transform = raster.transform
                countries = rasterize(world_shapes(), out_shape=raster.shape, transform=transform, dtype='uint8')
            if raster.transform != transform or countries.shape != raster.shape:
                raise ValueError('GHSL layers are not aligned')
            # Values are absolute m² or m³ per pixel, never area fractions.
            counts = np.zeros(256, dtype=np.float64)
            for row in range(0, raster.height, 256):
                region = countries[row:row+256]
                layer = raster.read(1, window=Window(0, row, raster.width, region.shape[0]))
                good = (layer > 0) & (layer < 2**31)
                counts += np.bincount(region[good], weights=layer[good], minlength=256)
            results[key] = [int(x) for x in counts[1:1+len(COUNTRIES)]]
            print(key, 'assigned', sum(results[key]), 'of', int(counts.sum()), 'min', min(results[key]), flush=True)
    return {iso: {key: values[i] for key, values in results.items()} for i, iso in enumerate(COUNTRIES)}


if __name__ == '__main__':
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / '.cache/geodata'
    if '--sources' in sys.argv:
        for name in FILES:
            print(*archive(name)[:2])
    else:
        data = totals(folder)
        (ROOT / 'data/history/buildings.json').write_text(json.dumps(data, sort_keys=True, indent=2) + '\n')

