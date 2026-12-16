"""Publicera bara en komplett pilot. Tidigare kontroller finns i Git."""
import json
import os
from pathlib import Path

result = json.loads(Path("result.json").read_text())
if (result["nvrid"], result["wikidata"]) != ("2000270", "Q30159579"):
    raise ValueError("Fel pilotobjekt")
for key in ("osm", "commons", "nv_snapshot"):
    if not result["geometry"][key]["ha"] > 0:
        raise ValueError(key)
for key in ("nv_snapshot_vs_osm", "nv_snapshot_vs_commons", "osm_vs_commons"):
    if not 0 <= result[key]["iou_pct"] <= 100:
        raise ValueError(key)
root = Path("data/geometry")
(root / "reserves").mkdir(parents=True, exist_ok=True)
status = dict(schema_version=1, scope="pilot", nvrids=["2000270"],
              last_success_utc=result["observed_utc"], nv_geometry="repository_snapshot",
              source_commit=os.environ["GITHUB_SHA"],
              run_url=f'https://github.com/{os.environ["GITHUB_REPOSITORY"]}/actions/runs/{os.environ["GITHUB_RUN_ID"]}')
for path, value in [("reserves/2000270.json", result), ("status.json", status)]:
    (root / path).write_text(json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False)+"\n")
print(status)
