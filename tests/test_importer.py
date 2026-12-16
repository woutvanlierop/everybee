import unittest

from importer import parse_csv


CATALOGUE = {
    "species": [
        {"id": 1, "name": "Bombus terrestris", "family": "Apidae"},
        {"id": 2, "name": "Andrena fulva", "family": "Andrenidae"},
    ],
    "synonyms": [["Bombus oldname", "1"], ["Ambigua example", "1"], ["Ambigua example", "2"]],
}
HEADER = "name,scientific name,group,date first observed,date last observed,number of observations,number of individuals,number of photos,number of sounds,species type\n"


class ImporterTests(unittest.TestCase):
    def test_observed_species_deduplicates_synonyms_and_keeps_earliest_date(self):
        result = parse_csv(HEADER + "Bee,Bombus terrestris,Bees,2024-06-01,,,,,,soort\n"
                           "Bee,Bombus oldname,Bees,2023-04-02,,,,,,synoniem\n", CATALOGUE)
        self.assertEqual(len(result["species"]), 1)
        self.assertEqual(result["species"][0]["date"], "2023-04-02")
        self.assertEqual(result["review"], [])

    def test_accepted_name_takes_priority_over_conflicting_synonym(self):
        catalogue = {**CATALOGUE, "synonyms": CATALOGUE["synonyms"] + [["Bombus terrestris", "2"]]}
        result = parse_csv(HEADER + "Bee,bombus terrestris,Bees,2024-06-01,,,,,,soort\n", catalogue)
        self.assertEqual([species["id"] for species in result["species"]], ["1"])
        self.assertEqual(result["review"], [])

    def test_duplicate_accepted_names_remain_ambiguous(self):
        catalogue = {**CATALOGUE, "species": CATALOGUE["species"] +
                     [{"id": 3, "name": "Bombus terrestris", "family": "Apidae"}]}
        result = parse_csv(HEADER + "Bee,Bombus terrestris,Bees,2024-06-01,,,,,,soort\n", catalogue)
        self.assertEqual(result["species"], [])
        self.assertEqual(result["review"][0]["reason"], "Ambiguous catalogue match")

    def test_unknown_ambiguous_subspecies_and_invalid_date_need_review(self):
        result = parse_csv(HEADER + "Bee,Unknown species,Bees,2024-01-01,,,,,,soort\n"
                           "Bee,Ambigua example,Bees,2024-01-01,,,,,,species\n"
                           "Bee,Bombus terrestris africanus,Bees,2024-01-01,,,,,,ondersoort\n"
                           "Bee,Andrena fulva,Bees,2024-99-01,,,,,,soort\n", CATALOGUE)
        self.assertEqual(result["species"], [])
        self.assertEqual([row["reason"] for row in result["review"]],
                         ["Not found in the bee catalogue", "Ambiguous catalogue match",
                          "Not identified as a species", "Invalid first-observed date"])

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
