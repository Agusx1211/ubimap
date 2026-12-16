"""IMF IMTS merchandise trade priors. Keep only the 2025 network in USD millions."""
import csv
import json
from pathlib import Path
import shutil
import sys
import tempfile
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[2] / "data"
ENDPOINT = "https://api.imf.org/external/sdmx/3.0/data/dataflow/IMF.STA/IMTS/1.0.0/"


def extract(path, key, matrix, mirror=False):
    if not path.exists():
        url = ENDPOINT + key + "?lastNObservations=5&attributes=none"
        req = Request(url, headers={"Accept": "application/vnd.sdmx.data+csv;version=2.0.0"})
        with urlopen(req, timeout=180) as response, path.open("wb") as target:
            shutil.copyfileobj(response, target)
    with path.open(newline="") as file:
        for record in csv.DictReader(file):
            if record["TIME_PERIOD"] != "2025" or not record["OBS_VALUE"]:
                continue
            seller, buyer = record["COUNTRY"], record["COUNTERPART_COUNTRY"]
            if mirror:
                seller, buyer = buyer, seller
            if seller in matrix and buyer in matrix and seller != buyer:
                value = round(float(record["OBS_VALUE"]) / 1e6, 3)
                if value > 0:
                    matrix[seller][buyer] = value


def build(folder):
    matrix = {iso: {} for iso in sorted(json.loads((ROOT / "build/dataset.json").read_text())["countries"])}
    extract(folder / "exports.csv", "*.XG_FOB_USD.*.A", matrix)
    # Taiwan is a partner but not a reporter in this IMF series. The
    # counterpart CIF values include freight. Only relative weights are used.
    extract(folder / "taiwan.csv", "*.MG_CIF_USD.TWN.A", matrix, mirror=True)
    links = sum(len(row) for row in matrix.values())
    if not all(matrix.values()) or links < 8000:
        raise ValueError("Incomplete IMF partner records")
    dest = ROOT / "trade/imts2025.json"
    dest.parent.mkdir(exist_ok=True)
    dest.write_text(json.dumps(matrix, sort_keys=True, separators=(",", ":")).replace('},"', '},\n"') + "\n")
    print(f"{dest.name} · {links} bilateral links")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temp:
        build(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(temp))
