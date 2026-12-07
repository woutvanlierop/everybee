"""Build an immutable local snapshot from the public GBIF species API."""

import json
import os
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "data" / "bee-catalogue.json"
API = "https://api.gbif.org/v1/species"
DATASET = "d7dddbf4-2cf0-4f39-9b2a-bb099caae36c"
FAMILIES = ("Apidae", "Andrenidae", "Colletidae", "Halictidae", "Megachilidae", "Melittidae", "Stenotritidae")
STATUSES = ("ACCEPTED", "SYNONYM", "HOMOTYPIC_SYNONYM", "HETEROTYPIC_SYNONYM")
PAGE_SIZE = 1000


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
    for status in STATUSES:
        yield from status_records(family, match["usageKey"], status)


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


def build():
    species = {}
    synonyms = set()
    for family in FAMILIES:
        count = 0
        missing_names = 0
        for record in family_records(family):
            name = record.get("canonicalName")
            if not name:
                missing_names += 1
                continue
            if record.get("taxonomicStatus") == "ACCEPTED":
                species[str(record["key"])] = {"id": record["key"], "name": name, "family": family}
                count += 1
            elif record.get("synonym") and record.get("acceptedKey"):
                synonyms.add((name, str(record["acceptedKey"])))
        if count == 0:
            raise ValueError(f"No accepted species found in {family}.")
        print(f"{family}: {count} accepted species", flush=True)
        if missing_names:
            print(f"{family}: {missing_names} records without a canonical name excluded", flush=True)
    included = sorted((name, key) for name, key in synonyms if key in species)
    return {"version": 1, "source": "GBIF Backbone Taxonomy", "dataset": DATASET,
            "retrieved": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "families": list(FAMILIES), "species": sorted(species.values(), key=lambda row: row["id"]),
            "synonyms": included}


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
    print(f"Saved {len(catalogue['species'])} species and {len(catalogue['synonyms'])} synonyms to {OUTPUT}.")


if __name__ == "__main__":
    main()
