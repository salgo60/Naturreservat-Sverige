"""Export rule-scoped review decisions from GitHub issues into known-issues.json."""
import argparse
import copy
from datetime import datetime, timezone
import json
from pathlib import Path
import re
import tempfile

MARKER = re.compile(r"<!-- review-decision:v1 -->\s*```json\s*(.*?)\s*```\s*<!-- /review-decision:v1 -->", re.S)
RULE = "flera_QID"


def read_decision(issue):
    if "accepted" not in {label["name"] for label in issue.get("labels", [])}:
        return None
    match = MARKER.search(issue.get("body") or "")
    if not match:
        raise ValueError(f"Issue #{issue.get('number', issue.get('issue_number'))}: missing review decision")
    d = json.loads(match.group(1))
    number = issue.get("number", issue.get("issue_number"))
    qids = d.get("wikidataQids")
    if (d.get("githubIssue") != number or d.get("status") != "accepted"
            or d.get("rule_id") != RULE or d.get("resolution") != "KEEP_SEPARATE"
            or not re.fullmatch(r"[0-9]{7}", d.get("nvrid", ""))
            or not isinstance(qids, list) or len(set(qids)) < 2
            or not all(isinstance(q, str) and re.fullmatch(r"Q[1-9][0-9]*", q) for q in qids)
            or not d.get("name") or not d.get("source")):
        raise ValueError(f"Issue #{number}: invalid or unsupported review decision")
    datetime.fromisoformat(d["reviewedAt"])
    return {**d, "wikidataQids": sorted(set(qids))}


def export(existing, issues, exported_at):
    result = copy.deepcopy(existing)
    cases = {c["id"]: c for c in result["cases"]}
    inventory = {i["number"]: i for i in result["issues"]}
    # A removed label revokes the active exception but preserves the case and prior decision.
    for c in cases.values():
        if c.get("reviewDecision") and c["status"] == "accepted":
            c["status"] = "review"
    seen = set()
    for issue in issues:
        if issue.get("pull_request"):
            continue
        d = read_decision(issue)
        if not d:
            continue
        number = d["githubIssue"]
        key = (d["nvrid"], d["rule_id"])
        if key in seen:
            raise ValueError(f"Conflicting accepted decisions for {key}")
        seen.add(key)
        cid = "gh-" + str(number)
        old = cases.get(cid)
        if old and not old.get("reviewDecision"):
            raise ValueError(f"Refusing to overwrite an unrelated case {cid}")
        n = d["nvrid"]
        # This baseline is the decision's scope, not an OSM observation.
        cases[cid] = {
            "id": cid, "name": d["name"], "category": "Wikidata", "status": "accepted",
            "nvrid": [n], "githubIssues": [number], "osmNotes": [],
            "versionSection": "", "review": "Granskad dubblettkandidat: behåll separata Wikidataobjekt. Ny granskning vid ändrad Q-ID-uppsättning.",
            "decision": d["source"], "wikidata": d["wikidataQids"],
            "baseline": {n: [d["name"], d["wikidataQids"], []]},
            "reviewDecision": d,
        }
        inventory[number] = {"number": number, "title": issue["title"],
                             "state": issue["state"], "updated": issue.get("updated_at", "")}
    result["cases"] = list(cases.values())
    result["issues"] = sorted(inventory.values(), key=lambda i: i["number"])
    result["reviewExport"] = {"schemaVersion": 1, "exportedAt": exported_at,
                              "source": "https://github.com/" + result["repository"] + "/issues?q=label%3Aaccepted"}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--known", type=Path, default=Path("data/known-issues.json"))
    parser.add_argument("--issues", type=Path, required=True, help="Complete GitHub issues response, possibly page arrays")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--exported-at", default=datetime.now(timezone.utc).isoformat())
    args = parser.parse_args()
    issues = json.loads(args.issues.read_text())
    if not isinstance(issues, list):
        raise ValueError("Expected complete issue list")
    if issues and isinstance(issues[0], list):
        issues = [i for page in issues for i in page]
    result = export(json.loads(args.known.read_text()), issues, args.exported_at)
    output = args.output or args.known
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=output.parent, delete=False) as handle:
        json.dump(result, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
        temporary = Path(handle.name)
    temporary.replace(output)


if __name__ == "__main__":
    main()
