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

from zoneinfo import ZoneInfo
def day(ms):
    if ms is not None:
        return datetime.datetime.fromtimestamp(ms/1000,ZoneInfo('Europe/Stockholm')).date().isoformat()
def run(*cmd):
    return subprocess.check_output(cmd,timeout=80,stderr=subprocess.DEVNULL).decode('utf8','replace')
tokens={
    'dnr':r'231\s*[-–]\s*11949\s*[-–]\s*94',
    'datum':r'1996\s*[-–.]\s*0?2\s*[-–.]\s*(?:16|06)|(?:16|6)\s+februari\s+1996',
    '1969':r'24\s+april\s+1969','1972':r'18\s+december\s+1972',
    '1992':r'31\s+mars\s+1992','villkor':r'laga\s+kraft','upphävande':r'upph[äa]v',
    'areal':r'\b\d{1,5}(?:[ .]\d{3})?(?:,\d+)?\s*(?:hektar|ha)\b',
    'bilaga':r'bilaga\s*(?:nr\.?\s*)?[1-5]\b',
    'Habo':r'\bHabo\b','Tidaholm':r'\bTidaholm\b','beslutsfattare':r'B[äa]ckstr[öo]m',
    'föredragande':r'Rydg[åa]rd','förordnande':r'11\.121-2569-72|III\s*R\s*16\s*62'
}
def inspect(url):
    raw=get(url)
    if b'%PDF-' not in raw[:1024]: raise ValueError(url)
    digest=hashlib.sha256(raw).hexdigest()
    with tempfile.TemporaryDirectory() as tmp:
        f=Path(tmp)/'source.pdf'
        f.write_bytes(raw)
        count=int(re.search(r'Pages:\s*(\d+)',run('pdfinfo',str(f)))[1])
        pages=[]
        for n in range(1,count+1):
            txt=run('pdftotext','-f',str(n),'-l',str(n),str(f),'-')
            method='text'
            if len(txt.strip())<120:
                method='ocr-swe'
                prefix=tmp+'/page'
                run('pdftoppm','-scale-to','2350','-gray','-singlefile','-f',str(n),'-l',str(n),str(f),prefix)
                txt=run('tesseract',prefix+'.pgm','stdout','-l','swe')
            text=' '.join(txt.split())
            hits={k:sorted(set(re.findall(v,text,re.I))) for k,v in tokens.items() if re.search(v,text,re.I)}
            pages.append(dict(page=n,method=method,chars=len(text),hits=hits))
            if hits and (n<3 or '1969' in hits or 'upphävande' in hits or '1992' in hits or 'datum' in hits):
                print(n,method,str(hits)[:420])
        return dict(url=url,sha256=digest,pages=pages)
now=datetime.datetime.now(datetime.timezone.utc).isoformat()
snapshot=json.loads(Path('data/naturdata/latest.json').read_text())
out=dict(utc=now,polygon_source=snapshot['meta'],records={},documents={})
for i in ['2002586','2001952']:
    n,l,d=api(i)
    rec=dict(api=ROOT+'?id='+i,attachments=l,areaHa=n.get('areaHa'),polygonHa=snapshot['rows'][i]['nv'][2],
             kommun=n.get('kommunerAsText'),docs=[])
    out['records'][i]=rec
    for doc in d:
        assert str(doc['nvrId'])==i
        url=doc['fileUrl']
        if not re.fullmatch(r'https://geodata\.naturvardsverket\.se/handlingar/rest/dokument/\d+',url): raise ValueError(url)
        key=str(doc['id'])
        rec['docs'].append(key)
        print('PDF',i,key,doc['namn'],day(doc['beslutsdatum']))
        item=inspect(url)
        item.update(name=doc['namn'],dnr=doc['diarienummer'],decision=doc['beslutsId'],date=day(doc['beslutsdatum']),effective=day(doc['gallandedatum']))
        out['documents'][key]=item
        print('SHA',key,item['sha256'],len(item['pages']))
url='https://ext-dokument.lansstyrelsen.se/VastraGotaland/Naturvard/Skyddade_omr/regdos2001952.pdf'
print('PDF länsstyrelsen')
item=inspect(url)
print('SHA LST',item['sha256'],len(item['pages']))
out['documents']['LST']=item
Path('evidence.json').write_text(json.dumps(out,ensure_ascii=False,indent=2))
