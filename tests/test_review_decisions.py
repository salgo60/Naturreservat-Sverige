import json
import unittest
from national.review_decisions import export

DECISION = dict(nvrid="2013523", rule_id="flera_QID", wikidataQids=["Q124519391", "Q10679279"],
                status="accepted", resolution="KEEP_SEPARATE", githubIssue=139,
                reviewedAt="2026-12-17", source="https://sv.wikipedia.org/wiki/Diskussion:Stensj%C3%B6skogarnas_naturreservat", name="Stensjöskogarna")
ISSUE = dict(number=139, title="Stensjöskogarna", state="open", updated_at="2026-12-17T12:00:00Z",
             labels=[{"name":"accepted"}], body="<!-- review-decision:v1 -->\n```json\n"+json.dumps(DECISION)+"\n```\n<!-- /review-decision:v1 -->")
BASE = dict(repository="salgo60/Naturreservat-Sverige", cases=[], issues=[])
DATE = "2026-12-17T12:00:00Z"

class TestExport(unittest.TestCase):
    def test_exact_scope_and_preservation(self):
        data = export(BASE, [ISSUE], DATE)
        self.assertEqual(data["cases"][0]["reviewDecision"]["rule_id"], "flera_QID")
        self.assertEqual(data["cases"][0]["reviewDecision"]["wikidataQids"], ["Q10679279", "Q124519391"])
        self.assertEqual(data["cases"][0]["status"], "accepted")
        self.assertEqual(export(data, [ISSUE], DATE), data)
        self.assertEqual(BASE["cases"], [])
    def test_label_removed(self):
        data = export(BASE, [ISSUE], DATE)
        reopened = export(data, [], DATE)
        self.assertEqual(reopened["cases"][0]["status"], "review")
        self.assertEqual(reopened["cases"][0]["reviewDecision"]["githubIssue"], 139)
    def test_bad_marker_fails(self):
        with self.assertRaises(ValueError):
            export(BASE, [dict(ISSUE, body="")], DATE)

if __name__ == "__main__":
    unittest.main()
