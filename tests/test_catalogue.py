import json
import unittest
from unittest.mock import patch

from scripts import build_catalogue


class CatalogueBuilderTests(unittest.TestCase):
    def test_published_snapshot_covers_families_without_synonyms(self):
        catalogue = json.loads(build_catalogue.OUTPUT.read_text(encoding="utf-8"))
        species = catalogue["species"]
        keys = {str(row["id"]) for row in species}
        self.assertEqual(len(keys), len(species))
        self.assertEqual({row["family"] for row in species}, set(build_catalogue.FAMILIES))
        self.assertNotIn("synonyms", catalogue)

    def test_pagination_requires_consistent_complete_results(self):
        record = {"datasetKey": build_catalogue.DATASET, "family": "Apidae", "rank": "SPECIES", "taxonomicStatus": "ACCEPTED"}
        responses = [
            {"count": 2, "results": [record], "endOfRecords": False},
            {"count": 2, "results": [record], "endOfRecords": True},
        ]
        with patch.object(build_catalogue, "get_json", side_effect=responses):
            self.assertEqual(list(build_catalogue.status_records("Apidae", 1, "ACCEPTED")), [record, record])

    def test_changing_gbif_results_are_rejected(self):
        record = {"datasetKey": build_catalogue.DATASET, "family": "Apidae", "rank": "SPECIES", "taxonomicStatus": "ACCEPTED"}
        responses = [
            {"count": 2, "results": [record], "endOfRecords": False},
            {"count": 3, "results": [record], "endOfRecords": True},
        ]
        with patch.object(build_catalogue, "get_json", side_effect=responses):
            with self.assertRaisesRegex(ValueError, "count changed"):
                list(build_catalogue.status_records("Apidae", 1, "ACCEPTED"))

    def test_builder_fetches_only_accepted_species(self):
        match = {"matchType": "EXACT", "rank": "FAMILY", "canonicalName": "Apidae", "usageKey": 1}
        with patch.object(build_catalogue, "get_json", return_value=match), \
                patch.object(build_catalogue, "status_records", return_value=iter([])) as status_records:
            list(build_catalogue.family_records("Apidae"))
        status_records.assert_called_once_with("Apidae", 1, "ACCEPTED")

    def test_builder_emits_accepted_species_only(self):
        records = [
            {"key": 1, "canonicalName": "Bombus terrestris", "taxonomicStatus": "ACCEPTED"},
        ]
        with patch.object(build_catalogue, "FAMILIES", ("Apidae",)), \
                patch.object(build_catalogue, "family_records", return_value=iter(records)):
            catalogue = build_catalogue.build()
        self.assertNotIn("synonyms", catalogue)
        self.assertEqual(catalogue["species"][0]["family"], "Apidae")


if __name__ == "__main__":
    unittest.main()
