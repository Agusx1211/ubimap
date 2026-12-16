"""National wind supply curves and representative local operating profiles.

Run after data:build and wind_data.py. Supply by site class is from NREL.
The NASA POWER 2001-2020 hourly climatology supplies timing ratios and mean wind speeds.
"""
import json
import math
import sys
import tempfile
from collections import defaultdict
from hashlib import md5, sha256
from pathlib import Path

import numpy as np
from numcodecs.blosc import decompress
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy.ndimage import binary_erosion
from scipy.sparse import csr_matrix
from scipy.spatial import cKDTree
from scipy.special import gammainc

from archives import SAMPLE, ROOT, OUTPUT, get
from solar import COUNTRIES, world_shapes
from workbooks import records, NAMES

URL = 'https://data.openei.org/files/273/nrelcfddawindsc20130603.xlsx'
BOOK = 'eea072422c874e9d2ed862b33910a7119638dbe2943d10a9592075164da272a6'
MANIFEST = '85509c4469a798435a349364a25936753e749e23c8f615a2320c9d759888ee84'
CODES = {**NAMES, 'United States of America': 'USA', 'Czech Republic': 'CZE',
         'Russian Federation': 'RUS', 'Turkey': 'TUR', "Cote d'Ivoire": 'CIV',
         'Democratic Republic of the Congo': 'COD', 'Republic of Korea': 'KOR',
         'Viet Nam': 'VNM', 'United Republic of Tanzania': 'TZA', 'Yugoslavia': 'SRB',
         'Iran (Islamic Republic of)': 'IRN'}
DEPTH = {'land': 0, 'shallow': 1, 'transitional': 2, 'deep': 3}
DAYS = np.array([31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31])


