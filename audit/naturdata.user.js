// ==UserScript==
// @name         Granska skyddad natur i OSM
// @namespace    https://github.com/salgo60/Naturreservat-Sverige
// @version      1.0.0
// @match        https://www.openstreetmap.org/*
// @grant        GM_xmlhttpRequest
// @connect      api.openstreetmap.org
// @connect      www.wikidata.org
// @connect      geodata.naturvardsverket.se
// ==/UserScript==
(() => {
'use strict';
const date = ms => new Date(ms).toLocaleDateString('sv-SE',{timeZone:'Europe/Stockholm'});
async function audit(path, get) {
  const [,kind,id] = path.match(/^(relation|way)\/(\d+)$/) || [];
  if (!id) throw Error('Öppna en relation eller way i OSM.');
  const sources = {}, warnings = [], rows = [];
  const read = (key,url) => { sources[key]=url; return get(url); };
  const osm = 'https://api.openstreetmap.org/api/0.6/'+path;
  const obj = (await read('OSM',osm+'.json')).elements.find(x=>x.type===kind && String(x.id)===id);
  if (!obj) throw Error('Fel OSM-objekt');
  const t=obj.tags||{}, q=t.wikidata, ref=t['ref:NVRID'];
  const report={path,checked:new Date().toISOString(),version:obj.version,warnings,rows,sources};
  rows.push(['OSM',t.name,q,ref,'v'+obj.version,obj.timestamp]);
  if (!ref) warnings.push('OSM saknar ref:NVRID');
  const attempt=async (key,url)=>{
    try {return await read(key,url);}
    catch(e){warnings.push(key+' kunde inte läsas • '+e.message); report.incomplete=true;}
  };
  const history=await attempt('Historik',osm+'/history.json');
  const versions=(history?.elements||[]).filter(v=>v.type===kind && String(v.id)===id).sort((a,b)=>a.version-b.version);
  const complete=versions.length===obj.version && versions.every((v,i)=>v.version===i+1);
  if(!complete) warnings.push('Ofullständig OSM-historik');
  for(const key of Object.keys(t).filter(k=>/^lst[:_]|^(name|wikidata|ref:NVRID|leisure|boundary|protect_class|protection_title|operator|area_ha|start_date)$/.test(k))){
    let i=versions.length-1;
    while(i>0 && versions[i-1].tags?.[key]===t[key]) i--;
    const since=complete?versions[i].timestamp?.slice(0,10):null;
    rows.push([key,t[key],since?'i OSM sedan '+since:'okänd historik']);
    if(since && since<date(Date.now()).replace(/^\d{4}/,y=>String(+y-10))) warnings.push(key+' oförändrad i över tio år');
  }
  if(/^\d{8}$/.test(t['lst:reviderad']) && +t['lst:reviderad'].slice(0,4)<=new Date().getFullYear()-10)
    warnings.push('Äldre källrevision • '+t['lst:reviderad']);
  let wd;
  if(/^Q[1-9]\d*$/.test(q)){
    wd=(await attempt('Wikidata','https://www.wikidata.org/wiki/Special:EntityData/'+q+'.json'))?.entities?.[q];
    if(!wd?.claims){warnings.push('Wikidataobjekt saknas eller omdirigerat');report.incomplete=true;}
  } else warnings.push('OSM saknar entydigt Wikidata-ID');
  function claims(p){
    const all=(wd?.claims?.[p]||[]).filter(c=>c.rank!=='deprecated' && !c.qualifiers?.P582 && c.mainsnak.datavalue);
    const best=all.filter(c=>c.rank==='preferred');
    return best.length?best:all;
  }
  const values=p=>claims(p).map(c=>c.mainsnak.datavalue.value);
  const back=kind==='way'?'P10689':'P402', refs=values('P3613'), classes=values('P31').map(v=>v.id);
  if(wd){
    rows.push([q,wd.labels?.sv?.value,'rev '+wd.lastrevid,wd.modified]);
    for(const p of [back,'P3613','P31','P571','P2046','P137','P3896']){
      for(const c of claims(p)){
        const v=c.mainsnak.datavalue.value;
        rows.push([p,v.id||v.time?.slice(1,11)||(v.amount?v.amount+' '+v.unit.split('/').pop():v),
          c.qualifiers?.P518?'delområde':'', (c.references?.length||0)+' referenser']);
      }
    }
    if(!values(back).includes(id)) warnings.push('Wikidata '+back+' saknar '+id);
    if(refs.length!==1) warnings.push('Wikidata saknar entydigt P3613');
    if(!classes.length) warnings.push('Wikidata saknar P31');
  }
  if(ref && refs.length && !refs.includes(ref)) warnings.push('Konflikt mellan ref:NVRID och P3613');
  const ids=[...new Set([ref,...refs].filter(Boolean))];
  if(ids.length!==1 || !/^\d{7}$/.test(ids[0])){
    warnings.push('Ingen entydig registerpost. Jämförelse avbruten.');
    return report;
  }
  const data=await attempt('NV','https://geodata.naturvardsverket.se/naturvardsregistret/rest/v3/omrade?id='+ids[0]);
  const hits=Array.isArray(data)?data.filter(v=>String(v.id)===ids[0]):[];
  if(hits.length!==1){warnings.push('Ingen entydig träff i NVR');report.incomplete=true;return report;}
  const n=hits[0], ms=n.ursprBeslutsdatum??n.beslutsdatum, d=ms==null?null:date(ms);
  rows.push(['NV',n.id,n.namn,n.kommunerAsText,n.skyddstyp,n.beslutsstatus,n.forvaltare],
    ['NV beslut',d,'gällande från',n.gallandedatum==null?null:date(n.gallandedatum)]);
  if(n.beslutsstatus!=='Gällande') warnings.push('Kontrollera beslutsstatus');
  if(t.protection_title && t.protection_title!==n.skyddstyp) warnings.push('OSM protection_title avviker från NV');
  if(wd && (n.skyddstyp==='Naturvårdsområde')!==classes.includes('Q10595016')) warnings.push('Granska P31 mot skyddstypen naturvårdsområde');
  for(const [key,value] of [['OSM',t.name],['WD',wd?.labels?.sv?.value]])
    if(value && value!==n.namn) warnings.push(key+' har annan namnform än NV');
  for(const [key,value] of [['lst:tillkomst',t['lst:tillkomst']],['start_date',t.start_date],...values('P571').filter(v=>v.precision===11).map(v=>['P571',v.time.slice(1,11)])])
    if(d && value && value.replaceAll('-','')!==d.replaceAll('-','')) warnings.push(key+' '+value+' skiljer sig från beslut '+d);
  if(!(n.areaHa>0)) warnings.push('NV areaHa '+(n.areaHa??'saknas')+' • utesluten ur jämförelsen');
  const areas=[['NV',n.areaHa],['lst:area_ha',t['lst:area_ha']],['area_ha',t.area_ha]];
  for(const c of claims('P2046').filter(c=>!c.qualifiers?.P518)){
    const v=c.mainsnak.datavalue.value, factor={Q35852:1,Q712226:100,Q25343:0.0001}[v.unit?.split('/').pop()];
    if(factor) areas.push(['WD',+v.amount*factor]);
    else warnings.push('Okänd arealenhet för P2046');
  }
  for(const [i,[key,a]] of areas.entries()){
    if(a!=null) rows.push([key,a+' ha']);
    for(const [other,b] of areas.slice(0,i))
      if(a>0 && b>0 && Math.abs(a-b)>0.01) warnings.push(key+' och '+other+' skiljer '+Math.abs(a-b).toFixed(3)+' ha');
  }
  return report;
}
if(typeof document==='undefined'){module.exports=audit;return;}
const get=url=>new Promise((resolve,reject)=>GM_xmlhttpRequest({
  method:'GET',url,anonymous:true,timeout:30000,
  ontimeout:()=>reject(Error('Timeout')),onerror:()=>reject(Error('Nätverksfel')),
  onload:r=>{try{if(r.status!==200) throw Error('HTTP '+r.status);resolve(JSON.parse(r.responseText));}catch(e){reject(e);}}
}));
const box=document.createElement('section'), btn=document.createElement('button'), body=document.createElement('div');
box.style.cssText='position:fixed;bottom:40px;right:60px;z-index:99999;background:white;color:#163b34;max-width:min(550px,80vw);max-height:70vh;overflow:auto;box-shadow:0 3px 20px #0003;border-radius:10px;font:14px/1.5 system-ui';
btn.style.cssText='background:#104b40;color:white;padding:10px 16px;border:none;cursor:pointer';
body.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;padding:12px';
box.append(btn,body);document.body.append(box);
let current;
function sync(){
  const path=location.pathname.slice(1).replace(/\/$/,'');
  if(current===path)return;
  current=path;box.hidden=!/^(relation|way)\/\d+$/.test(path);
  body.hidden=true;btn.textContent='Granska naturdata';
}
sync();setInterval(sync,600);
btn.onclick=async()=>{
  sync();
  if(!body.hidden){body.hidden=true;btn.textContent='Granska naturdata';return;}
  const path=current;body.hidden=false;btn.textContent='Stäng';body.textContent='Hämtar '+path+' …';
  try{
    const r=await audit(path,get);
    if(path!==current)return;
    body.textContent=[path,...r.warnings.map(x=>'⚠ '+x),'',...r.rows.map(row=>row.filter(x=>x!=null && x!=='').join(' · ')),''].join('\n');
    for(const [key,url] of Object.entries(r.sources)){
      const a=document.createElement('a');a.textContent=key+' ↗  ';a.href=url;a.target='_blank';a.rel='noopener';body.append(a);
    }
  }catch(e){body.textContent='Kontrollen avbröts • '+e.message;}
};
})();
