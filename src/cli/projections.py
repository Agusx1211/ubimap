"""Reproduce the 2026–2100 UN medium demographic paths. Standard library only."""
import csv
import gzip
import hashlib
import json
from pathlib import Path
import tempfile
from urllib.request import urlopen
import shutil
import sys

ROOT = Path(__file__).resolve().parents[2] / "data"
BASE = "https://population.un.org/wpp/assets/Excel%20Files/1_Indicator%20(Standard)/CSV_FILES/"
HASHES = {
    "Demographic_Indicators": "286ac36bb1415e2e1ade03acfef0a29f0e4c087e2f78e38c48f50c5df89082bc",
    "PopulationByAge5GroupSex": "a04d7d1486a5eb2832cc812d599448f0a71e8ac9e1e7e6fa4066673d6a2487cd",
}
YEARS = range(2026, 2101)


def records(folder, key, countries):
    name = f"WPP2024_{key}_Medium.csv.gz"
    path = folder / name
    if not path.exists():
        with urlopen(BASE + name, timeout=120) as response, path.open("wb") as target:
            shutil.copyfileobj(response, target)
    if hashlib.sha256(path.read_bytes()).hexdigest() != HASHES[key]:
        raise ValueError(f"{name} changed. Check its revision and columns before updating the checksum.")
    with gzip.open(path, "rt", encoding="utf-8-sig", newline="") as file:
        for record in csv.DictReader(file):
            code = record["ISO3_code"]
            if code in countries and int(record["Time"]) in YEARS and record["Variant"] == "Medium":
                yield (code, int(record["Time"])), record


def build(folder):
    countries = sorted(json.loads((ROOT / "build/dataset.json").read_text())["countries"])
    counts = {}
    for key, row in records(folder, "Demographic_Indicators", countries):
        counts[key] = [round(1000 * float(row["TPopulation1July"])), 0, 0, round(1000 * float(row["Deaths"]))]
    totals = dict.fromkeys(counts, 0)
    for key, row in records(folder, "PopulationByAge5GroupSex", countries):
        age = int(row["AgeGrpStart"])
        people = round(1000 * float(row["PopTotal"]))
        totals[key] += people
        if age >= 15:
            counts[key][1 if age < 65 else 2] += people
    for key, (total, working_age, elderly, deaths) in counts.items():
        if abs(total - totals[key]) > 25 or not (0 < deaths < elderly < total and 0 < working_age < total - elderly):
            raise ValueError(f"Bad age sum or vital statistics at {key}")
    paths = {iso: [counts[iso, y] for y in YEARS] for iso in countries}
    out = ROOT / "projections/wpp2024.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(paths, separators=(",", ":")).replace(']],"', ']],\n"') + "\n")
    print(f"{out.name} · {len(paths)} economies × {len(YEARS)} years")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temp:
        build(Path(sys.argv[1]) if len(sys.argv) > 1 else Path(temp))