def site_curves(book):
    # The source predates the present borders of Sudan and Serbia.
    areas = json.loads((ROOT / 'data/build/dataset.json').read_text())['countries']
    out = defaultdict(list)
    for sheet, header, area in [(2, 2, 'AH'), (4, 3, 'AJ')]:
        capacity = list(records(book, sheet))
        energy = list(records(book, sheet + 1))
        cols = [k for k, v in capacity[header].items() if v in {f'c{j}' for j in range(1, 10)}]
        if len(cols) != 27 or len(capacity) != len(energy):
            raise ValueError('NREL wind workbook changed')
        iso = None
        for power, flow in zip(capacity[header + 1:], energy[header + 1:]):
            if power.get('A') != flow.get('A') or (sheet == 4 and power.get('B') != flow.get('B')):
                raise ValueError('Mismatched country or depth')
            if power.get('A'):
                iso = CODES.get(power['A'])
            if not iso:
                continue
            kind = DEPTH[power['B']] if sheet == 4 else 0
            scale = 1
            if iso in ('SRB', 'SDN') and not kind:
                scale = min(1, areas[iso]['land_area_km2'] / float(power[area]))
            if iso == 'SRB' and kind:
                continue
            for j, k in enumerate(cols):
                gw = float(power.get(k, 0)) * scale
                twh = 1000 * float(flow.get(k, 0)) * scale
                if not gw or not twh:
                    continue
                if not 0 < twh / (gw * 8.76) <= 1:
                    raise ValueError(f'Bad wind yield for {iso} class {j}')
                out[iso].append([kind, j // 9, j % 9 + 1, round(gw, 7), round(twh, 9)])
    return out


def weights():
    # Aggregate high-resolution land labels to the MERRA-2 cells. Water
    # profiles use nearby coastal cells for timing only. Resource quantities
    # and distances to shore come from NREL, not from this raster.
    scale = 8
    height, width = 180 * scale, 360 * scale
    land = rasterize(world_shapes(), out_shape=(height, width),
                     transform=from_origin(-180, 90, 1 / scale, 1 / scale), dtype='uint8')
    lat = 90 - (np.arange(height) + 0.5) / scale
    lon = (np.arange(width) + 0.5) / scale - 180

    def xyz(rows, cols):
        phi, east = np.deg2rad(lat[rows]), np.deg2rad(lon[cols])
        return np.column_stack((np.cos(phi) * np.cos(east), np.cos(phi) * np.sin(east), np.sin(phi)))

    coast = np.nonzero((land != 0) & ~binary_erosion(land != 0))
    tree = cKDTree(xyz(*coast))
    labels = land[coast]
    sea = np.zeros_like(land)
    for start in range(0, height, 48):
        rows, cols = np.nonzero(land[start:start + 48] == 0)
        rows += start
        dist, nearest = tree.query(xyz(rows, cols), distance_upper_bound=185.2 / 6371)
        ok = np.isfinite(dist)
        sea[rows[ok], cols[ok]] = labels[nearest[ok]]

    grids = []
    for layer in (land, sea):
        rr, cc = np.nonzero((layer > 0) & (layer < 255))
        national = layer[rr, cc].astype(int) - 1
        north = np.rint((90 + lat[rr]) * 2).astype(int)
        east = np.rint((lon[cc] + 180) / 0.625).astype(int) % 576
        weights = np.cos(np.deg2rad(lat[rr]))
        aggregate = csr_matrix((weights, (national, 576 * north + east)), shape=(len(COUNTRIES), 361 * 576))
        # Iraq's short coast disappears when assigned by nearest land
        # on this grid. Use an offshore cell in the northern Gulf.
        if layer is sea and aggregate[COUNTRIES.index('IRQ')].nnz == 0:
            coast_index = round((29.5 + 90) * 2) * 576 + round((48.75 + 180) / 0.625)
            aggregate += csr_matrix(([1.0], ([COUNTRIES.index('IRQ')], [coast_index])), shape=aggregate.shape)
        grids.append(aggregate)
    return grids


def power_curve():
    # Approximate a 90 m turbine power curve with a cubic ramp and
    # integrate over a Rayleigh distribution at each hourly mean speed.
    speed = np.maximum(0.01, np.arange(7501) / 100) * (90 / 50)**(1 / 7)
    a = math.pi / (4 * speed**2)
    cut, rated, stop = 3, 11.4, 25
    integral = math.gamma(1.5) * (gammainc(1.5, a * rated**2) - gammainc(1.5, a * cut**2))
    ramp = 1.5 * integral / (a**1.5 * (rated**3 - cut**3))
    return np.maximum(0, ramp - np.exp(-a * stop**2))


def schedules(directory):
    manifest = directory / 'inventory.json'
    if sha256(manifest.read_bytes()).hexdigest() != MANIFEST:
        raise ValueError('Check NASA POWER data vintage and encoding')
    objects = json.loads(manifest.read_text())
    curves = power_curve()
    grids = weights()
    shape = np.zeros((2, len(COUNTRIES), 12, 24))
    # Area weights cancel from timing ratios but must be normalized for
    # mean speed. Use the original 50 m observations before any hub scaling.
    land = grids[0]
    area = np.asarray(land.sum(axis=1)).ravel()
    if not np.all(area > 0):
        raise ValueError('Missing onshore grid cell')
    velocity = np.zeros(len(COUNTRIES))
    for key, (size, tag) in objects.items():
        raw = (directory / key).read_bytes()
        if len(raw) != size or md5(raw).hexdigest() != tag:
            raise ValueError(f'Corrupt wind grid {key}')
        # AWS Zarr v2, Blosc / zstd, fixedscaleoffset with scale 100,
        # offset 1000. Coordinates start at 90 S, 180 W, January.
        index = np.frombuffer(decompress(raw), dtype='<f4').astype(int) + 100000
        if index.size != 361 * 576 or np.any((index < 0) | (index > 7500)):
            raise ValueError('NASA wind grid changed')
        hour = int(key.split('/')[0].split('_')[1])
        month = int(key.split('/')[1].split('.')[0])
        velocity += (land @ index) * DAYS[month] / (365 * 24 * 100)
        for i, transform in enumerate(grids):
            shape[i, :, month, hour] = transform @ curves[index]
    for layer in shape:
        for i, profile in enumerate(layer):
            avg = np.sum(profile.mean(axis=1) * DAYS) / 365
            if avg > 0:
                layer[i] /= avg
    return shape, (velocity / area).round(5).tolist()


def main(directory, merra):
    path = directory / URL.split('/')[-1]
    if get(path, URL) != BOOK:
        raise ValueError('NREL wind workbook changed')
    resource = site_curves(path)
    climate, velocity = schedules(merra)
    result = {}
    for i, iso in enumerate(COUNTRIES):
        bins = resource[iso]
        if not bins:
            print(iso, 'no reported resource')
        row = dict(sites=bins, wind50=velocity[i])
        for k, key in enumerate(('land', 'sea')):
            if not any((int(s[0] > 0) == k) for s in bins):
                continue
            if not climate[k, i].any():
                raise ValueError(f'Missing {key} timing profile for {iso}')
            row[key] = climate[k, i].round(6).tolist()
        result[iso] = row
    if set(result) != SAMPLE or not all(row['sites'] for row in result.values()):
        raise ValueError('Wind data coverage changed')
    dataset = dict(nrel=URL, sha256=BOOK, nasa='NASA POWER MERRA-2, local solar time, 2001-2020',
                   manifest=MANIFEST, country=result)
    (OUTPUT / 'wind.json').write_text(json.dumps(dataset, separators=(',', ':'), allow_nan=False) + '\n')
    print(len(result), 'economies', sum(len(s) for s in resource.values()), 'resource tiers')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as temp:
        main(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(temp), ROOT / '.cache/geodata/merra')
