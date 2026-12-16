from national.check import get, NV, WD, ROOT
from io import BytesIO
from zipfile import ZipFile
from pyproj import CRS, Transformer
from shapely.geometry import shape
import shapefile, json, datetime, collections
from urllib.parse import unquote

places = {}
for kind in ['NR','NVO']:
    z=ZipFile(BytesIO(get(NV+kind+'.zip')))
    print(z.namelist())
    paths={p.lower():p for p in z.namelist()}
    base=next(p[:-4] for p in paths if p.endswith('_polygon.shp'))
    def read(ext): return z.read(paths[base+'.'+ext])
    transformer=Transformer.from_crs(CRS.from_wkt(read('prj').decode()),4326,always_xy=True)
    def open_db(enc):
        return shapefile.Reader(**{k:BytesIO(read(k)) for k in ('shp','dbf','shx')},encoding=enc)
    try:
        db=open_db('utf8')
        db.records()
    except UnicodeDecodeError:
        db=open_db('cp1252')
    print(db.record(0).as_dict())
    for item in db.iterShapeRecords():
        row=item.record.as_dict()
        if row['BESLSTATUS']!='Gällande': continue
        i=str(row['NVRID'])
        g=shape(item.shape.__geo_interface__)
        p=g.representative_point()
        lon,lat=transformer.transform(p.x,p.y)
        if not (54<lat<70 and 10<lon<25): raise ValueError(i)
        places[i]=[round(lat,5),round(lon,5),row.get('LAN') or row.get('LÄN') or '',row.get('KOMMUN') or '']
print(len(places),list(places.items())[:3])
query="""SELECT DISTINCT ?q ?article WHERE {
 ?q wdt:P3613 ?id .
 ?article schema:about ?q ; schema:isPartOf <https://sv.wikipedia.org/> .
}"""
data=json.loads(get(WD,query=query,format='json'))['results']['bindings']
wiki={r['q']['value'].split('/')[-1]:unquote(r['article']['value'].split('/wiki/')[-1]).replace('_',' ') for r in data}
print(len(wiki))
if len(places)<5500 or len(wiki)<2000: raise ValueError('Bortfall')
(ROOT/'places.json').write_text(json.dumps(dict(places=places,wiki=wiki,utc=datetime.datetime.now(datetime.timezone.utc).isoformat()),ensure_ascii=False,sort_keys=True,indent=1))
