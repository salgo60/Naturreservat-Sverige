import hashlib
import json
import unittest

from national.findings import RULES, build


def sample(flags=None):
    flags = ["saknar_ref_NVRID", "äldre_lst_revision"] if flags is None else flags
    return {
        "meta": {"utc": "2026-12-16T20:08:43+00:00", "run": "123", "osm_time": "2026-12-16T20:08:23Z"},
        "stats": {"antal": 2, "med_P3613": 2 - int("saknar_P3613" in flags),
                  "med_ref": 2 - int("saknar_ref_NVRID" in flags)},
        "rows": {
            "2000002": {"nv": ["NR", "Ren provpost", 1.1, ""], "wd": {}, "osm": {}, "flags": []},
            "2000519": {"nv": ["NR", "Steneby", 3.586, ""],
                        "wd": {"Q10678418": [["way/66000126"], []]},
                        "osm": {"relation/11372865": {"wikidata": "Q10678418"}}, "flags": flags},
        },
    }


def raw(snapshot):
    return json.dumps(snapshot, ensure_ascii=False).encode()


class FindingsTests(unittest.TestCase):
    def test_every_rule_and_identity(self):
        data = build(raw(sample(list(RULES))))
        self.assertEqual(len(data["findings"]), len(RULES))
        self.assertEqual(set(data["coverage"]["by_rule"]), set(RULES))
        self.assertEqual(len({f["id"] for f in data["findings"]}), len(RULES))
        self.assertEqual(data["coverage"]["nvrid"], 2)
        self.assertEqual(data["coverage"]["nvrid_with_findings"], 1)

    def test_reproducibility_and_provenance(self):
        blob = raw(sample())
        data = build(blob)
        self.assertEqual(data, build(blob))
        self.assertEqual(data["source_snapshot"]["sha256"], hashlib.sha256(blob).hexdigest())
        self.assertTrue(data["source_snapshot"]["run_url"].endswith("/123"))
        finding = next(f for f in data["findings"] if f["rule_id"] == "saknar_ref_NVRID")
        self.assertEqual(finding["id"], "NVRID:2000519:saknar_ref_NVRID")
        self.assertEqual(finding["status"], "observed")
        self.assertEqual(finding["evidence_pointer"], "/rows/2000519")
        self.assertEqual(finding["source_links"]["osm"], ["https://www.openstreetmap.org/relation/11372865"])
        self.assertIn("regulations", data["not_checked"])

    def test_stable_id_after_name_or_run_change(self):
        first = sample()
        second = sample()
        second["rows"]["2000519"]["nv"][1] = "Nytt namn"
        second["meta"]["run"] = "124"
        self.assertEqual([f["id"] for f in build(raw(first))["findings"]],
                         [f["id"] for f in build(raw(second))["findings"]])

    def test_duplicate_flags_fail(self):
        with self.assertRaises(ValueError):
            build(raw(sample(["saknar_ref_NVRID"] * 2)))

    def test_unknown_rule_fails(self):
        with self.assertRaises(ValueError):
            build(raw(sample(["ny_regel"])))

    def test_coverage_mismatch_fails(self):
        data = sample()
        data["stats"]["med_ref"] = 0
        with self.assertRaises(ValueError):
            build(raw(data))

    def test_empty_snapshot_fails(self):
        data = sample()
        data["rows"] = {}
        data["stats"]["antal"] = 0
        with self.assertRaises(ValueError):
            build(raw(data))

    def test_no_flags_is_valid_and_not_verified_resolution(self):
        data = build(raw(sample([])))
        self.assertEqual(data["findings"], [])
        self.assertIn("verified_resolution", data["not_checked"])


if __name__ == "__main__":
    unittest.main()
