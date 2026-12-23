import json
import math
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from importer import normalise
from scripts import build_catalogue


class CatalogueBuilderTests(unittest.TestCase):
    def test_published_snapshot_covers_families_and_resolves_synonyms(self):
        catalogue = json.loads(build_catalogue.OUTPUT.read_text(encoding="utf-8"))
        species = catalogue["species"]
        keys = {str(row["id"]) for row in species}
        self.assertEqual(len(keys), len(species))
        self.assertEqual({row["family"] for row in species}, set(build_catalogue.FAMILIES))
        self.assertTrue(catalogue["synonyms"])
        self.assertTrue(all(name and key in keys for name, key in catalogue["synonyms"]))
        accepted_names = {normalise(row["name"]) for row in species}
        self.assertTrue(all(normalise(name) not in accepted_names for name, _ in catalogue["synonyms"]))
        self.assertTrue(all(row["female_body_length_mm"] > 0 for row in species))
        self.assertEqual({row["body_length_basis"] for row in species},
                         {"species", "itd_estimate", "itd_extrapolation", "genus", "family", "all_bees"})
        self.assertTrue(any(row.get("itd_source") == "ostwald_2025" for row in species))
        for row in species:
            if "female_itd_mm" in row:
                self.assertGreater(row["female_itd_mm"], 0)
                self.assertGreater(row["itd_sample_size"], 0)
                self.assertIn(row["itd_source"], catalogue["itd_sources"])

    def test_body_length_fallback_uses_genus_then_family_then_bee_mean(self):
        species = [
            {"name": "Bombus terrestris", "family": "Apidae"},
            {"name": "Bombus impatiens", "family": "Apidae"},
            {"name": "Xylocopa violacea", "family": "Apidae"},
            {"name": "Stenotritus pubescens", "family": "Stenotritidae"},
        ]
        measurements = [
            {"name": "Bombus terrestris", "genus": "Bombus", "family": "Apidae",
             "female_body_length_mm": 10.0},
            {"name": "Bombus lucorum", "genus": "Bombus", "family": "Apidae",
             "female_body_length_mm": 14.0},
            {"name": "Amegilla cingulata", "genus": "Amegilla", "family": "Apidae",
             "female_body_length_mm": 20.0},
            {"name": "Andrena flavipes", "genus": "Andrena", "family": "Andrenidae",
             "female_body_length_mm": 8.0},
        ]

        result = build_catalogue.add_female_body_lengths(species, measurements)

        self.assertEqual((result[0]["female_body_length_mm"], result[0]["body_length_basis"]), (10.0, "species"))
        self.assertEqual((result[1]["female_body_length_mm"], result[1]["body_length_basis"]), (12.0, "genus"))
        self.assertEqual((result[2]["female_body_length_mm"], result[2]["body_length_basis"]), (14.667, "family"))
        self.assertEqual((result[3]["female_body_length_mm"], result[3]["body_length_basis"]), (13.0, "all_bees"))

    def test_itd_estimates_precede_fallbacks_but_do_not_affect_fallback_means(self):
        species = [
            {"name": "Bombus impatiens", "family": "Apidae"},
            {"name": "Bombus outside", "family": "Apidae"},
            {"name": "Bombus unknown", "family": "Apidae"},
            {"name": "Bombus terrestris", "family": "Apidae"},
        ]
        measurements = [
            {"name": "Bombus terrestris", "genus": "Bombus", "family": "Apidae",
             "female_body_length_mm": 5.0, "female_itd_mm": 1.0,
             "itd_sample_size": 1, "itd_source": "kendall_2019"},
            {"name": "Bombus lucorum", "genus": "Bombus", "family": "Apidae",
             "female_body_length_mm": 7.0, "female_itd_mm": math.e},
            {"name": "Bombus impatiens", "genus": "Bombus", "family": "Apidae",
             "female_body_length_mm": None, "female_itd_mm": math.sqrt(math.e),
             "itd_sample_size": 3, "itd_source": "kendall_2019"},
            {"name": "Bombus outside", "genus": "Bombus", "family": "Apidae",
             "female_body_length_mm": None, "female_itd_mm": math.e ** 2,
             "itd_sample_size": 3, "itd_source": "kendall_2019"},
        ]
        result = build_catalogue.add_female_body_lengths(species, measurements)
        self.assertEqual((result[0]["female_body_length_mm"], result[0]["body_length_basis"]), (6.0, "itd_estimate"))
        self.assertEqual((result[1]["female_body_length_mm"], result[1]["body_length_basis"]), (9.0, "itd_extrapolation"))
        self.assertEqual((result[2]["female_body_length_mm"], result[2]["body_length_basis"]), (6.0, "genus"))
        self.assertNotIn("female_itd_mm", result[2])
        self.assertEqual((result[3]["female_body_length_mm"], result[3]["body_length_basis"]), (5.0, "species"))

    def test_log_fit_rejects_insufficient_or_constant_itd(self):
        sample = {"female_itd_mm": 2.0, "female_body_length_mm": 8.0}
        for rows in ([sample], [sample, sample]):
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                build_catalogue.fit_log_body_length(rows)

    def test_measurement_reader_rejects_incomplete_itd_metadata(self):
        header = "family,genus,name,female_body_length_mm,sample_size,female_itd_mm,itd_sample_size,itd_source,estimated_body_length_mm\n"
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "measurements.csv"
            path.write_text(header + "Apidae,Bombus,Bombus terrestris,12,2,4,,kendall_2019,\n", encoding="utf-8")
            with patch.object(build_catalogue, "BODY_LENGTHS", path):
                with self.assertRaisesRegex(ValueError, "Invalid or duplicate"):
                    build_catalogue.read_female_body_lengths()

    def test_outdated_estimates_are_rejected_and_can_be_refreshed(self):
        header = "family,genus,name,female_body_length_mm,sample_size,female_itd_mm,itd_sample_size,itd_source,estimated_body_length_mm\n"
        data = (header + "Apidae,Bombus,Bombus first,5,1,1,1,kendall_2019,\n"
                "Apidae,Bombus,Bombus second,7,1,2,1,kendall_2019,\n"
                "Apidae,Bombus,Bombus third,,,4,1,kendall_2019,8\n")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "measurements.csv"
            path.write_text(data, encoding="utf-8")
            with patch.object(build_catalogue, "BODY_LENGTHS", path):
                with self.assertRaisesRegex(ValueError, "outdated"):
                    build_catalogue.read_female_body_lengths()
                build_catalogue.refresh_body_length_estimates()
                rows = build_catalogue.read_female_body_lengths()
        self.assertEqual(rows[2]["estimated_body_length_mm"], 9.0)
        self.assertIsNone(rows[0]["estimated_body_length_mm"])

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

    def test_builder_fetches_accepted_species_and_synonyms(self):
        match = {"matchType": "EXACT", "rank": "FAMILY", "canonicalName": "Apidae", "usageKey": 1}
        with patch.object(build_catalogue, "get_json", return_value=match), \
                patch.object(build_catalogue, "status_records", return_value=iter([])) as status_records:
            list(build_catalogue.family_records("Apidae"))
        self.assertEqual([call.args for call in status_records.call_args_list],
                         [("Apidae", 1, status) for status in build_catalogue.STATUSES])

    def test_builder_maps_synonyms_only_to_included_accepted_species(self):
        records = [
            {"key": 1, "canonicalName": "Bombus terrestris", "taxonomicStatus": "ACCEPTED"},
            {"key": 2, "canonicalName": "Bombus oldname", "taxonomicStatus": "SYNONYM",
             "synonym": True, "acceptedKey": 1},
            {"key": 3, "canonicalName": "Bombus missing", "taxonomicStatus": "SYNONYM",
             "synonym": True, "acceptedKey": 999},
            {"key": 4, "canonicalName": "bombus  terrestris", "taxonomicStatus": "SYNONYM",
             "synonym": True, "acceptedKey": 1},
        ]
        with patch.object(build_catalogue, "FAMILIES", ("Apidae",)), \
                patch.object(build_catalogue, "family_records", return_value=iter(records)):
            catalogue = build_catalogue.build()
        self.assertEqual(catalogue["synonyms"], [("Bombus oldname", "1")])
        self.assertEqual(catalogue["species"][0]["family"], "Apidae")


if __name__ == "__main__":
    unittest.main()
