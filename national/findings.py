"""Produce a deterministic, read-only national findings snapshot."""
from argparse import ArgumentParser
from collections import Counter
from datetime import datetime
import hashlib
import json
from pathlib import Path
import re
import tempfile

SCHEMA_VERSION = "1.0"
REPO = "https://github.com/salgo60/Naturreservat-Sverige"
NV = "https://skyddadnatur.naturvardsverket.se/sknat/?nvrid="
RULES = {
    "saknar_P3613": ("identity", "Ingen P3613-träff i Wikidata"),
    "flera_QID": ("identity", "Flera Wikidataobjekt matchar samma NVRID"),
    "saknar_ref_NVRID": ("identity", "Ingen exakt ref:NVRID-träff i OSM"),
    "flera_OSM": ("identity", "Flera OSM-kandidater i urvalet"),
    "flera_NVRID": ("identity", "Wikidataobjekt har flera NVRID"),
    "saknar_P402_P10689": ("links", "Wikidata saknar OSM-bakåtlänk"),
    "bakåtlänk_utanför_urval": ("links", "Wikidata-bakåtlänk utanför OSM-kandidaturvalet"),
    "saknar_OSM_wikidata": ("links", "OSM-kandidat saknar Wikidata-tagg"),
    "granska_QID": ("identity", "OSM-kandidatens QID behöver granskas"),
    "granska_bakåtlänk": ("links", "Wikidata-bakåtlänk behöver granskas"),
    "granska_NVRID": ("identity", "OSM-kandidatens NVRID behöver granskas"),
    "granska_skyddstyp": ("classification", "OSM-skyddstyp behöver granskas"),
    "äldre_lst_revision": ("freshness", "Äldre länsstyrelserevision i OSM"),
}


def build(raw: bytes) -> dict:
    snapshot = json.loads(raw)
    meta, rows, stats = (snapshot[key] for key in ("meta", "rows", "stats"))
    utc = meta["utc"]
    if datetime.fromisoformat(utc.replace("Z", "+00:00")).tzinfo is None:
        raise ValueError("Snapshot requires timezone-aware meta.utc")
    if not isinstance(meta.get("run"), str) or not meta["run"].isdigit():
        raise ValueError("Snapshot requires a GitHub Actions run ID")
    if not isinstance(rows, dict) or not rows or stats["antal"] != len(rows):
        raise ValueError("Missing or inconsistent national coverage")
    result = []
    counts = Counter()
    for nvrid, row in sorted(rows.items()):
        if not re.fullmatch(r"[0-9]{7}", nvrid):
            raise ValueError(f"Invalid NVRID: {nvrid}")
        flags = row["flags"]
        if not isinstance(flags, list) or len(flags) != len(set(flags)):
            raise ValueError(f"Duplicate or invalid flags for {nvrid}")
        nv, wd, osm = row["nv"], row["wd"], row["osm"]
        if nv[0] not in ("NR", "NVO"):
            raise ValueError(f"Unexpected protection type: {nv[0]}")
        qids = sorted(wd)
        paths = sorted(osm)
        if any(not re.fullmatch(r"Q[1-9][0-9]*", q) for q in qids):
            raise ValueError(f"Invalid QID for {nvrid}")
        if any(not re.fullmatch(r"(node|way|relation)/[0-9]+", p) for p in paths):
            raise ValueError(f"Invalid OSM object path for {nvrid}")
        for rule in sorted(flags):
            if rule not in RULES:
                raise ValueError(f"Unknown rule {rule!r}; update the rule catalogue")
            category, description = RULES[rule]
            if rule == "flera_QID" and row.get("wikidata_part_whole"):
                description = ("Flera Wikidataobjekt matchar samma NVRID; en uttrycklig "
                               "helhet–del-relation finns. Granska identifieraren, "
                               "föreslå inte sammanslagning av helheten och delen.")
            counts[rule] += 1
            result.append({
                "id": f"NVRID:{nvrid}:{rule}",
                "nvrid": nvrid,
                "name": nv[1],
                "protection_type": nv[0],
                "rule_id": rule,
                "category": category,
                "description_sv": description,
                "status": "observed",
                "observed_utc": utc,
                "evidence_pointer": f"/rows/{nvrid}",
                "source_links": {
                    "naturvardsverket": NV + nvrid,
                    "wikidata": [f"https://www.wikidata.org/wiki/{q}" for q in qids],
                    "osm": [f"https://www.openstreetmap.org/{p}" for p in paths],
                },
            })
    expected = {
        "med_P3613": len(rows) - counts["saknar_P3613"],
        "med_ref": len(rows) - counts["saknar_ref_NVRID"],
    }
    if any(stats[key] != value for key, value in expected.items()):
        raise ValueError("Coverage statistics do not agree with national flags")
    return {
        "schema_version": SCHEMA_VERSION,
        "scope": "national_NR_NVO_gallande_polygon",
        "source_snapshot": {
            "path": "data/naturdata/latest.json",
            "sha256": hashlib.sha256(raw).hexdigest(),
            "observed_utc": utc,
            "run_url": f"{REPO}/actions/runs/{meta['run']}",
            "source_meta": meta,
        },
        "coverage": {
            "nvrid": len(rows),
            "nvrid_with_findings": len({f["nvrid"] for f in result}),
            "findings": len(result),
            "by_rule": dict(sorted(counts.items())),
        },
        "not_checked": ["geometry_overlap", "wikipedia_content", "regulations",
                        "commons_geometry", "verified_resolution"],
        "findings": result,
        "attribution": "© OpenStreetMap contributors (ODbL); Naturvårdsverket; Wikidata",
    }


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, default=Path("data/naturdata/latest.json"))
    parser.add_argument("--output", type=Path, default=Path("data/naturdata/findings.json"))
    args = parser.parse_args()
    if args.input.resolve() == args.output.resolve():
        parser.error("Output must not overwrite the source snapshot")
    result = build(args.input.read_bytes())
    args.output.parent.mkdir(parents=True, exist_ok=True)
    # Validate/serialize before replacing an existing successful snapshot.
    serialized = json.dumps(result, ensure_ascii=False, sort_keys=True, indent=1) + "\n"
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=args.output.parent,
                                     delete=False) as handle:
        temporary = Path(handle.name)
        handle.write(serialized)
    temporary.replace(args.output)
    print(json.dumps(result["coverage"], ensure_ascii=False, sort_keys=True))


if __name__ == "__main__":
    main()
