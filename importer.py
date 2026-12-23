"""Parse observation.org observed-species exports against a GBIF snapshot."""

import csv
import io
import json
import re
import unicodedata
from datetime import date


SPECIES_TYPES = {"species", "soort"}
SYNONYM_TYPES = {"synonym", "synoniem"}


def normalise(value):
    return " ".join(unicodedata.normalize("NFC", value).split()).casefold()


def catalogue_index(catalogue):
    species = {}
    names = {}
    for row in catalogue["species"]:
        key = str(row["id"])
        if key in species:
            raise ValueError("The catalogue contains duplicate species IDs.")
        species[key] = row
        names.setdefault(normalise(row["name"]), set()).add(key)
    accepted_names = set(names)
    for name, key in catalogue.get("synonyms", []):
        key = str(key)
        if key not in species:
            raise ValueError("The catalogue contains a synonym with an unknown species ID.")
        name = normalise(name)
        if name not in accepted_names:
            names.setdefault(name, set()).add(key)
    return species, names


def read_date(value):
    value = value.strip()
    if not value:
        return None
    try:
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            raise ValueError("Invalid date format.")
        return date.fromisoformat(value).isoformat()
    except ValueError as exc:
        raise ValueError("Invalid first-observed date.") from exc


def parse_csv(text, catalogue):
    species, names = catalogue_index(catalogue)
    if not text.strip():
        raise ValueError("The CSV is empty.")
    try:
        dialect = csv.Sniffer().sniff(text.splitlines()[0], delimiters=",;\t")
        reader = csv.DictReader(io.StringIO(text.lstrip("\ufeff"), newline=""), dialect=dialect, strict=True)
        if reader.fieldnames is None:
            raise ValueError("The CSV has no header.")
        headers = [normalise(h) for h in reader.fieldnames]
        required = {"scientific name", "species type", "date first observed"}
        if len(set(headers)) != len(headers) or not required.issubset(headers):
            raise ValueError("Expected an observation.org observed-species CSV with unique headers.")
        reader.fieldnames = headers
        matched = {}
        review = []
        rows = 0
        for row in reader:
            if not any(row.values()):
                continue
            rows += 1
            if None in row or any(value is None for value in row.values()):
                raise ValueError(f"CSV row {reader.line_num} has the wrong number of columns.")
            name = row["scientific name"].strip()
            kind = normalise(row["species type"])
            certainty = normalise(row.get("is certain", ""))
            reason = None
            if not name:
                reason = "Missing scientific name"
            elif certainty and certainty not in {"yes", "true", "1", "ja"}:
                reason = "Uncertain or unrecognised identification"
            elif kind not in SPECIES_TYPES | SYNONYM_TYPES:
                reason = "Not identified as a species"
            elif not re.fullmatch(r"[^\W\d_]+(?:[-'][^\W\d_]+)*\s+[^\W\d_]+(?:[-'][^\W\d_]+)*", name, re.UNICODE):
                reason = "Name needs review"
            else:
                candidates = names.get(normalise(name), set())
                if not candidates:
                    reason = "Not found in the bee catalogue"
                elif len(candidates) != 1:
                    reason = "Ambiguous catalogue match"
            try:
                observed = read_date(row["date first observed"])
            except ValueError:
                reason = reason or "Invalid first-observed date"
                observed = None
            if reason:
                review.append({"name": name or "(missing name)", "reason": reason, "row": reader.line_num})
                continue
            key = next(iter(candidates))
            name_key = normalise(name)
            previous = matched.get(name_key)
            if previous is None:
                bee = species[key]
                entry_id = key if name_key == normalise(bee["name"]) else f"synonym:{name_key}"
                matched[name_key] = {"id": entry_id, "name": name, "accepted_name": bee["name"],
                                     "family": bee["family"], "date": observed,
                                     "female_body_length_mm": bee.get("female_body_length_mm"),
                                     "body_length_basis": bee.get("body_length_basis")}
                for field in ("female_itd_mm", "itd_sample_size", "itd_source"):
                    if field in bee:
                        matched[name_key][field] = bee[field]
            elif observed and (not previous["date"] or observed < previous["date"]):
                previous["date"] = observed
    except csv.Error as exc:
        raise ValueError("The CSV is malformed.") from exc
    return {"species": sorted(matched.values(), key=lambda item: (item["family"], item["name"])),
            "review": review, "rows": rows}


def parse_json(text, catalogue_json):
    return json.dumps(parse_csv(text, json.loads(catalogue_json)), ensure_ascii=False)
