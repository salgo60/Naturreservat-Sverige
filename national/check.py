"""Nationell kontroll av gällande NR och NVO. Kör från repots rot."""
from collections import defaultdict, Counter
from pathlib import Path
from datetime import datetime, timezone
from hashlib import sha256
from io import BytesIO
from zipfile import ZipFile
import os, json, re, time

ROOT = Path("data/naturdata")
NV = "https://geodata.naturvardsverket.se/nedladdning/naturvardsregistret/"
WD = "https://query.wikidata.org/sparql"
OSM = "https://overpass-api.de/api/interpreter"
QUERY = """SELECT DISTINCT ?id ?q ?r ?w ?map WHERE {
 ?q wdt:P3613 ?id .
 OPTIONAL {?q wdt:P402 ?r}
 OPTIONAL {?q wdt:P10689 ?w}
 OPTIONAL {?q wdt:P3896 ?map}
}"""
OVER = """[out:json][timeout:180];
area["ISO3166-1"="SE"][admin_level=2]->.se;
(nwr["ref:NVRID"](area.se);nwr["leisure"="nature_reserve"](area.se);
 nwr["boundary"="protected_area"](area.se);nwr["lst:ref"](area.se););
out tags;"""

def get(url, **params):
    import requests
    for attempt in range(3):
        try:
            r = requests.get(url, params=params, timeout=220, headers={
                "User-Agent":"NaturreservatAudit/2.0 (https://github.com/salgo60/Naturreservat-Sverige)"})
            r.raise_for_status()
            return r.content
        except requests.RequestException:
            if attempt==2: raise
            time.sleep(20*(attempt+1))

def registry(kind, meta):
    import shapefile
    url = NV+kind+".zip"
    raw = get(url)
    meta[kind] = [url,sha256(raw).hexdigest()]
    with ZipFile(BytesIO(raw)) as z:
        files=[f for f in z.namelist() if f.lower().endswith('_polygon.dbf')]
        if len(files)!=1: raise ValueError(z.namelist())
        raw=z.read(files[0])
    try:
        db=shapefile.Reader(dbf=BytesIO(raw),encoding='utf-8')
        records=db.records()
    except UnicodeDecodeError:
        records=shapefile.Reader(dbf=BytesIO(raw),encoding='cp1252').records()
    result={}
    for record in records:
        x=record.as_dict()
        if x['BESLSTATUS']!='Gällande': continue
        key=str(x['NVRID'])
        if not re.fullmatch('[0-9]{7}',key): raise ValueError(key)
        result[key]=[kind,x.get('NAMN'),x.get('AREA_HA'),str(x.get('BESL_DAT') or '')]
    return result

def part_whole_query(reg, wd):
    """Query only explicit relationships between QIDs sharing an in-scope NVRID."""
    groups = defaultdict(set)
    for row in wd:
        nvrid = row["id"]["value"]
        qid = row["q"]["value"].rsplit("/", 1)[-1]
        if nvrid in reg and re.fullmatch(r"Q[1-9][0-9]*", qid):
            groups[nvrid].add(qid)
    pairs = sorted({(whole, part) for qids in groups.values()
                    for whole in qids for part in qids if whole != part})
    if not pairs:
        return None
    values = " ".join(f"(wd:{whole} wd:{part})" for whole, part in pairs)
    return (
        "SELECT DISTINCT ?whole ?part ?property WHERE {\n"
        f" VALUES (?whole ?part) {{ {values} }}\n"
        ' { ?whole wdt:P527 ?part . BIND("P527" AS ?property) }\n'
        ' UNION { ?part wdt:P361 ?whole . BIND("P361" AS ?property) }\n'
        "} "
    )


