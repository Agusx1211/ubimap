"""Shared file and country inputs for the offline series importers."""
import hashlib
import re
import shutil
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2]
SAMPLE = set(re.findall(r"\['([A-Z]{3})',", (ROOT / 'src/data/countries.ts').read_text()))
OUTPUT = ROOT / 'data/benchmarks'


def get(path, url):
    if not path.exists():
        part = path.with_suffix(path.suffix + '.part')
        try:
            with urlopen(Request(url, headers={'User-Agent': 'UBIMap research'}), timeout=180) as src, part.open('wb') as out:
                shutil.copyfileobj(src, out)
            part.replace(path)
        finally:
            part.unlink(missing_ok=True)
    with path.open('rb') as file:
        return hashlib.file_digest(file, 'sha256').hexdigest()
