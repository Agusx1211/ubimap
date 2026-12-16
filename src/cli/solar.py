"""Solar siting and seasonality from ESMAP and Joshi et al.

Raster work is offline. The browser only needs 102 small country records.
Run after data:build, with the three wheels in solar-requirements.txt.
"""
from contextlib import ExitStack
from hashlib import sha256
import json
from pathlib import Path
import shutil
import struct
import subprocess
import sys
from urllib.request import build_opener, ProxyHandler, Request
from zipfile import ZipFile
from zlib import crc32, decompress

import numpy as np
from rasterio.features import rasterize
from rasterio.io import MemoryFile
from rasterio.windows import Window
from scipy.ndimage import binary_erosion
from scipy.spatial import cKDTree

from archives import ROOT, SAMPLE, OUTPUT
from workbooks import records

BASE = 'https://datacatalogfiles.worldbank.org/ddh-published/0038379/1/'
SOURCES = {
    # Only the mask entries and central directory of the 1 GB archive.
    'masks.bin': (
        BASE + 'DR0046835/global-pv-potential-study-raster-data-layers-globalsolaratlas.zip',
        (952834805, 1021468285), '572288005541af11cfb702424b3e77039900875eec3c48272a4a776e6c51f22c'),
    'solar.xlsx': (
        BASE + 'DR0046831/solargis_pvpotential_countryranking_2020_data.xlsx',
        None, '8a73d15c8ad1e8c8f82bb3b879ac8b34143a420b2b45ba37722394104a63696d'),
    # Baseline (2020) gross roofs, in km², from the SSP2 raster.
    'roof.bin': (
        'https://zenodo.org/records/11085013/files/Dataset_V2_29042024.zip',
        (296022784, 297146611), 'cc3787fdbfa77fd183d1a6881007de5945ebc0a2d30db1fe10866f9a63f0e59e'),
}
# These economies are absent from the ESMAP monthly workbook. Three towns
# per country give a seasonal profile, not a population-weighted national mean.
SITES = {
    'FIN': [(60.171, 24.941), (61.498, 23.761), (65.012, 25.466)],  # Helsinki, Tampere, Oulu
    'ISL': [(64.146, -21.942), (65.683, -18.111), (63.934, -20.998)],  # Reykjavík, Akureyri, Selfoss
    'TWN': [(25.033, 121.565), (24.147, 120.674), (22.627, 120.301)],  # Taipei, Taichung, Kaohsiung
}
PVGIS = 'https://re.jrc.ec.europa.eu/api/v5_3/PVcalc?lat={}&lon={}&peakpower=1&loss=14&optimalangles=1&outputformat=json'
PROFILE_DIGEST = '7a44d8a688af8eaeef51ec52aaa5eb7825839ad3fe0c0903991b459800fc44c0'
COUNTRIES = sorted(SAMPLE)
# The Level 2 mask covers 70°N to 55°S. The other masks cover both poles.
ROWS, COLS, CELL, KM = 15000, 43200, 120, 6371.0088
BLOCK = 300  # multiples of 15 pixels line up with the roof and distance grids


HORIZONTAL = PVGIS.replace('optimalangles=1', 'angle=0')
GHI_DIGEST = '12d67c86b14df7414c5b1dc15eeca850816742c6025bdcf13152349d3486c312'


def fetch(directory):
    client = build_opener(ProxyHandler({}))
    directory.mkdir(exist_ok=True, parents=True)
    for iso, sites in SITES.items():
        for i, point in enumerate(sites):
            for suffix, url in [('', PVGIS), ('flat', HORIZONTAL)]:
                dest = directory / f'{iso}{i}{suffix}.json'
                if not dest.exists():
                    with client.open(url.format(*point), timeout=90) as src:
                        dest.write_bytes(src.read())
    for name, (url, interval, digest) in SOURCES.items():
        dest = directory / name
        if not dest.exists():
            partial = directory / (name + '.part')
            offset = partial.stat().st_size if interval and partial.exists() else 0
            headers = {'User-Agent': 'UBIMap research'}
            if interval:
                headers['Range'] = f'bytes={interval[0]+offset}-{interval[1]}'
            with client.open(Request(url, headers=headers), timeout=180) as src:
                if interval and (src.status != 206 or not src.headers['Content-Range'].startswith(
                        f'bytes {interval[0]+offset}-{interval[1]}/')):
                    raise ValueError(f'{name}: unexpected range response')
                with partial.open('ab' if offset else 'wb') as out:
                    shutil.copyfileobj(src, out)
            if sha256(partial.read_bytes()).hexdigest() != digest:
                raise ValueError(f'Unexpected source vintage: {name}')
            partial.replace(dest)
        if sha256(dest.read_bytes()).hexdigest() != digest:
            raise ValueError(f'Input checksum mismatch: {name}')