def match(reg, wd, elements, part_whole=()):
    by_id, by_q, tagged, linked, back, maps = [defaultdict(set) for _ in range(6)]
    for row in wd:
        v={k:x['value'].split('/')[-1] for k,x in row.items()}
        i,q=v['id'],v['q']
        by_id[i].add(q)
        by_q[q].add(i)
        for k,typ in [('w','way'),('r','relation')]:
            if k in v: back[q].add(typ+'/'+v[k])
        if 'map' in row: maps[q].add(row['map']['value'])
    relationships = defaultdict(set)
    for row in part_whole:
        whole = row["whole"]["value"].rsplit("/", 1)[-1]
        part = row["part"]["value"].rsplit("/", 1)[-1]
        prop = row["property"]["value"]
        if whole != part and prop in {"P527", "P361"}:
            for nvrid in by_q[whole] & by_q[part]:
                relationships[nvrid].add((whole, part, prop))
    tags={}
    for e in elements:
        path=e['type']+'/'+str(e['id'])
        t=e.get('tags',{})
        tags[path]={k:v for k,v in t.items() if k in ('wikidata','name','ref:NVRID','protection_title','leisure','area_ha','lst:area_ha','lst:reviderad','lst:tillkomst','lst:ref','operator')}
        for i in t.get('ref:NVRID','').split(';'): tagged[i.strip()].add(path)
        for q in t.get('wikidata','').split(';'): linked[q.strip()].add(path)
    out={}
    for i,info in reg.items():
        qs=by_id[i]
        candidates=tagged[i].union(*(linked[q] for q in qs))
        issues=set()
        if not qs: issues.add('saknar_P3613')
        if len(qs)>1: issues.add('flera_QID')
        if not tagged[i]: issues.add('saknar_ref_NVRID')
        if len(candidates)>1: issues.add('flera_OSM')
        for q in qs:
            if len(by_q[q])>1: issues.add('flera_NVRID')
            if not back[q]: issues.add('saknar_P402_P10689')
            if back[q]-candidates: issues.add('bakåtlänk_utanför_urval')
        for p in candidates:
            t=tags[p]
            q=t.get('wikidata')
            if not q: issues.add('saknar_OSM_wikidata')
            elif q not in qs: issues.add('granska_QID')
            elif p not in back[q]: issues.add('granska_bakåtlänk')
            if t.get('ref:NVRID') and t['ref:NVRID']!=i: issues.add('granska_NVRID')
            if t.get('protection_title') and t['protection_title']!={'NR':'Naturreservat','NVO':'Naturvårdsområde'}[info[0]]: issues.add('granska_skyddstyp')
            rev=t.get('lst:reviderad','')
            if re.fullmatch(r'\d{8}',rev) and rev<=str(int(datetime.now(timezone.utc).strftime('%Y%m%d'))-100000):
                issues.add('äldre_lst_revision')
        out[i]=dict(nv=info,wd={q:[sorted(back[q]),sorted(maps[q])] for q in sorted(qs)},
                    osm={p:tags[p] for p in sorted(candidates)},flags=sorted(issues))
        if relationships[i]:
            out[i]["wikidata_part_whole"] = [
                {"whole": whole, "part": part, "property": prop}
                for whole, part, prop in sorted(relationships[i])
            ]
    return out

def changes(old,new):
    result={}
    for k in sorted(old.keys()|new.keys()):
        if k not in old: result[k]='tillkommit'
        elif k not in new: result[k]='utgått ur urval'
        elif old[k]!=new[k]:
            result[k]={f:[old[k].get(f),new[k].get(f)] for f in sorted(old[k].keys()|new[k].keys()) if old[k].get(f)!=new[k].get(f)}
    return result

def main():
    meta=dict(utc=datetime.now(timezone.utc).isoformat(),run=os.environ['GITHUB_RUN_ID'],wd=WD,osm=OSM)
    reg=registry('NR',meta)
    nvo=registry('NVO',meta)
    if len(reg)<5000 or not nvo or reg.keys()&nvo.keys(): raise ValueError('Kontrollera NV-urval')
    reg.update(nvo)
    wd=json.loads(get(WD,query=QUERY,format='json'))['results']['bindings']
    relation_query = part_whole_query(reg, wd)
    part_whole = []
    if relation_query is not None:
        raw = get(WD, query=relation_query, format="json")
        part_whole = json.loads(raw)["results"]["bindings"]
        meta["wikidata_part_whole_sha256"] = sha256(raw).hexdigest()
    osm=json.loads(get(OSM,data=OVER))
    if osm.get('remark'): raise ValueError(osm['remark'])
    meta['osm_time']=osm['osm3s']['timestamp_osm_base']
    rows=match(reg,wd,osm['elements'],part_whole)
    counts=Counter(f for row in rows.values() for f in row['flags'])
    stats={'antal':len(rows),'med_P3613':len(rows)-counts['saknar_P3613'],'med_ref':len(rows)-counts['saknar_ref_NVRID']}
    if stats['med_P3613']<4500 or stats['med_ref']<2000: raise ValueError(stats)
    ROOT.mkdir(exist_ok=True,parents=True)
    file=ROOT/'latest.json'
    old=json.loads(file.read_text()) if file.exists() else None
    if old and any(stats[k]<v*.9 for k,v in old['stats'].items()): raise ValueError('Kraftigt bortfall')
    delta=changes(old['rows'],rows) if old else {}
    summary=['# Nationell kontroll av NR och NVO','',meta['utc'],'',
             f"Av {len(rows)} NVRID har {stats['med_P3613']} P3613 och {stats['med_ref']} en ref:NVRID-träff i OSM.",
             '',f'{len(delta)} ändrade poster sedan förra lyckade körningen.' if old else 'Första jämförelseunderlaget.','',
             '| Granskningspunkt | Antal NVRID |','|---|---:|']+[f'| {k} | {v} |' for k,v in counts.most_common()]
    summary+=['','[Alla poster](latest.json) · [Förändringar](changes.json) · [Metod](../../NATIONELL.md)','',
              'Källor: Naturvårdsverket, Wikidata, [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright).']
    for path,obj in [(file,dict(meta=meta,stats=stats,rows=rows)),(ROOT/'changes.json',dict(previous=old and old['meta'],current=meta,changes=delta))]:
        path.write_text(json.dumps(obj,ensure_ascii=False,sort_keys=True,indent=1,default=str)+'\n')
    (ROOT/'README.md').write_text('\n'.join(summary)+'\n')
    print(stats,counts)
if __name__=='__main__': main()
