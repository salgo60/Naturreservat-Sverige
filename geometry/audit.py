"""Jämför ett naturreservat med repots NV-fil. Kör från projektroten."""
import hashlib
from datetime import datetime, timezone
import json
import sys
from pathlib import Path
from urllib.parse import quote

import requests
import shapefile
from pyproj import CRS, Transformer
from shapely import normalize, transform
from shapely.geometry import LineString, Polygon, shape
from shapely.ops import polygonize_full, unary_union

BASE = Path("Notebook/nv_data/NR/NR_polygon")
PROJECT = Transformer.from_crs(4326, 3006, always_xy=True).transform


def read(url):
    response = requests.get(url, timeout=60, headers={
        "User-Agent": "NaturreservatAudit/1.0 (https://github.com/salgo60/Naturreservat-Sverige)"})
    response.raise_for_status()
    return response.json()


def check(g):
    if g.geom_type not in ("Polygon", "MultiPolygon") or not g.is_valid or g.area <= 0:
        raise ValueError("Tom eller ogiltig polygon")
    return g


def osm_property(claims):
    active = [p for p in ("P402", "P10689")
              if any(c["rank"] != "deprecated" for c in claims.get(p, []))]
    if len(active) != 1:
        raise ValueError("Ingen entydig OSM-koppling via P402 eller P10689")
    return active[0]


def osm_geometry(elements, rid, kind="relation"):
    items = {(x["type"], x["id"]): x for x in elements}
    if kind == "way":
        way = items["way", int(rid)]
        ids = way["nodes"]
        if len(ids) < 4 or ids[0] != ids[-1] or way.get("tags", {}).get("area") == "no":
            raise ValueError("P10689 måste ange en sluten OSM-yta")
        nodes = [items["node", i] for i in ids]
        ring = check(Polygon([(n["lon"], n["lat"]) for n in nodes]))
        return way, check(transform(ring, PROJECT, interleaved=False))
    rel = items["relation", int(rid)]
    lines = {"outer": [], "inner": []}
    for m in rel["members"]:
        role = m["role"]
        if m["type"] == "node" and role in ("label", "admin_centre"):
            continue
        if role not in lines or m["type"] != "way":
            raise ValueError("Okänd medlem eller roll, granska relationen manuellt")
        nodes = [items["node", i] for i in items["way", m["ref"]]["nodes"]]
        lines[role].append(LineString([(n["lon"], n["lat"]) for n in nodes]))

    def rings(parts):
        polygons, cuts, dangles, invalid = polygonize_full(parts)
        if any(not x.is_empty for x in (cuts, dangles, invalid)):
            raise ValueError("OSM har ofullständiga eller ogiltiga ringar")
        if any(p.interiors for p in polygons.geoms):
            raise ValueError("Nästlade ringar med samma roll kräver manuell kontroll")
        return unary_union(polygons.geoms)

    outer, inner = rings(lines["outer"]), rings(lines["inner"])
    if not inner.is_empty and not outer.contains(inner):
        raise ValueError("Hål utanför polygon")
    return rel, check(transform(outer.difference(inner), PROJECT, interleaved=False))


def compare(a, b):
    return dict(iou_pct=round(100*a.intersection(b).area/a.union(b).area, 4),
                only_first_m2=round(a.difference(b).area, 1),
                only_second_m2=round(b.difference(a).area, 1))


def audit(qid):
    if not (qid.startswith("Q") and qid[1:].isdigit()):
        raise ValueError("Ange Q-id")
    wd = read(f"https://www.wikidata.org/wiki/Special:EntityData/{qid}.json")["entities"][qid]

    def unique(prop):
        claims = [c for c in wd["claims"][prop] if c["rank"] != "deprecated"]
        best = [c for c in claims if c["rank"] == "preferred"] or claims
        values = [c["mainsnak"]["datavalue"]["value"] for c in best]
        if len(values) != 1:
            raise ValueError("Inte entydig: " + prop)
        return values[0]

    prop = osm_property(wd["claims"])
    kind = "way" if prop == "P10689" else "relation"
    nvr, rid, title = map(unique, ("P3613", prop, "P3896"))
    if not (nvr.isdigit() and rid.isdigit() and title.startswith("Data:") and title.endswith(".map")):
        raise ValueError("Kontrollera identifierarna")
    nv_url = "https://geodata.naturvardsverket.se/naturvardsregistret/rest/v3/omrade?id=" + nvr
    nv, = read(nv_url)
    if str(nv["id"]) != nvr or nv["beslutsstatus"] != "Gällande" or nv["skyddstyp"] != "Naturreservat":
        raise ValueError("Kontrollera NV-status")
    if CRS.from_wkt(BASE.with_suffix(".prj").read_text()).to_epsg() != 3006:
        raise ValueError("NV-filen måste vara SWEREF 99 TM")
    with shapefile.Reader(str(BASE.with_suffix(".shp"))) as db:
        records = [r for r in db.iterRecords() if str(r["NVRID"]) == nvr and r["BESLSTATUS"] == "Gällande"]
        local = check(unary_union([check(shape(db.shape(r.oid).__geo_interface__)) for r in records]))
    url = "https://commons.wikimedia.org/wiki/" + quote(title.replace(" ", "_"), safe="/:")
    data = read(url + "?action=raw")["data"]
    features = data["features"] if data["type"] == "FeatureCollection" else [data]
    commons = check(unary_union([check(transform(shape(f.get("geometry", f)), PROJECT, interleaved=False)) for f in features]))
    osm_url = f"https://api.openstreetmap.org/api/0.6/{kind}/{rid}/full.json"
    rel, osm = osm_geometry(read(osm_url)["elements"], rid, kind)
    if rel["tags"].get("wikidata", qid) != qid or rel["tags"].get("ref:NVRID", nvr) != nvr:
        raise ValueError("OSM och Wikidata har olika identifierare")
    geometries = {"nv_snapshot": local, "osm": osm, "commons": commons}
    areas = [c["mainsnak"]["datavalue"]["value"] for c in wd["claims"].get("P2046", [])
             if c["rank"] != "deprecated" and not c.get("qualifiers") and "datavalue" in c["mainsnak"]]
    return dict(observed_utc=datetime.now(timezone.utc).isoformat(), nvrid=nvr, name=nv["namn"], nv_api=nv_url, nv_area_ha=nv.get("areaHa"),
                nv_file=str(BASE.with_suffix(".shp")), wikidata=qid, revision=wd["lastrevid"],
                unqualified_P2046=areas, commons=url, osm=osm_url,
                osm_type=kind, osm_id=rid, osm_version=rel["version"], osm_property=prop,
                relation_version=rel["version"] if kind == "relation" else None,
                crs="EPSG:3006", geometry={k:dict(ha=round(g.area/10000, 5),
                sha256=hashlib.sha256(normalize(g).wkb).hexdigest()) for k,g in geometries.items()},
                nv_snapshot_vs_osm=compare(local, osm), nv_snapshot_vs_commons=compare(local, commons),
                osm_vs_commons=compare(osm, commons))


if __name__ == "__main__":
    print(json.dumps(audit(sys.argv[1]), ensure_ascii=False, indent=2))
