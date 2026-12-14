import json
import runpy
import unittest
from pathlib import Path

catalog = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/catalog.py"))
sample = (catalog["ROOT"] / "src/gloves.txt").read_text(encoding="utf-8")


class CatalogTests(unittest.TestCase):
    def test_conflicts(self):
        db = json.loads(catalog["source"]("poe2db.json"))
        for changed in [sample.replace("10-19", "10-20"), sample.replace("+11", "+20"),
                        sample.replace("攻击, 速度", "速度")]:
            output = catalog["convert"](changed, db)
            self.assertEqual(output["report"]["matched"], 3)
            self.assertTrue(output["report"]["unmatched"])

    def test_high_tier_conflict(self):
        db = json.loads(catalog["source"]("poe2db.json"))
        row = next(r for r in db if r["level"] == 82)
        row["text"] = "冰霜抗性 +(41—45)%"
        output = catalog["convert"](sample, db)
        self.assertEqual(output["report"]["matched"], 4)
        self.assertTrue(output["report"]["unmatched"])
        self.assertEqual(len(output["tiers"]), 28)

    def test_ambiguous(self):
        db = json.loads(catalog["source"]("poe2db.json"))
        output = catalog["convert"](sample, db + db[:1])
        self.assertEqual(output["report"]["matched"], 3)
        self.assertTrue(output["report"]["unmatched"])


if __name__ == "__main__":
    unittest.main()