def world_shapes():
    # Use the same Natural Earth boundaries and numeric ISO match as the map.
    script = """
import { feature } from 'topojson-client';
import { readFileSync as read } from 'node:fs';
const atlas = JSON.parse(read('node_modules/world-atlas/countries-50m.json'));
const { mapIds } = JSON.parse(read('data/build/dataset.json'));
const shapes = feature(atlas, atlas.objects.countries).features;
console.log(JSON.stringify(shapes.map(x => [x.geometry, mapIds[x.id]])));
"""
    raw = subprocess.check_output(['node', '--input-type=module', '-e', script], cwd=ROOT)
    return [(g, COUNTRIES.index(iso) + 1 if iso in SAMPLE else 255) for g, iso in json.loads(raw)]


def roof_grid(directory):
    data = (directory / 'roof.bin').read_bytes()
    sig, _, _, codec, _, _, checksum, _, _, name, extra = struct.unpack('<4s5H3I2H', data[:30])
    raw = decompress(data[30 + name + extra:], -15)
    if (sig, codec, data[30:30 + name], crc32(raw)) != (b'PK\x03\x04', 8, b'Raster/BF_2_20.tif', checksum):
        raise ValueError('Invalid rooftop ZIP entry')
    with MemoryFile(raw) as image, image.open() as src:
        if not np.allclose([src.transform.c, src.transform.f, src.transform.a], [-180, 77.5, 0.125]):
            raise ValueError('Misaligned rooftop raster')
        return src.read(1, masked=True).filled(0).astype(float)


