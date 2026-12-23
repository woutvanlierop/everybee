import unittest

from importer import parse_csv


CATALOGUE = {
    "species": [
        {"id": 1, "name": "Bombus terrestris", "family": "Apidae",
         "female_body_length_mm": 12.5, "body_length_basis": "species",
         "female_itd_mm": 4.2, "itd_sample_size": 3, "itd_source": "kendall_2019"},
        {"id": 2, "name": "Andrena fulva", "family": "Andrenidae",
         "female_body_length_mm": 9.0, "body_length_basis": "genus"},
    ],
}
HEADER = "name,scientific name,group,date first observed,date last observed,number of observations,number of individuals,number of photos,number of sounds,species type\n"


class ImporterTests(unittest.TestCase):
    def test_observed_species_deduplicates_accepted_names_and_keeps_earliest_date(self):
        result = parse_csv(HEADER + "Bee,Bombus terrestris,Bees,2024-06-01,,,,,,soort\n"
                           "Bee,Bombus terrestris,Bees,2023-04-02,,,,,,soort\n", CATALOGUE)
        self.assertEqual(len(result["species"]), 1)
        self.assertEqual(result["species"][0]["date"], "2023-04-02")
        self.assertEqual(result["species"][0]["accepted_name"], "Bombus terrestris")
        self.assertEqual(result["species"][0]["female_body_length_mm"], 12.5)
        self.assertEqual(result["species"][0]["body_length_basis"], "species")
        self.assertEqual((result["species"][0]["female_itd_mm"], result["species"][0]["itd_sample_size"],
                          result["species"][0]["itd_source"]), (4.2, 3, "kendall_2019"))
        self.assertEqual(result["review"], [])

    def test_synonym_and_accepted_name_are_separate_and_share_measurements(self):
        catalogue = {**CATALOGUE, "synonyms": [["Bombus oldname", "1"]]}
        result = parse_csv(HEADER + "Bee,Bombus terrestris,Bees,2024-06-01,,,,,,soort\n"
                           "Bee,Bombus oldname,Bees,2024-05-01,,,,,,synoniem\n"
                           "Bee,bombus oldname,Bees,2023-04-02,,,,,,species\n", catalogue)
        synonym, accepted = result["species"]
        self.assertEqual((synonym["name"], synonym["date"]), ("Bombus oldname", "2023-04-02"))
        self.assertEqual((accepted["name"], accepted["date"]), ("Bombus terrestris", "2024-06-01"))
        self.assertEqual(synonym["accepted_name"], "Bombus terrestris")
        self.assertNotEqual(synonym["id"], accepted["id"])
        for field in ("family", "female_body_length_mm", "body_length_basis",
                      "female_itd_mm", "itd_sample_size", "itd_source"):
            self.assertEqual(synonym[field], accepted[field])
        self.assertEqual(result["review"], [])

    def test_accepted_names_take_priority_over_conflicting_synonyms(self):
        catalogue = {**CATALOGUE, "synonyms": [
            ["bombus  terrestris", "2"], ["Ambigua example", "1"], ["Ambigua example", "2"]]}
        result = parse_csv(HEADER + "Bee,Bombus terrestris,Bees,2024-06-01,,,,,,soort\n"
                           "Bee,Ambigua example,Bees,2024-06-01,,,,,,synoniem\n", catalogue)
        self.assertEqual([item["id"] for item in result["species"]], ["1"])
        self.assertEqual(result["species"][0]["female_body_length_mm"], 12.5)
        self.assertEqual([item["reason"] for item in result["review"]], ["Ambiguous catalogue match"])

    def test_invalid_synonym_target_is_rejected(self):
        catalogue = {**CATALOGUE, "synonyms": [["Bombus oldname", "999"]]}
        with self.assertRaisesRegex(ValueError, "unknown species ID"):
            parse_csv(HEADER, catalogue)

    def test_duplicate_accepted_names_remain_ambiguous(self):
        catalogue = {**CATALOGUE, "species": CATALOGUE["species"] +
                     [{"id": 3, "name": "Bombus terrestris", "family": "Apidae"}]}
        result = parse_csv(HEADER + "Bee,Bombus terrestris,Bees,2024-06-01,,,,,,soort\n", catalogue)
        self.assertEqual(result["species"], [])
        self.assertEqual(result["review"][0]["reason"], "Ambiguous catalogue match")

    def test_unknown_subspecies_and_invalid_date_need_review(self):
        result = parse_csv(HEADER + "Bee,Unknown species,Bees,2024-01-01,,,,,,soort\n"
                           "Bee,Bombus terrestris africanus,Bees,2024-01-01,,,,,,ondersoort\n"
                           "Bee,Andrena fulva,Bees,2024-99-01,,,,,,soort\n", CATALOGUE)
        self.assertEqual(result["species"], [])
        self.assertEqual([row["reason"] for row in result["review"]],
                         ["Not found in the bee catalogue", "Not identified as a species",
                          "Invalid first-observed date"])

    def test_bom_semicolon_and_uncertain(self):
        text = "\ufeffscientific name;species type;date first observed;is certain\nBombus terrestris;species;2024-01-01;no\n"
        result = parse_csv(text, CATALOGUE)
        self.assertEqual(result["review"][0]["reason"], "Uncertain or unrecognised identification")
        self.assertEqual(result["species"], [])

    def test_bad_files_fail_explicitly(self):
        for text in ("", "scientific name,date\nBombus terrestris,2024-01-01\n",
                     HEADER + 'Bee,"Bombus terrestris,Bees,2024-01-01,,,,,soort\n',
                     HEADER + "Bee,Bombus terrestris\n"):
            with self.subTest(text=text), self.assertRaises(ValueError):
                parse_csv(text, CATALOGUE)


if __name__ == "__main__":
    unittest.main()
