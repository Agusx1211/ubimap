"""Fetch only the 2001–2020 NASA POWER wind climatology.

Pass a persistent target directory. The inventory, partial files and
checked objects survive an interrupted transfer. No credentials required.
"""
import hashlib
import http.client
import json
import os
import re
import sys
import time
from pathlib import Path
from xml.etree import ElementTree

BUCKET = 'nasa-power.s3.us-west-2.amazonaws.com'
PREFIX = 'merra2/spatial/power_merra2_climatology_spatial_lst.zarr/'


def inventory():
    connection = http.client.HTTPSConnection(BUCKET, timeout=30)
    connection.request('GET', '/?list-type=2&max-keys=1000&prefix=' + PREFIX + 'WS50M_')
    response = connection.getresponse()
    if response.status != 200:
        raise ValueError(f'Could not list NASA wind data, HTTP {response.status}')
    doc = ElementTree.fromstring(response.read())
    connection.close()
    if doc.findtext('{*}IsTruncated') != 'false':
        raise ValueError('NASA wind inventory changed')
    result = {}
    for item in doc.findall('{*}Contents'):
        key = item.findtext('{*}Key').removeprefix(PREFIX)
        if re.fullmatch(r'WS50M_([01][0-9]|2[0-3])/([0-9]|1[01])\.0\.0', key):
            result[key] = (int(item.findtext('{*}Size')), item.findtext('{*}ETag').strip('"'))
    if len(result) != 24 * 12:
        raise ValueError(f'Found only {len(result)} wind grids')
    return result


def checked(path, size, etag):
    return path.exists() and path.stat().st_size == size and hashlib.md5(path.read_bytes()).hexdigest() == etag


def fetch(directory):
    if any(key.lower() in ('https_proxy', 'http_proxy', 'all_proxy') for key in os.environ):
        raise SystemExit('Launch the data transfer with HTTP, HTTPS and ALL proxy variables unset')
    directory.mkdir(exist_ok=True, parents=True)
    manifest = directory / 'inventory.json'
    if not manifest.exists():
        manifest.write_text(json.dumps(inventory(), sort_keys=True, indent=1) + '\n')
    objects = json.loads(manifest.read_text())
    print(f'{len(objects)} files and {sum(n for n, _ in objects.values())} bytes into {directory.resolve()}')
    connection = http.client.HTTPSConnection(BUCKET, timeout=45)
    for i, (key, (size, etag)) in enumerate(objects.items(), start=1):
        output = directory / key
        if checked(output, size, etag):
            continue
        partial = output.with_name(output.name + '.part')
        partial.parent.mkdir(exist_ok=True, parents=True)
        for retry in range(5):
            if checked(partial, size, etag):
                break
            pos = partial.stat().st_size if partial.exists() else 0
            if pos >= size:
                raise ValueError('Corrupt partial download ' + key)
            before = time.monotonic()
            try:
                connection.request('GET', '/' + PREFIX + key, headers={
                    'If-Match': '"' + etag + '"', 'Range': f'bytes={pos}-{size - 1}',
                })
                r = connection.getresponse()
                if r.status != 206 or r.getheader('ETag', '').strip('"') != etag:
                    raise ValueError(f'Unexpected HTTP {r.status} or vintage while fetching {key}')
                with partial.open('ab') as stream:
                    while block := r.read(65536):
                        stream.write(block)
                time.sleep(max(0, size / 2_000_000 - (time.monotonic() - before)))
            except (OSError, http.client.HTTPException):
                connection.close()
                if retry == 4:
                    raise
                time.sleep(2**retry)
        if not checked(partial, size, etag):
            raise ValueError('Wind download checksum mismatch ' + key)
        partial.replace(output)
        if i % 12 == 0:
            print(f'{i}/{len(objects)} checked')
    connection.close()
    print('Manifest SHA-256', hashlib.sha256(manifest.read_bytes()).hexdigest())


if __name__ == '__main__':
    fetch(Path(sys.argv[1]))