def stripes():
    for row in range(0, ROWS, BLOCK):
        yield row, slice(row // 15, (row + BLOCK) // 15)


def read(src, row):
    return src.read(1, window=Window(0, row + (2400 if src.height != ROWS else 0), COLS, BLOCK))


def coarse(block):
    return block.reshape(BLOCK // 15, 15, COLS // 15, 15)


def expand(block):
    return block.repeat(15, axis=0).repeat(15, axis=1)


def cell_area():
    y = np.deg2rad(70 - np.arange(ROWS + 1) / CELL)
    return (np.sin(y[:-1]) - np.sin(y[1:])) * KM**2 * np.deg2rad(1 / CELL)


def feeders(cluster):
    # Approximate the shortest distance to existing settlement infrastructure
    # at 1/8 degree. The raster already buffers population clusters by 25 km.
    # Great-circle chords wrap across the date line and shrink toward the poles.
    served = np.zeros((ROWS // 15, COLS // 15), bool)
    for row, band in stripes():
        served[band] = coarse(read(cluster, row) == 0).any(axis=(1, 3))

    def xyz(indices):
        r, c = np.where(indices)
        lat, lon = np.deg2rad(70 - (r + 0.5) / 8), np.deg2rad(-180 + (c + 0.5) / 8)
        return np.column_stack((np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)))

    boundary = served & ~binary_erosion(served)
    tree = cKDTree(xyz(boundary))
    km = np.full(served.shape, 25.0)
    for _, band in stripes():
        targets = np.zeros_like(served)
        targets[band] = ~served[band]
        chord, _ = tree.query(xyz(targets))
        km[targets] += KM * 2 * np.arcsin(chord / 2)
    return km


def aggregate(directory):
    with ExitStack() as stack:
        archive = stack.enter_context(ZipFile(directory / 'masks.bin'))
        masks = {}
        for path in archive.namelist():
            if '/masks/' not in path or not path.endswith('.tif'):
                continue
            image = stack.enter_context(MemoryFile(archive.read(path)))
            src = stack.enter_context(image.open())
            if src.width != COLS or src.height not in (ROWS, 21600) or src.crs.to_epsg() != 4326:
                raise ValueError(f'Unexpected solar grid {path}')
            masks[Path(path).stem] = src
        level2 = masks['MASK_level2']
        population = masks['population-clusters_with-buffer25km_mask']
        length = feeders(population)
        roofs = roof_grid(directory)
        land = rasterize(world_shapes(), out_shape=(ROWS, COLS), transform=level2.transform, dtype='uint8')
        areas = cell_area()
        local, remote, km, roof, mapped = np.zeros((5, 256))
        for row, band in stripes():
            zone = land[row:row+BLOCK]
            # Split border pixels between economies according to their actual
            # land area in the 1/8 degree tile. Do not assign roof area to sea.
            valid = zone > 0
            tiles = coarse(valid).sum(axis=(1, 3))
            weights = roofs[band.start+60:band.stop+60] / np.maximum(1, tiles)
            roof += np.bincount(zone.ravel(), weights=expand(weights).ravel(), minlength=256)
            near = read(level2, row) == 1
            far = read(population, row) == 1
            # Lift only the existing settlement requirement. Reproduce
            # the published Level 2 mask independently for every near cell.
            eligible = valid.copy()
            for key, src in masks.items():
                if not key.startswith('MASK_') and src is not population:
                    eligible &= read(src, row) == 0
            if np.any((eligible & ~far) != (near & valid)):
                raise ValueError(f'Solar mask mismatch at row {row}')
            cell = areas[row:row + BLOCK, None]
            mapped += np.bincount(zone.ravel(), weights=np.broadcast_to(cell, zone.shape).ravel(), minlength=256)
            local += np.bincount(zone.ravel(), weights=(near * cell).ravel(), minlength=256)
            area = (eligible & far) * cell
            remote += np.bincount(zone.ravel(), weights=area.ravel(), minlength=256)
            km += np.bincount(zone.ravel(), weights=(area * expand(length[band])).ravel(), minlength=256)
    return local, remote, km, roof, mapped


def main(directory):
    fetch(directory)
    monthly = {r['A']: [round(float(r[k]), 5) for k in 'FGHIJKLMNOPQ']
               for r in records(directory / 'solar.xlsx', 2) if r.get('A') in SAMPLE}
    # December-to-January production varies with tilt. Albedo forcing
    # instead uses long-run horizontal irradiation at the ground.
    ghi = {r['A']: float(r['K']) for r in records(directory / 'solar.xlsx', 1)
           if r.get('A') in SAMPLE}
    series, flat = [], []
    for iso, sites in SITES.items():
        for i in range(len(sites)):
            model = json.loads((directory / f'{iso}{i}.json').read_bytes())
            series.append([x['E_d'] for x in model['outputs']['monthly']['fixed']])
            horizontal = json.loads((directory / f'{iso}{i}flat.json').read_bytes())
            flat.append(horizontal['outputs']['totals']['fixed']['H(i)_y'])
        ghi[iso] = sum(flat[-len(sites):]) / (len(sites) * 365)
        monthly[iso] = np.mean(series[-len(sites):], axis=0).round(5).tolist()
    if sha256(json.dumps(series).encode()).hexdigest() != PROFILE_DIGEST:
        raise ValueError('PVGIS seasonal profiles have changed')
    if sha256(json.dumps(flat).encode()).hexdigest() != GHI_DIGEST or set(ghi) != SAMPLE:
        raise ValueError('Horizontal irradiation inputs have changed')
    if set(monthly) != SAMPLE:
        raise ValueError('Incomplete monthly solar observations')
    local, remote, km, roof, mapped = aggregate(directory)
    data = {iso: {
        'mappedKm2': round(mapped[i], 3),
        'nearKm2': round(local[i], 3),
        'remoteKm2': round(remote[i], 3),
        'lineKm': round(km[i] / remote[i], 2) if remote[i] else 0,
        'roofsKm2': round(roof[i], 3),
        'monthly': monthly[iso], 'ghi': round(ghi[iso], 5),
        'localProfile': iso in SITES,
    } for i, iso in enumerate(COUNTRIES, 1)}
    result = {'sources': {k: {'url': url, 'sha256': h, 'bytes': interval}
                          for k, (url, interval, h) in SOURCES.items()}, 'pvgis': {'url': PVGIS, 'points': SITES, 'sha256': PROFILE_DIGEST,
                          'flatUrl': HORIZONTAL, 'flatSha256': GHI_DIGEST},
              'countries': data}
    (OUTPUT / 'solar.json').write_text(json.dumps(result, indent=2) + '\n')
    print(f'{len(data)} economies, {len(monthly)} monthly profiles')
    for key in ['nearKm2', 'remoteKm2', 'roofsKm2']:
        print(key, round(sum(x[key] for x in data.values())))


if __name__ == '__main__':
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / '.cache/geodata')

