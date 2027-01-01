"""Tests for tools/build_subjects_map.py. Standard library only."""

import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import build_subjects_map as build  # noqa: E402

BOOK = {
    "sources": [],
    "schemes": {"std": {"short": "STD", "source": {"name": "Standard", "licence": "CC0"}}},
    "categories": {"std:12": {"name": "Cells", "url": "https://example.org/12"}, "std:Birds": {"name": "Birds"}},
}
GOOD = "# life | Life\n## animals | Animals | std:Birds\n- Birds & bees | std:12 + std:Birds | Eggs; Wings\n- Fish [fish-in-water] | - | Gills\n"

# Every id the map had before it had sections (31 Dec 2026): courses, also ones only on Mark's PC, hang on these.
FIRST_AREAS = """computer-architecture operating-systems networks-and-the-internet programming-and-software data-and-databases
artificial-intelligence computer-security electronics semiconductor-manufacturing mechanical-engineering civil-engineering
energy-technology transport-and-aerospace robotics-and-control motion-and-forces heat-and-matter waves-and-light
electricity-and-magnetism quantum-and-particle-physics relativity astronomy-and-space atoms-and-bonding chemical-reactions
organic-chemistry materials geology weather-and-climate oceans-and-water geography cells-and-molecules genetics evolution
animals-and-plants ecology microbes the-human-body disease-and-treatment the-brain psychology food-and-fitness ancient-history
medieval-history early-modern-history modern-history history-of-science-and-technology economics money-and-business
politics-and-government law society-and-culture philosophy language literature music visual-arts-and-design""".split()


class Outline(unittest.TestCase):
    def test_reads_ids_matches_and_topics(self):
        birds, fish = build.build_map({"life": GOOD}, BOOK)["root"]["children"][0]["children"][0]["children"]
        self.assertEqual((birds["id"], birds["items"]), ("birds-bees", ["Eggs", "Wings"]))
        self.assertEqual(birds["matches"], [{"in": "STD 12", "name": "Cells", "url": "https://example.org/12"}, {"in": "STD", "name": "Birds"}])
        self.assertEqual((fish["id"], fish["name"], "matches" in fish), ("fish-in-water", "Fish", False))

    def test_refuses_what_it_cannot_trust(self):
        for bad, why in [
            (GOOD.replace("std:12", "std:99"), "not in categories.json"),
            (GOOD.replace("Eggs; Wings", "Eggs; eggs"), "same one twice"),
            (GOOD.replace("fish-in-water", "animals"), "used twice"),
            (GOOD.replace(" | Gills", ""), "cannot read"),
            ("# life | Life\n## animals | Animals | -\n", "no sections"),
        ]:
            with self.subTest(why), self.assertRaisesRegex(build.BuildError, why):
                build.build_map({"life": bad}, BOOK)


class RealMap(unittest.TestCase):
    def test_the_map_in_git_is_what_the_outlines_say(self):
        self.assertEqual(build.OUTPUT.read_text(encoding="utf-8"), build.serialise(build.load()))

    def test_every_first_area_is_still_there(self):
        document = json.loads(build.OUTPUT.read_text(encoding="utf-8"))
        areas = {area["id"] for subject in document["root"]["children"] for area in subject["children"]}
        self.assertEqual(len(FIRST_AREAS), 55)
        self.assertEqual(set(FIRST_AREAS) - areas, set())


if __name__ == "__main__":
    unittest.main()
