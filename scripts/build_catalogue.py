"""Build an immutable local snapshot from the public GBIF species API."""

import csv
import json
import math
import os
import tempfile
import time
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data" / "bee-catalogue.json"
BODY_LENGTHS = ROOT / "data" / "female-bee-lengths.csv"
API = "https://api.gbif.org/v1/species"
DATASET = "d7dddbf4-2cf0-4f39-9b2a-bb099caae36c"
FAMILIES = ("Apidae", "Andrenidae", "Colletidae", "Halictidae", "Megachilidae", "Melittidae", "Stenotritidae")
PAGE_SIZE = 1000
BODY_LENGTH_SOURCE = {
    "dataset": "Global dataset of bee and hoverfly body weight (mg) and co-varying traits",
    "citation": "Kendall et al. (2019), Pollinator size and its consequences: Robust estimates of body size in pollinating insects.",
    "doi": "https://doi.org/10.1002/ece3.4835",
    "data_url": "https://hdl.handle.net/1959.11/62414",
    "source_file": "https://github.com/liamkendall/pollimetry/blob/5234bba4373342c907d393e78768e929d98617b8/data/pollimetry_dataset.rdata",
    "license": "CC0 1.0",
    "measurement": "Mean body length (BL, mm) of female specimens.",
    "retrieved": "2026-12-16",
    "fallback": "Species mean, then genus mean, family mean, then mean across measured bee species.",
}


def get_json(path, params):
    request = Request(f"{API}{path}?{urlencode(params)}", headers={"User-Agent": "EverybeeCatalogue/0.1 (GBIF taxonomy snapshot)"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=60) as response:
                return json.load(response)
        except (HTTPError, URLError, TimeoutError):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def family_records(family):
    match = get_json("/match", {"name": family, "rank": "FAMILY", "kingdom": "Animalia", "strict": "true"})
    if match.get("matchType") != "EXACT" or match.get("rank") != "FAMILY" or match.get("canonicalName") != family:
        raise ValueError(f"GBIF did not return an exact family match for {family}.")
    yield from status_records(family, match["usageKey"], "ACCEPTED")


def status_records(family, family_key, status):
    offset = 0
    expected = None
    while True:
        page = get_json("/search", {"datasetKey": DATASET, "highertaxon_key": family_key,
                                    "rank": "SPECIES", "status": status, "limit": PAGE_SIZE, "offset": offset})
        if expected is None:
            expected = page["count"]
        elif page["count"] != expected:
            raise ValueError(f"GBIF result count changed while fetching {family}; retry.")
        records = page["results"]
        print(f"{family} {status}: fetched {offset + len(records)} of {expected} records", flush=True)
        for record in records:
            if (record.get("datasetKey") != DATASET or record.get("family") != family
                    or record.get("rank") != "SPECIES" or record.get("taxonomicStatus") != status):
                raise ValueError(f"Unexpected GBIF result while fetching {family}.")
            yield record
        offset += len(records)
        if page["endOfRecords"]:
            if offset != expected:
                raise ValueError(f"Incomplete GBIF result for {family}: {offset} of {expected}.")
            break
        if not records:
            raise ValueError(f"GBIF returned an empty page for {family}.")


def read_female_body_lengths():
    required = {"family", "genus", "name", "female_body_length_mm", "sample_size"}
    records = []
    seen = set()
    with BODY_LENGTHS.open(encoding="utf-8", newline="") as file:
        reader = csv.DictReader(file)
        if not reader.fieldnames or not required.issubset(reader.fieldnames):
            raise ValueError(f"{BODY_LENGTHS} is missing required columns.")
        for row in reader:
            name = row["name"].strip()
            genus = row["genus"].strip()
            family = row["family"].strip()
            try:
                body_length = float(row["female_body_length_mm"])
                sample_size = int(row["sample_size"])
            except (TypeError, ValueError) as exc:
                raise ValueError(f"Invalid female body-length record for {name}.") from exc
            key = name.casefold()
            if (not name or name.split()[0] != genus or not family
                    or not math.isfinite(body_length) or body_length <= 0 or sample_size <= 0
                    or key in seen):
                raise ValueError(f"Invalid or duplicate female body-length record for {name}.")
            seen.add(key)
            records.append({
                "family": family,
                "genus": genus,
                "name": name,
                "female_body_length_mm": body_length,
                "sample_size": sample_size,
            })
    if not records:
        raise ValueError(f"No female body-length records found in {BODY_LENGTHS}.")
    return records


def add_female_body_lengths(species, measurements):
    by_name = {row["name"].casefold(): row for row in measurements}
    by_genus = defaultdict(list)
    by_family = defaultdict(list)
    for row in measurements:
        length = row["female_body_length_mm"]
        by_genus[row["genus"]].append(length)
        by_family[row["family"]].append(length)
    bee_mean = math.fsum(row["female_body_length_mm"] for row in measurements) / len(measurements)

    for row in species:
        measured = by_name.get(row["name"].casefold())
        genus_lengths = by_genus.get(row["name"].split()[0])
        if measured:
            length = measured["female_body_length_mm"]
            basis = "species"
        elif genus_lengths:
            length = math.fsum(genus_lengths) / len(genus_lengths)
            basis = "genus"
        elif by_family.get(row["family"]):
            length = math.fsum(by_family[row["family"]]) / len(by_family[row["family"]])
            basis = "family"
        else:
            length = bee_mean
            basis = "all_bees"
        row["female_body_length_mm"] = round(length, 3)
        row["body_length_basis"] = basis
    return species


def build():
    species = {}
    for family in FAMILIES:
        count = 0
        missing_names = 0
        for record in family_records(family):
            name = record.get("canonicalName")
            if not name:
                missing_names += 1
                continue
            species[str(record["key"])] = {"id": record["key"], "name": name, "family": family}
            count += 1
        if count == 0:
            raise ValueError(f"No accepted species found in {family}.")
        print(f"{family}: {count} accepted species", flush=True)
        if missing_names:
            print(f"{family}: {missing_names} records without a canonical name excluded", flush=True)
    rows = sorted(species.values(), key=lambda row: row["id"])
    add_female_body_lengths(rows, read_female_body_lengths())
    return {"version": 1, "source": "GBIF Backbone Taxonomy", "dataset": DATASET,
            "retrieved": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "families": list(FAMILIES), "body_length_source": BODY_LENGTH_SOURCE, "species": rows}


def main():
    catalogue = build()
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    temp = None
    try:
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", newline="\n", dir=OUTPUT.parent, delete=False) as file:
            temp = file.name
            json.dump(catalogue, file, ensure_ascii=False, separators=(",", ":"))
            file.write("\n")
        os.replace(temp, OUTPUT)
    finally:
        if temp and os.path.exists(temp):
            os.unlink(temp)
    print(f"Saved {len(catalogue['species'])} accepted species to {OUTPUT}.")


if __name__ == "__main__":
    main()
