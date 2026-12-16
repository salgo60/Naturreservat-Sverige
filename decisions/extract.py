import json, urllib.request, urllib.parse, hashlib, datetime, re, subprocess, tempfile
from pathlib import Path
from urllib.parse import urlparse
ROOT='https://geodata.naturvardsverket.se/naturvardsregistret/rest/v3/omrade'
def get(url):
    req=urllib.request.Request(url,headers={'User-Agent':'NaturreservatAudit/1.0 (https://github.com/salgo60/Naturreservat-Sverige)'})
    with urllib.request.urlopen(req,timeout=40) as r:
        return r.read()
def api(i):
    url=ROOT+'?id='+i
    nv,=json.loads(get(url))
    assert str(nv['id'])==i
    link=next(a['href'] for a in nv['atom.link'] if a['rel']=='beslutsdokument')
    assert link.startswith(ROOT+'/')
    data=json.loads(get(link))
    return nv,link,data
for i in ['2002586','2001952']:
    n,l,d=api(i)
    print(i,l,n['areaHa'],str(d)[:1800])
    print(json.loads(Path('data/naturdata/latest.json').read_text())['rows'][i]['nv'])
