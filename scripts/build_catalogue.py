"""Build an immutable local snapshot from the public GBIF species API."""

import argparse
import csv
import json
import math
import os
import tempfile
import time
import unicodedata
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
STATUSES = ("ACCEPTED", "SYNONYM", "HOMOTYPIC_SYNONYM", "HETEROTYPIC_SYNONYM")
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
    "fallback": "Species mean, then ITD-based estimate, genus mean, family mean, then mean across measured bee taxa.",
}
ITD_SOURCES = {
    "kendall_2019": {
        "data_url": "https://hdl.handle.net/1959.11/62414",
        "source_file": BODY_LENGTH_SOURCE["source_file"],
        "license": "CC0 1.0",
    },
    "ostwald_2025": {
        "citation": "Ostwald et al. (2025), Estimating body size in the large carpenter bees (Xylocopa).",
        "doi": "https://doi.org/10.17161/jom.vi125.23025",
        "data_url": "https://doi.org/10.5281/zenodo.11106427",
        "source_file": "https://github.com/mostwald/Estimating-Xylocopa-body-size/blob/3beda67ae1b29fbb1d364b5e3c3e31bddc3af0bf/Data/Xylocopa_Morphometrics.csv",
        "license": "CC0 1.0",
    },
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


def read_female_body_lengths(validate_estimates=True):
    required = {"family", "genus", "name", "female_body_length_mm", "sample_size",
                "female_itd_mm", "itd_sample_size", "itd_source", "estimated_body_length_mm"}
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
                body_length = float(row["female_body_length_mm"]) if row["female_body_length_mm"] else None
                sample_size = int(row["sample_size"]) if row["sample_size"] else None
                itd = float(row["female_itd_mm"]) if row["female_itd_mm"] else None
                itd_sample_size = int(row["itd_sample_size"]) if row["itd_sample_size"] else None
                estimate = float(row["estimated_body_length_mm"]) if row["estimated_body_length_mm"] else None
            except (TypeError, ValueError) as exc:
                raise ValueError(f"Invalid female measurement record for {name}.") from exc
            itd_source = row["itd_source"].strip()
            key = name.casefold()
            if (not name or name.split()[0] != genus or not family
                    or (body_length is None) != (sample_size is None)
                    or (itd is None) != (itd_sample_size is None)
                    or (itd is None) != (not itd_source)
                    or (body_length is not None and (not math.isfinite(body_length) or body_length <= 0 or sample_size <= 0))
                    or (itd is not None and (not math.isfinite(itd) or itd <= 0 or itd_sample_size <= 0
                                             or itd_source not in ITD_SOURCES))
                    or (estimate is not None and (not math.isfinite(estimate) or estimate <= 0))
                    or (estimate is not None and (body_length is not None or itd is None))
                    or (body_length is None and itd is None)
                    or key in seen):
                raise ValueError(f"Invalid or duplicate female measurement record for {name}.")
            seen.add(key)
            records.append({
                "family": family,
                "genus": genus,
                "name": name,
                "female_body_length_mm": body_length,
                "sample_size": sample_size,
                "female_itd_mm": itd,
                "itd_sample_size": itd_sample_size,
                "itd_source": itd_source or None,
                "estimated_body_length_mm": estimate,
            })
    if not records:
        raise ValueError(f"No female body-length records found in {BODY_LENGTHS}.")
    if validate_estimates:
        model = fit_log_body_length(records)
        for row in records:
            if row["female_body_length_mm"] is None and row["female_itd_mm"] is not None:
                expected = estimate_body_length(row["female_itd_mm"], model)
                if row["estimated_body_length_mm"] != expected:
                    raise ValueError(f"Missing or outdated ITD-based body-length estimate for {row['name']}; "
                                     "run the builder with --refresh-estimates.")
    return records


def fit_log_body_length(measurements):
    pairs = [(row["female_itd_mm"], row["female_body_length_mm"])
             for row in measurements
             if row.get("female_itd_mm") is not None and row.get("female_body_length_mm") is not None]
    if len(pairs) < 2:
        raise ValueError("At least two paired female body-length and ITD measurements are required.")
    log_pairs = [(math.log(itd), length) for itd, length in pairs]
    mean_x = math.fsum(x for x, _ in log_pairs) / len(pairs)
    mean_y = math.fsum(y for _, y in pairs) / len(pairs)
    variance_x = math.fsum((x - mean_x) ** 2 for x, _ in log_pairs)
    if variance_x <= 0:
        raise ValueError("Paired ITD measurements must contain more than one distinct value.")
    slope = math.fsum((x - mean_x) * (y - mean_y) for x, y in log_pairs) / variance_x
    intercept = mean_y - slope * mean_x
    residual = math.fsum((y - intercept - slope * x) ** 2 for x, y in log_pairs)
    variance_y = math.fsum((y - mean_y) ** 2 for _, y in pairs)
    return {
        "formula": "female_body_length_mm = intercept + slope * ln(female_itd_mm)",
        "intercept": intercept, "slope": slope, "sample_size": len(pairs),
        "itd_min_mm": min(itd for itd, _ in pairs),
        "itd_max_mm": max(itd for itd, _ in pairs),
        "r_squared": 1 - residual / variance_y if variance_y else None,
        "rmse_mm": math.sqrt(residual / len(pairs)),
    }


def estimate_body_length(itd, model):
    estimate = model["intercept"] + model["slope"] * math.log(itd)
    if not math.isfinite(estimate) or round(estimate, 3) <= 0:
        raise ValueError(f"ITD {itd} mm produces an invalid body-length estimate.")
    return round(estimate, 3)


def refresh_body_length_estimates():
    measurements = read_female_body_lengths(validate_estimates=False)
    model = fit_log_body_length(measurements)
    with BODY_LENGTHS.open(encoding="utf-8", newline="") as file:
        reader = csv.DictReader(file)
        fields = reader.fieldnames
        rows = list(reader)
    for row, measurement in zip(rows, measurements):
        itd = measurement["female_itd_mm"]
        row["estimated_body_length_mm"] = (
            estimate_body_length(itd, model) if itd is not None and measurement["female_body_length_mm"] is None else ""
        )
    temp = None
    try:
        with tempfile.NamedTemporaryFile("w", encoding="utf-8", newline="", dir=BODY_LENGTHS.parent, delete=False) as file:
            temp = file.name
            writer = csv.DictWriter(file, fieldnames=fields, lineterminator="\n")
            writer.writeheader()
            writer.writerows(rows)
        os.replace(temp, BODY_LENGTHS)
    finally:
        if temp and os.path.exists(temp):
            os.unlink(temp)
    print(f"Updated ITD-based estimates in {BODY_LENGTHS}.")


def add_female_body_lengths(species, measurements, model=None):
    by_name = {row["name"].casefold(): row for row in measurements}
    by_genus = defaultdict(list)
    by_family = defaultdict(list)
    body_measurements = [row for row in measurements if row.get("female_body_length_mm") is not None]
    if not body_measurements:
        raise ValueError("No female body-length measurements available.")
    for row in body_measurements:
        length = row["female_body_length_mm"]
        by_genus[row["genus"]].append(length)
        by_family[row["family"]].append(length)
    bee_mean = math.fsum(row["female_body_length_mm"] for row in body_measurements) / len(body_measurements)

    for row in species:
        measured = by_name.get(row["name"].casefold())
        genus_lengths = by_genus.get(row["name"].split()[0])
        if measured and measured.get("female_body_length_mm") is not None:
            length = measured["female_body_length_mm"]
            basis = "species"
        elif measured and measured.get("female_itd_mm") is not None:
            if model is None:
                model = fit_log_body_length(measurements)
            itd = measured["female_itd_mm"]
            length = estimate_body_length(itd, model)
            basis = "itd_estimate" if model["itd_min_mm"] <= itd <= model["itd_max_mm"] else "itd_extrapolation"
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
        for field in ("female_itd_mm", "itd_sample_size", "itd_source"):
            row.pop(field, None)
        if measured and measured.get("female_itd_mm") is not None:
            row["female_itd_mm"] = measured["female_itd_mm"]
            row["itd_sample_size"] = measured["itd_sample_size"]
            row["itd_source"] = measured["itd_source"]
    return species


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
            if record["taxonomicStatus"] == "ACCEPTED":
                species[str(record["key"])] = {"id": record["key"], "name": name, "family": family}
                count += 1
            elif record.get("synonym") and record.get("acceptedKey"):
                synonyms.add((name, str(record["acceptedKey"])))
        if count == 0:
            raise ValueError(f"No accepted species found in {family}.")
        print(f"{family}: {count} accepted species", flush=True)
        if missing_names:
            print(f"{family}: {missing_names} records without a canonical name excluded", flush=True)
    rows = sorted(species.values(), key=lambda row: row["id"])
    measurements = read_female_body_lengths()
    model = fit_log_body_length(measurements)
    add_female_body_lengths(rows, measurements, model)
    def normalise_name(name):
        return " ".join(unicodedata.normalize("NFC", name).split()).casefold()

    accepted_names = {normalise_name(row["name"]) for row in rows}
    return {"version": 1, "source": "GBIF Backbone Taxonomy", "dataset": DATASET,
            "retrieved": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "families": list(FAMILIES), "body_length_source": BODY_LENGTH_SOURCE, "body_length_model": model,
            "itd_sources": ITD_SOURCES, "species": rows,
            "synonyms": sorted((name, key) for name, key in synonyms
                               if key in species
                               and normalise_name(name) not in accepted_names)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh-estimates", action="store_true", help="Update the CSV's ITD-based estimates without downloading taxonomy.")
    if parser.parse_args().refresh_estimates:
        refresh_body_length_estimates()
        return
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
    print(f"Saved {len(catalogue['species'])} accepted species and {len(catalogue['synonyms'])} synonyms to {OUTPUT}.")


if __name__ == "__main__":
    main()
