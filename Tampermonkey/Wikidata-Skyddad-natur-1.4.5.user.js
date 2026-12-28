// ==UserScript==
// @name         Wikidata · Skyddad natur – värden och källor
// @namespace    https://github.com/salgo60/Naturreservat-Sverige
// @version      1.4.5
// @description  Jämför Wikidata, föreslå källor och granska byte av gamla Metria-URL:er till P3613. Ändringar sker bara vid uttryckligt användargodkännande.
// @match        https://www.wikidata.org/wiki/Q*
// @match        https://www.wikidata.org/w/index.php*
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @grant        GM_getValue
// @grant        GM_setValue
// @connect      geodata.naturvardsverket.se
// @connect      www.wikidata.org
// @connect      dns.google
// @connect      cloudflare-dns.com
// @homepageURL  https://github.com/salgo60/Naturreservat-Sverige/issues/205
// @supportURL   https://github.com/salgo60/Naturreservat-Sverige/issues/205
// @downloadURL  https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/Tampermonkey/Wikidata-Skyddad-natur-1.4.5.user.js
// @run-at       document-idle
// ==/UserScript==
(() => {
  'use strict';
  const VERSION = '1.4.5', ISSUE = 'https://github.com/salgo60/Naturreservat-Sverige/issues/205';
  const BASE = 'https://geodata.naturvardsverket.se/naturvardsregistret';
  const WD = 'https://www.wikidata.org';
  const IUCN = {Ia:'Q14545608', Ib:'Q14545620', II:'Q14545628', III:'Q14545633', IV:'Q14545639', V:'Q14545646', VI:'Q14545652'};
  const names = {P31:'Typ',P17:'Land',P571:'Ursprungligt bildandebeslut',P814:'IUCN-kategori',P131:'Kommun',P137:'Förvaltare',P2046:'Areal',P625:'Koordinat',P3896:'Geografisk form',P809:'WDPA-ID',P856:'Officiell webbplats',P3613:'NVR-ID'};
  const active = (entity,p) => (entity.claims?.[p] || []).filter(s=>s.rank!=='deprecated');
  const value = s => s?.datavalue?.value;
  const item = s => value(s)?.id;
  const qids = (e,p) => active(e,p).filter(s=>s.mainsnak.snaktype==='value').map(s=>item(s.mainsnak)).filter(Boolean);
  const norm = s => String(s??'').normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('sv-SE');
  const day = (date = new Date()) => new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Stockholm',year:'numeric',month:'2-digit',day:'2-digit'}).format(date);
  const label = (e,p='sv') => e?.labels?.[p]?.value || '';
  const split = s => String(s||'').split(/[,;]+/).map(x=>x.trim()).filter(Boolean);
  const qsQuote = s => '"' + String(s).replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/[\r\n\t]/g,' ') + '"';
  const sourceTitle = (nv,id) => {
    const n=String(nv.namn||'').trim();
    if (!n) throw new Error('Registerposten saknar namn.');
    return 'Skyddad natur: '+ (nv.skyddstyp==='Naturreservat' && !/naturreservat$/i.test(n) ? n+' naturreservat' : n) +' - '+id;
  };
  function idOf(e) {
    const ss=active(e,'P3613'), ids=[...new Set(ss.map(s=>value(s.mainsnak)))];
    if (ids.length!==1 || !/^\d{7}$/.test(ids[0]) || ss.some(s=>s.mainsnak.snaktype!=='value')) throw new Error('Kräver ett entydigt aktuellt P3613. Ingen kontroll gjord.');
    return ids[0];
  }
  // Exact NVR names only. A different or more specific P31 requires human review.
  const protectionClasses = new Map([
    ['Naturreservat','Q179049'],
    ['Naturvårdsområde','Q10595016'],
    ['Nationalpark','Q46169'],
    ['Kulturreservat','Q10550024'],
    ['Naturminne','Q23790']
  ]);
  function protectionRow(e,nv) {
    const q=protectionClasses.get(nv.skyddstyp);
    const row=compare(e,'P31',q?expectedItem(q):null,String(nv.skyddstyp||'Skyddstyp saknas'));
    if(!q) row.msg='Skyddsformen saknar säker koppling till P31. Jämför manuellt.';
    if(row.status==='diff') row.detail='Kontrollera skyddsform, rang och eventuella ytterligare klasser. Avvikelsen avgör inte vilken källa som är korrekt.';
    return row;
  }
  function reviewOnly(e,nv) {
    const type=protectionRow(e,nv);
    return type.status==='unknown'||type.status==='diff';
  }
  function validateNV(nv,id) {
    if (!nv || Array.isArray(nv) || String(nv.id)!==id || nv.beslutsstatus!=='Gällande') throw new Error('REST-svaret är inte en entydig gällande registerpost med samma NVR-ID.');
    return nv;
  }
  function sourceState(s,id) {
    const refs=s.references||[];
    const same=refs.filter(r=>(r.snaks?.P3613||[]).some(k=>value(k)===id));
    // Legacy titel utan bindestreck är fortfarande en användbar källa, och dupliceras inte.
    const complete=same.some(r=>(r.snaks.P813||[]).some(k=>value(k)?.precision>=11 && value(k)?.time) &&
      (r.snaks.P1476||[]).some(k=>value(k)?.language==='sv' && value(k)?.text?.trim()));
    return complete?'complete':same.some(r=>r.snaks.P248?.length&&r.snaks.P577?.length&&r.snaks.P813?.length)?'historical':same.length?'partial':'none';
  }
  function showSnak(s) {
    if (!s || s.snaktype!=='value') return s?.snaktype==='somevalue'?'okänt värde':s?.snaktype==='novalue'?'inget värde':'saknas';
    const v=value(s);
    if (typeof v==='string') return v;
    if(v?.id) return v.id;
    if(v?.time) return v.time.slice(1,11)+(v.precision<11?' (lägre precision)':'');
    if(v?.amount!=null) return Number(v.amount)+' '+({'Q35852':'ha','Q25343':'m²','Q712226':'km²'}[v.unit?.split('/').pop()]||v.unit);
    if(v?.latitude!=null) return v.latitude.toFixed(6)+', '+v.longitude.toFixed(6);
    return JSON.stringify(v) || 'saknas';
  }
  const ha = v => {
    if (!v || v.amount==null) return NaN;
    const m={Q35852:1,Q25343:0.0001,Q712226:100}[v.unit?.split('/').pop()];
    // en kvadratkilometer = 100 hektar
    return Number(v.amount)*m;
  };
  const expectedItem = q => ({display:q, qs:q, matches:s=>item(s)===q});
  const expectedDay = d => ({display:d,qs:'+'+d+'T00:00:00Z/11',matches:s=>{const v=value(s);return v?.precision===11 && v.time?.slice(1,11)===d && v.calendarmodel?.endsWith('/Q1985727');}});
  const expectedArea = a => ({display:a+' ha',qs:a+'U35852',matches:s=>Math.abs(ha(value(s))-a)<1e-8});
  const qPart = (s,q) => {
    const qual=s.qualifiers||{};
    return q ? Object.keys(qual).length===1 && qual.P518?.length===1 && item(qual.P518[0])===q : !Object.keys(qual).length;
  };
  function compare(e,p,expected,raw,{part=null,candidate=false,scope=null,multi=false,detail=''}={}) {
    const relevant = s=>p==='P2046' ? qPart(s,part) : true;
    const all=(e.claims?.[p]||[]).filter(relevant);
    const now=all.filter(s=>s.rank!=='deprecated');
    const hits=expected ? now.filter(s=>s.mainsnak.snaktype==='value' && expected.matches(s.mainsnak)): [];
    const others=now.filter(s=>!hits.includes(s));
    const wd=all.map(s=>showSnak(s.mainsnak)+(s.rank==='deprecated'?' [föråldrad]':'')+(s.qualifiers?.P518?' (del: '+s.qualifiers.P518.map(showSnak).join(', ')+')':'')).join(' · ') || '—';
    const row={p,name:names[p]+(scope?' – '+scope:''),raw,wd,detail,expected,part,candidate,action:null};
    if (!expected) return {...row,status:'unknown',msg:'Källunderlag saknas / kan inte jämföras'};
    if (hits.length>1) return {...row,status:'diff',msg:'Flera matchande påståenden – granska'};
    if(hits.length===1) {
      const hit=hits[0], state=sourceState(hit,idOf(e));
      const conflict=others.some(s=>s.mainsnak.snaktype!=='value'||!multi);
      if(conflict) return {...row,status:'diff',msg:'Match finns, men också andra aktuella värden – granska'};
      if(state==='complete') return {...row,status:candidate?'candidate':'ok',msg:candidate?'Namnkandidat, matchande värde och källa finns':'Match · källa finns'};
      if(state==='partial') return {...row,status:'source',msg:'Match · komplettera befintlig NVR-referens manuellt',action:'manual'};
      if(state==='historical'&&(hit.qualifiers&&Object.keys(hit.qualifiers).length || p==='P2046'&&!value(hit.mainsnak)?.unit?.endsWith('/Q35852')))return {...row,status:'source',msg:'Match · historisk källa finns; lägg till separat aktuell källa manuellt',action:'manual'};
      if(state==='historical')return {...row,status:'source',msg:'Match · historisk källa finns; föreslå separat aktuell källa',action:'qs'};
      if((hit.qualifiers && Object.keys(hit.qualifiers).length) || (p==='P2046' && !value(hit.mainsnak)?.unit?.endsWith('/Q35852'))) return {...row,status:'source',msg:'Match · saknar NVR-källa; kvalificerat påstående, lägg till manuellt',action:'manual'};
      return {...row,status:'source',msg:(candidate?'Namnkandidat · ':'Match · ')+'saknar NVR-källa',action:'qs'};
    }
    if(now.some(s=>s.mainsnak.snaktype!=='value')) return {...row,status:'diff',msg:'Befintligt okänt/inget värde – ersätt inte utan granskning'};
    if(now.length && !multi) return {...row,status:'diff',msg:'Avvikelse – ändra inget automatiskt'};
    if(all.some(s=>s.rank==='deprecated' && expected.matches(s.mainsnak))) return {...row,status:'diff',msg:'Värdet är tidigare föråldrat – granska skäl/rang'};
    if(p==='P2046' && (e.claims?.P2046||[]).some(s=>s.rank!=='deprecated' && !qPart(s,part) && (part ? s.qualifiers?.P518?.some(k=>item(k)===part) : !s.qualifiers?.P518?.length))) {
      return {...row,status:'diff',msg:'Annan kvalificerad area finns – granska omfattning och tid'};
    }
    return {...row,status:'missing',msg:(candidate?'Namnkandidat · ':'')+'saknar värde',action:'qs'};
  }
  function qsLine(q,row,id,date,title) {
    if(row.action!=='qs'||!row.expected) throw new Error('Inget säkert QS-förslag för denna rad.');
    return [q,row.p,row.expected.qs,...(row.part?['P518',row.part]:[]),'S3613',qsQuote(id),'S813','+'+date+'T00:00:00Z/11','S1476','sv:'+qsQuote(title)].join('\t');
  }
  const validContact=s=>typeof s==='string'&&s.length<=254&&/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(s);
  function apiUserAgent(contact='') {
    return 'NVR-Wikidata-Audit/'+VERSION+' (https://github.com/salgo60/Naturreservat-Sverige'+(validContact(contact)?'; '+contact:'')+')';
  }
  let apiContact='';
  try{const saved=typeof GM_getValue==='function'?GM_getValue('nvrApiContact',''):'';if(validContact(saved))apiContact=saved;}catch{}
  let maxlagNotice=()=>{};
  const sleep=milliseconds=>new Promise(resolve=>setTimeout(resolve,milliseconds));
  function retryAfterSeconds(header,now=Date.now()) {
    if(header==null||header==='')return 0;
    if(/^\d+(?:\.\d+)?$/.test(String(header).trim()))return Math.max(0,Number(header));
    const stamp=Date.parse(header);return Number.isFinite(stamp)?Math.max(0,(stamp-now)/1000):0;
  }
  // Retry ONLY an explicit Action API maxlag rejection. A POST whose outcome
  // is ambiguous (timeout, network, HTTP error, invalid JSON) is never replayed.
  // Keep the original maxlag=5, original edit payload and baserevid unchanged.
  async function retryMaxlag(send,{wait=sleep,onWait=maxlagNotice,retries=5,maxWaitSeconds=180}={}) {
    let waited=0;
    try{
      for(let attempt=0;;attempt++){
        const {data,retryAfter}=await send();
        if(!data?.error)return data;
        const err=data.error;
        if(err.code!=='maxlag'||data.success)throw new Error(err.code+': '+(err.info||'API-fel'));
        const lag=Number(err.lag);
        const seconds=Math.ceil(Math.max(5,5*Math.pow(2,attempt),Number.isFinite(lag)?lag:0,retryAfterSeconds(retryAfter)));
        if(attempt>=retries||waited+seconds>maxWaitSeconds)throw Object.assign(new Error('maxlag kvarstår efter '+attempt+' omförsök och '+waited+' s väntan. '+(err.info||'')),{code:'maxlag'});
        waited+=seconds;
        onWait({attempt:attempt+1,retries,seconds,lag:Number.isFinite(lag)?lag:null});
        await wait(seconds*1000);
      }
    }finally{onWait(null);}
  }
  function request(url,kind='json',accept=null,meta=false) {
    const wikidata=new URL(url).origin===WD&&new URL(url).pathname==='/w/api.php';
    return new Promise((resolve,reject)=>GM_xmlhttpRequest({method:'GET',url,timeout:25000,anonymous:true,
      headers:{Accept:accept||(kind==='json'?'application/json':'application/xml'),...(wikidata?{'Api-User-Agent':apiUserAgent(apiContact)}:{})},onload:r=>{
        if(r.status!==200) return reject(new Error('HTTP '+r.status+' för '+new URL(url).pathname+(r.status===429?' – avvakta, ingen omstart.':'')));
        try{const data=kind==='json'?JSON.parse(r.responseText):r.responseText;resolve(meta?{data,retryAfter:r.responseHeaders?.match(/^retry-after:\s*([^\r\n]+)$/im)?.[1]?.trim()}:data);}catch{reject(new Error('Ogiltigt svar från '+new URL(url).hostname));}
      },onerror:()=>reject(new Error('Nätverksfel: '+new URL(url).hostname)),ontimeout:()=>reject(new Error('Timeout: '+new URL(url).hostname))}));
  }
  const api = params => retryMaxlag(()=>request(WD+'/w/api.php?'+new URLSearchParams({format:'json',maxlag:5,uselang:'sv',...params}),'json',null,true));
  const getEntities = async ids => {
    if(!ids.length) return {};
    return (await api({action:'wbgetentities',ids:[...new Set(ids)].join('|'),props:'info|labels|claims',languages:'sv|en'})).entities||{};
  };
  // STRINGS -> THINGS: unique exact Swedish name plus active item class and county check.
  // Never claim that a name match is an authoritative identity.
  const isMunicipality = e => qids(e,'P31').includes('Q127448') && !active(e,'P576').length && qids(e,'P17').includes('Q34');
  const isOperator = e => !active(e,'P576').length && qids(e,'P17').includes('Q34') && (isMunicipality(e)||qids(e,'P31').some(q=>['Q68295960','Q196321'].includes(q)));
  function municipalityNameMatches(e,name) {
    const l=norm(label(e)).replace(/ kommun$/,'');
    return l===norm(name)||l===norm(name)+'s';
  }
  async function resolveName(name,type,counties,existing=[]) {
    async function matches(ids) {
      const entities=Object.values(await getEntities(ids));
      let found=entities.filter(e=>type==='municipality'?isMunicipality(e)&&municipalityNameMatches(e,name):isOperator(e)&&norm(label(e))===norm(name));
      if(type==='municipality' && counties.length) {
        const parents=await getEntities(found.flatMap(e=>qids(e,'P131')));
        found=found.filter(e=>qids(e,'P131').some(q=>counties.includes(norm(label(parents[q])))));
      }
      return found;
    }
    // Existing WD claims are evaluated first to avoid unnecessary searches/rate limits.
    let found=await matches(existing);
    if(!found.length) {
      const term=type==='municipality'?name+(/[sxz]$/i.test(name)?' kommun':'s kommun'):name;
      const results=(await api({action:'wbsearchentities',search:term,language:'sv',limit:20,type:'item'})).search||[];
      found=await matches(results.map(x=>x.id));
    }
    return found.length===1?{id:found[0].id,label:label(found[0])}:{id:null,label:found.map(e=>label(e)+' ('+e.id+')').join(', ')||'Ingen verifierbar exakt namnkandidat'};
  }
  function wfsUrl(id) {
    return BASE+'/wfs?'+new URLSearchParams({service:'WFS',version:'2.0.0',request:'GetFeature',typeNames:'Naturvardsregistret_WFS:SkyddadeOmraden',srsName:'EPSG:4326',filter:'<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0"><fes:PropertyIsEqualTo><fes:ValueReference>NVRID</fes:ValueReference><fes:Literal>'+id+'</fes:Literal></fes:PropertyIsEqualTo></fes:Filter>'});
  }
  const NS='https://geodata.naturvardsverket.se/naturvardsregistret/wfs', GML='http://www.opengis.net/gml/3.2';
  function parseWfs(text,id,protection) {
    const doc=new DOMParser().parseFromString(text,'application/xml');
    const features=[...doc.getElementsByTagNameNS(NS,'SkyddadeOmraden')], fld=(el,k)=>el.getElementsByTagNameNS(NS,k)[0]?.textContent?.trim();
    if(doc.querySelector('parsererror')||features.length!==1||fld(features[0],'NVRID')!==id||fld(features[0],'BESLUTSSTATUS')!=='Gällande'||!protection||fld(features[0],'SKYDDSTYP')!==protection) throw new Error('WFS: ingen entydig giltig yta.');
    const f=features[0], surf=f.getElementsByTagNameNS(GML,'MultiSurface')[0];
    const polygons=[];
    if(surf?.getAttribute('srsName')==='urn:ogc:def:crs:EPSG::4326') {
      for(const poly of surf.getElementsByTagNameNS(GML,'Polygon')) {
        const ring=el=>{const a=el?.getElementsByTagNameNS(GML,'posList')[0]?.textContent.trim().split(/\s+/).map(Number)||[];if(a.length<8||a.length%2||a.some(x=>!Number.isFinite(x)))return null;const p=[];for(let i=0;i<a.length;i+=2)p.push([a[i+1],a[i]]);return p;};
        const exterior=ring(poly.getElementsByTagNameNS(GML,'exterior')[0]);
        const holes=[...poly.getElementsByTagNameNS(GML,'interior')].map(ring);
        if(!exterior||holes.some(x=>!x)) throw new Error('WFS: geometri kunde inte tolkas');
        polygons.push([exterior,...holes]);
      }
    }
    const a=Number(fld(f,'SHAPE.AREA'));
    return {shapeAreaHa:Number.isFinite(a)&&a>0?a/10000:null,polygons};
  }
  function inRing(x,y,r) {
    let hit=false;
    for(let i=0,j=r.length-1;i<r.length;j=i++){const [xi,yi]=r[i],[xj,yj]=r[j];if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)hit=!hit;}
    return hit;
  }
  function pointInside(c,polys) { return polys.some(([outer,...holes])=>inRing(c.longitude,c.latitude,outer)&&!holes.some(h=>inRing(c.longitude,c.latitude,h))); }
  const positive=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
  function rowsFor(e,nv,wfs,municipalities=[],operator=null) {
    const rows=[];
    rows.push(protectionRow(e,nv));
    rows.push(compare(e,'P17',expectedItem('Q34'),'Sverige (nationellt register)'));
    let d=null;if(typeof nv.ursprBeslutsdatum==='number'&&Number.isFinite(nv.ursprBeslutsdatum))d=day(new Date(nv.ursprBeslutsdatum));
    rows.push(compare(e,'P571',d?expectedDay(d):null,d||'saknas',{detail:'Ursprungligt beslutsdatum, inte senaste beslut eller laga kraft.'}));
    const code=String(nv.iucnKategori||'').split(',')[0].trim();
    rows.push(compare(e,'P814',IUCN[code]?expectedItem(IUCN[code]):null,nv.iucnKategori||'saknas'));
    if(!municipalities.length) rows.push(compare(e,'P131',null,nv.kommunerAsText||'saknas'));
    for(const m of municipalities) rows.push(compare(e,'P131',m.id?expectedItem(m.id):null,m.name+' → '+m.label,{candidate:true,multi:true,scope:m.name,detail:'Namn + kommuntyp + län i Wikidata; kontrollera före användning.'}));
    const resolved = municipalities.length && municipalities.every(m=>m.id);
    const extras=resolved?qids(e,'P131').filter(q=>!municipalities.some(m=>m.id===q)):[];
    if(extras.length) rows.push({p:'P131',name:'Kommun – övriga WD-värden',raw:nv.kommunerAsText,wd:extras.join(', '),status:'diff',msg:'Ytterligare WD-objekt – granska, radera inte',detail:'Kan vara län eller historiskt påstående.'});
    rows.push(compare(e,'P137',operator?.id?expectedItem(operator.id):null,nv.forvaltare+(operator?' → '+operator.label:''),{candidate:true,detail:'Exakt namn + typ; kontrollera organisationens identitet.'}));
    // Do not turn zero/null into a real area. Geometry area is a separate measurement.
    for(const [field,scope,part] of [['areaHa','total',null],['landareaHa','land','Q11081619'],['skogAreaHa','skog','Q4421']]){
      const raw=nv[field], geom=scope==='total'&&wfs?.shapeAreaHa?' · WFS geometrisk areal ≈ '+wfs.shapeAreaHa.toFixed(2)+' ha':'';
      rows.push(compare(e,'P2046',positive(raw)?expectedArea(raw):null,(raw==null?'saknas':raw+' ha')+geom,{part,scope,detail:positive(raw)?'Registerareal i hektar.':'0/null tolkas inte som verifierad areal. Se #188.'}));
    }
    rows.push({p:'P2046',name:'Areal – vatten',raw:nv.vattenareaHa==null?'saknas':nv.vattenareaHa+' ha',wd:'Separat kvalificerat värde',status:'unknown',msg:'Manuell kontroll av delbegrepp',detail:'Ingen automatiserad värde- eller källrekommendation.'});
    const coords=active(e,'P625').map(s=>value(s.mainsnak)).filter(v=>v?.latitude!=null&&v.globe?.endsWith('/Q2'));
    const inside=coords.length===1&&wfs?.polygons?.length?pointInside(coords[0],wfs.polygons):null;
    rows.push({p:'P625',name:names.P625,raw:wfs?.polygons?.length?'WFS-yta (ingen officiell punkt)':'WFS otillgänglig',wd:(e.claims?.P625||[]).map(s=>showSnak(s.mainsnak)).join(' · ')||'—',status:inside===false?'diff':inside===true?'candidate':'unknown',msg:inside===true?'Koordinat ligger inom ytan – inte verifierad exakt punkt':inside===false?'Koordinat ligger utanför ytan (granska gräns)':'Punktvärde saknas eller kan inte verifieras',detail:'Ingen QS för koordinat; läge inom polygon styrker inte exakt punktvärde.'});
    for(const p of ['P3896','P809','P856']) rows.push({p,name:names[p],raw:'Ej tillgängligt som jämförbart värde i REST',wd:(e.claims?.[p]||[]).map(s=>showSnak(s.mainsnak)).join(' · ')||'—',status:'unknown',msg:'Separat källkontroll behövs',detail:p==='P3896'?'WFS ↔ Commons-filens geometri och revision måste jämföras.':''});
    if(reviewOnly(e,nv)) for(const row of rows) {
      row.action=null;
      if(row.status==='source') row.msg='Match · granska källan manuellt';
    }
    return rows;
  }
  // QS3's REMOVE_REF_BLOCK identifies the statement via property and value,
  // and a reference block by a reference property and value. Never use -Q... (removes statement).
  const QS3='https://iw.toolforge.org/qs-dev';
  function publicHost(raw) {
    try {
      const u=new URL(raw), host=u.hostname.toLowerCase().replace(/\.$/,'');
      if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.port||!host.includes('.')||
        /^[0-9.]+$/.test(host)||!/^([a-z0-9-]+\.)+[a-z0-9-]+$/.test(host)||
        /\.(localhost|local|internal|test|invalid|example|onion|lan|home)$/.test(host)) return null;
      return host;
    } catch {return null;}
  }
  // Conservative QS V1 exact values. Do not remove when ambiguous or unsupported.
  function qsMain(snak) {
    if(snak?.snaktype!=='value')return null;
    const v=value(snak);
    if(v?.id&&/^Q\d+$/.test(v.id))return v.id;
    if(typeof v==='string' && !/["\\\r\n\t|]/.test(v))return qsQuote(v);
    if(v?.time&&v.precision>=9&&v.precision<=11&&v.calendarmodel?.endsWith('/Q1985727')&&/^[-+]\d{4,}[-]\d{2}[-]\d{2}T00:00:00Z$/.test(v.time)&&!v.before&&!v.after)return v.time+'/'+v.precision;
    // Quantity/coordinate comparison in QS can ignore precision and qualifiers. Leave to manual editing.
    return null;
  }
  function referenceInventory(e) {
    const rows=[];
    for(const [p,ss] of Object.entries(e.claims||{})) for(const stmt of ss) {
      for(const ref of stmt.references||[]) for(const urlSnak of ref.snaks?.P854||[]) {
        const url=value(urlSnak);
        if(typeof url!=='string')continue;
        const host=publicHost(url), main=qsMain(stmt.mainsnak);
        const sameValue=ss.filter(s=>qsMain(s.mainsnak)===main);
        const sameUrl=(stmt.references||[]).filter(r=>(r.snaks?.P854||[]).some(k=>value(k)===url));
        let blocked='';
        if(!host)blocked='Inte en publik HTTP(S)-domän.';
        else if(stmt.rank==='deprecated')blocked='Föråldrat påstående: bevara historiken.';
        else if(!main || sameValue.length!==1)blocked='QS kan inte entydigt välja påståendet (värde/precision).';
        else if(Object.keys(stmt.qualifiers||{}).length)blocked='Kvalificerat påstående – kontrollera och redigera manuellt.';
        else if(sameUrl.length!==1 || (ref.snaks.P854||[]).length!==1)blocked='URL finns i flera block eller blocket innehåller flera URL:er.';
        else if(/["\\\r\n\t|]/.test(url))blocked='URL kan inte säkert kodas i QS V1.';
        else if(Object.keys(ref.snaks||{}).some(p=>!['P854','P813','P1476','P407','P577'].includes(p)))blocked='Referensen har annan proveniens, t.ex. arkivlänk eller identifierare; bevara blocket.';
        rows.push({p,stmt,ref,url,host,main,blocked});
      }
    }
    return rows;
  }
  function dnsVerdict(a,b) {
    if (a?.Status===3&&b?.Status===3) return {state:'dead',text:'NXDOMAIN hos båda DNS-resolverna'};
    if (a?.Status===0&&b?.Status===0) return {state:'exists',text:'DNS-namnet finns; URL kan ändå vara bruten'};
    return {state:'unknown',text:'DNS ej entydigt / tillfälligt fel – kontrollera manuellt'};
  }
  async function checkDomain(host) {
    const params=new URLSearchParams({name:host,type:'A'});
    // Only the hostname from an already public Wikidata reference is sent, not its path or query.
    const all=await Promise.allSettled([request('https://dns.google/resolve?'+params),request('https://cloudflare-dns.com/dns-query?'+params,'json','application/dns-json')]);
    return dnsVerdict(...all.map(x=>x.status==='fulfilled'?x.value:null));
  }
  function removalLine(e,row,verdict) {
    if(row.blocked || verdict?.state!=='dead' || !row.main || !row.host)throw new Error('Borttagning är inte ett entydigt DNS-verifierat förslag.');
    return ['REMOVE_REF_BLOCK',e.id,row.p,row.main,'S854',qsQuote(row.url)].join('\t');
  }
  const reviewKey=(stmt,ref)=>stmt.id+'|'+ref.hash;
  function selectionSafe(selected,all,reviewed=new Set()) {
    const groups=new Map();
    for(const r of selected){const k=r.stmt.id;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
    return [...groups.values()].every(group=>{
      const hashes=new Set(group.map(r=>r.ref.hash));
      return !!group[0].stmt.id && group.every(r=>!!r.ref.hash) &&
        (group[0].stmt.references||[]).some(ref=>!hashes.has(ref.hash)&&reviewed.has(reviewKey(group[0].stmt,ref))&&
          !all.some(r=>r.ref.hash===ref.hash&&r.stmt.id===group[0].stmt.id&&r.verdict?.state==='dead'));
    });
  }
  // Exact legacy resolver pattern, not a generic URL rewrite.
  function legacyNvrId(raw) {
    try {
      const u=new URL(raw);
      if(!['http:','https:'].includes(u.protocol)||u.hostname!=='nvpub.vic-metria.nu'||u.username||u.password||u.port||u.search||u.hash)return null;
      return decodeURIComponent(u.pathname).match(/^\/naturvardsregistret\/rest\/omrade\/(2\d{6})\/Gällande\/?$/)?.[1]||null;
    } catch {return null;}
  }
  const cleanSnaks=snaks=>Object.fromEntries(Object.entries(snaks).map(([p,ss])=>[p,ss.map(s=>{const c=JSON.parse(JSON.stringify(s));delete c.hash;return c;})]));
  // Canonical data content (not hashes/order), for post-edit verification.
  function canon(v) {
    return v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canon).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}';
  }
  function migrationInventory(e,nv) {
    const id=idOf(e);validateNV(nv,id);
    if(reviewOnly(e,nv)) return [];
    const rows=[];
    for(const [p,ss] of Object.entries(e.claims||{}))for(const stmt of ss)for(const ref of stmt.references||[]){
      const urls=(ref.snaks?.P854||[]).map(k=>value(k));
      const legacy=urls.filter(u=>typeof u==='string'&&legacyNvrId(u));
      if(!legacy.length)continue;
      let blocked='';
      if(legacy.some(u=>legacyNvrId(u)!==id))blocked='Gammal URL har annat NVR-ID – ingen migrering.';
      if(stmt.rank==='deprecated')blocked='Föråldrat påstående – manuell granskning.';
      if(!stmt.id||!ref.hash)blocked='Påstående-ID eller referenshash saknas.';
      if((ref.snaks.P3613||[]).some(k=>k.snaktype!=='value'||value(k)!==id))blocked='Referensen har ett annat eller oklart P3613.';
      if((stmt.references||[]).filter(r=>r.hash===ref.hash).length!==1)blocked='Referenshash är inte entydig inom påståendet.';
      const snaks=cleanSnaks(ref.snaks);
      if(!blocked){
        snaks.P854=snaks.P854.filter(k=>!legacy.includes(value(k)));
        if(!snaks.P854.length)delete snaks.P854;
        if(!snaks.P3613?.length)snaks.P3613=[{snaktype:'value',property:'P3613',datatype:'external-id',datavalue:{value:id,type:'string'}}];
      }
      const twins=blocked?[]:stmt.references.filter(r=>r!==ref&&canon(cleanSnaks(r.snaks))===canon(snaks));
      if(twins.length)blocked='Likvärdig P3613-källa finns. Se Plan B steg 2 för entydiga dubbletter.';
      const order=[...new Set((ref['snaks-order']||Object.keys(ref.snaks)).flatMap(k=>k==='P854'?(snaks.P854?['P854','P3613']:['P3613']):[k]))].filter(k=>Object.hasOwn(snaks,k));
      for(const k of Object.keys(snaks))if(!order.includes(k))order.push(k);
      rows.push({p,stmt,ref,id,legacy,blocked,snaks,order,twin:twins.length===1?twins[0]:null});
    }
    return rows;
  }
  // QS V1 targets property + value, never a reference hash. Add only.
  function fallbackLine(e,row) {
    const {stmt,p,snaks,order,id}=row;
    const main=qsMain(stmt.mainsnak);
    if(row.blocked||!/^Q[1-9]\d*$/.test(e.id)||!/^P[1-9]\d*$/.test(p)||!main||
       stmt.rank==='deprecated'||Object.keys(stmt.qualifiers||{}).length||
       (e.claims[p]||[]).filter(s=>qsMain(s.mainsnak)===main).length!==1)
      throw Error('Tvetydigt värde, bestämning eller datatyp som kräver manuell kontroll.');
    if(stmt.references.some(r=>r.snaks.P3613?.length))throw Error('P3613 finns redan i en källa.');
    if(snaks.P854||snaks.P1065||snaks.P2960||snaks.P3613?.length!==1||value(snaks.P3613[0])!==id)
      throw Error('Flera adresser eller arkivuppgifter kräver manuell kontroll.');
    const fields=[e.id,p,main];
    for(const key of new Set([...order,...Object.keys(snaks)])){
      const a=snaks[key];
      if(!/^P[1-9]\d*$/.test(key)||a?.length!==1)throw Error('Flera värden för '+key+'.');
      const v=value(a[0]);
      let token=qsMain(a[0]);
      if(v?.language&&/^[a-z][a-z0-9-]*$/.test(v.language)&&typeof v.text==='string'&&!/["\\\r\n\t|]/.test(v.text))
        token=v.language+':'+qsQuote(v.text);
      if(!token||v?.timezone||v?.before||v?.after)throw Error('Kan inte återge '+key+' exakt.');
      fields.push('S'+key.slice(1),token);
    }
    if(fields.some(f=>/\/\*|\*\/|[\x00-\x1f|]/.test(f)))throw Error('Specialtecken i data.');
    return fields.join('\t');
  }
  function duplicateSources(e,nv) {
    if(!e?.lastrevid||!/^Q[1-9]\d*$/.test(e.id))return [];
    const result=[];
    for(const {p,stmt,ref,twin,legacy,id} of migrationInventory(e,nv)){
      const main=qsMain(stmt.mainsnak), url=legacy[0];
      if(!twin?.hash||ref.hash===twin.hash||!main||!/^P[1-9]\d*$/.test(p)||
         ref.snaks.P854.length!==1||ref.snaks.P3613||ref.snaks.P1065||ref.snaks.P2960||
         Object.keys(stmt.qualifiers||{}).length||legacyNvrId(url)!==id||
         /["\\\x00-\x1f|]|\/\*|\*\//.test(url)||/\/\*|\*\//.test(main)||
         e.claims[p].filter(s=>qsMain(s.mainsnak)===main).length!==1||
         stmt.references.filter(r=>r.hash===twin.hash).length!==1||
         stmt.references.filter(r=>r.snaks.P854?.some(k=>legacyNvrId(value(k))===id)).length!==1)continue;
      result.push({key:reviewKey(stmt,ref)+'|'+twin.hash,p,main,url,id,
        line:['REMOVE_REF_BLOCK',e.id,p,main,'S854',qsQuote(url)].join('\t')});
    }
    return result;
  }
  function cleanupCommands(initial,fresh,nv,selected){
    if(!selected.length||fresh?.id!==initial.id||!fresh?.lastrevid||fresh.lastrevid!==initial.lastrevid)
      throw Error('Urval saknas eller revisionen har ändrats. Kör om kontrollen.');
    const current=duplicateSources(fresh,nv);
    return selected.map(old=>{
      const hit=current.find(r=>r.key===old.key&&r.line===old.line);
      if(!hit)throw Error('Källparet kan inte verifieras längre. Kör om kontrollen.');
      return hit.line;
    }).join('\n');
  }
  function migrationPlan(row,e) {
    if(row.blocked || !e.lastrevid || !row.stmt.id || !row.ref.hash)throw new Error('Kan inte skapa entydig ändring.');
    return {action:'wbsetreference',statement:row.stmt.id,reference:row.ref.hash,snaks:JSON.stringify(row.snaks),'snaks-order':JSON.stringify(row.order),baserevid:e.lastrevid,summary:'Migrerar död Naturvårdsregister-URL (Metria) till P3613; behåller övriga källfält och historiska datum.'};
  }
  function stableClaim(stmt) {
    const c=JSON.parse(JSON.stringify(stmt));delete c.references;return canon(c);
  }
  function verifyMigration(before,after,row) {
    if(!before||!after||stableClaim(before)!==stableClaim(after))return false;
    const prev=before.references||[],next=after.references||[];
    if(next.length!==prev.length)return false;
    const unaffected=prev.filter(r=>r.hash!==row.ref.hash).map(r=>r.hash).sort();
    const matches=next.filter(r=>canon(cleanSnaks(r.snaks))===canon(row.snaks));
    return matches.length===1 && canon(next.filter(r=>r!==matches[0]).map(r=>r.hash).sort())===canon(unaffected);
  }
  // Same-origin, signed MediaWiki calls only on explicit migration confirmation.
  async function signedApi(params,write=false,retryOptions={}) {
    const body=new URLSearchParams({format:'json',maxlag:5,assert:'user',...params});
    return retryMaxlag(async()=>{
      const response=await fetch(WD+'/w/api.php'+(write?'':'?'+body),{method:write?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json','Api-User-Agent':apiUserAgent(apiContact),...(write?{'Content-Type':'application/x-www-form-urlencoded'}:{})},...(write?{body}:{})});
      if(!response.ok)throw new Error('HTTP '+response.status+' – ingen automatisk omkörning.');
      const data=await response.json();
      return {data,retryAfter:response.headers.get('Retry-After')};
    },retryOptions);
  }
  function migrationStop(err,verified,stage) {
    const prefix='Stopp efter '+verified+' verifierade byten. ';
    const state=stage==='verify'?'Wikidata svarade på skrivningen men efterkontrollen blev inte klar. Bytet kan redan vara sparat. ':
      stage==='write'?(err.code==='maxlag'?'Wikidata avvisade det aktuella bytet. ':'Det är osäkert om bytet sparades. '):
      'Ingen skrivning för nästa byte har påbörjats. ';
    return prefix+state+err.message+' Kontrollera historiken och kör om NVR-kontrollen före ett nytt försök.';
  }
  async function applySelectedMigrations({initial,nv,rows,read,write,onProgress=()=>{}}) {
    let current=await read();
    if(current.lastrevid!==initial.lastrevid)throw new Error('Wikidata har ändrats. Kör om kontrollen.');
    const done=[];
    for(const r of rows) {
      const match=migrationInventory(current,nv).find(c=>c.stmt.id===r.stmt.id&&c.ref.hash===r.ref.hash&&!c.blocked&&canon(c.snaks)===canon(r.snaks));
      if(!match)throw new Error('Referens ändrad eller tvetydig. Stopp efter '+done.length+' verifierade byten.');
      onProgress(done.length,rows.length);
      const before=match.stmt;
      // Exact claim+reference hash, preserving all other snaks. Only explicit maxlag rejections can be retried.
      const result=await write(migrationPlan(match,current));
      const after=await read();
      const stmt=(after.claims?.[match.p]||[]).find(x=>x.id===match.stmt.id);
      if(!verifyMigration(before,stmt,match))throw new Error('Efterkontroll misslyckades. Kontrollera Wikidata innan du upprepar; '+done.length+' tidigare byten verifierade.');
      if(result?.pageinfo?.lastrevid&&after.lastrevid!==result.pageinfo.lastrevid)throw new Error('Samtidig redigering efter sparning. Aktuellt byte verifierat; kör om kontrollen innan fler byten.');
      current=after;done.push({statement:match.stmt.id,oldRef:match.ref.hash,newRevision:after.lastrevid});
      onProgress(done.length,rows.length);
    }
    return done;
  }
  // One canonical CURRENT reference for every statement independently confirmed by the present register.
  // Never update retrieval dates for a historical, mismatching or unverified value.
  function canonicalNvrRef(id,date,title) {
    return {
      P1476:[{snaktype:'value',property:'P1476',datatype:'monolingualtext',datavalue:{value:{text:title,language:'sv'},type:'monolingualtext'}}],
      P3613:[{snaktype:'value',property:'P3613',datatype:'external-id',datavalue:{value:id,type:'string'}}],
      P813:[{snaktype:'value',property:'P813',datatype:'time',datavalue:{value:{time:'+'+date+'T00:00:00Z',timezone:0,before:0,after:0,precision:11,calendarmodel:'http://www.wikidata.org/entity/Q1985727'},type:'time'}}]
    };
  }
  // Restrict merging to the same register. Do not remove archive links, decision citations, or other sources.
  function sameNvrSource(ref,id) {
    const s=ref.snaks||{}, vals=(p)=>(s[p]||[]).map(value);
    const ids=vals('P3613'), urls=vals('P854');
    if(!ids.length&&!urls.length)return false;
    if(ids.some(v=>v!==id)||urls.some(u=>typeof u!=='string'||legacyNvrId(u)!==id))return false;
    return ids.includes(id)||urls.some(u=>legacyNvrId(u)===id);
  }
  function mergeableNvrSource(ref,id) {
    const s=ref.snaks||{};
    return sameNvrSource(ref,id) &&
      Object.keys(s).every(p=>['P1476','P3613','P813','P854','P248','P577'].includes(p)) &&
      (s.P248||[]).every(k=>['Q29580583','Q87885283'].includes(item(k))) &&
      (s.P1476||[]).every(k=>value(k)?.language==='sv' && /^Skyddad natur:/i.test(value(k)?.text||''));
  }
  function archivedMetria(ref,id) {
    const {P1065:archive,P2960:stamp,...rest}=ref.snaks||{};
    if(archive?.length!==1||stamp?.length!==1||rest.P854?.length!==1||rest.P3613||
       !value(stamp[0])?.time||!mergeableNvrSource({snaks:rest},id))return false;
    const original=String(value(archive[0])).match(/^https?:\/\/web\.archive\.org\/web\/\d{8,14}\/(https?:\/\/.+)$/i)?.[1];
    return !!original&&legacyNvrId(original)===id&&original===value(rest.P854[0]);
  }
  function renewLine(e,row,mode) {
    const {p,stmt,canonical,mergeable,exact,id}=row;
    const main=qsMain(stmt.mainsnak);
    if(row.blocked||!main||Object.keys(stmt.qualifiers||{}).length||
       e.claims[p].filter(s=>qsMain(s.mainsnak)===main).length!==1||/\/\*|\*\//.test(main))
      throw Error('Använd direktbytet för detta värde.');
    const old=mergeable.filter(r=>r.snaks.P854?.length===1);
    if(old.length!==1||stmt.references.filter(r=>r.snaks.P854?.some(k=>legacyNvrId(value(k))===id)).length!==1)
      throw Error('Kräver ett entydigt Metria-block.');
    const url=value(old[0].snaks.P854[0]);
    if(/["\\\x00-\x1f|]|\/\*|\*\//.test(url))throw Error('Ogiltig adress för QS.');
    if(mode==='remove'){
      if(exact.length!==1||exact[0].hash===old[0].hash)throw Error('Kör steg 1 först.');
      return ['REMOVE_REF_BLOCK',e.id,p,main,'S854',qsQuote(url)].join('\t');
    }
    if(exact.length)throw Error('Dagens källa finns. Välj steg 2.');
    const title=value(canonical.P1476[0]).text;
    if(/["\\\x00-\x1f|]|\/\*|\*\//.test(title))throw Error('Titeln kräver direktbyte.');
    return [e.id,p,main,'S1476','sv:'+qsQuote(title),'S3613',qsQuote(id),'S813',qsMain(canonical.P813[0])].join('\t');
  }
  function bulkRenewable(row) {
    return !row.blocked && !!row.match && !row.match.candidate && row.needs;
  }
  function normalizationInventory(e,nv,compared,date,title) {
    const id=idOf(e);validateNV(nv,id);
    if(reviewOnly(e,nv)) return [];
    const canonical=canonicalNvrRef(id,date,title), rows=[];
    for(const [p,ss] of Object.entries(e.claims||{}))for(const stmt of ss){
      if(stmt.rank==='deprecated')continue;
      const refs=stmt.references||[], same=refs.filter(r=>sameNvrSource(r,id));
      if(!same.length)continue;
      const mergeable=same.filter(r=>mergeableNvrSource(r,id)||archivedMetria(r,id)), exact=mergeable.filter(r=>canon(cleanSnaks(r.snaks))===canon(canonical));
      const match=p==='P3613'&&value(stmt.mainsnak)===id&&!Object.keys(stmt.qualifiers||{}).length?{candidate:false,expected:{matches:s=>value(s)===id}}:
        compared.find(r=>r.p===p&&r.expected&&r.status!=='diff'&&r.expected.matches(stmt.mainsnak)&&
          (p==='P2046'?qPart(stmt,r.part||null):!Object.keys(stmt.qualifiers||{}).length));
      let blocked='';
      if(!match)blocked='Nuvarande register styrker inte exakt påstående; historiskt datum bevaras.';
      else if(!stmt.id||!e.lastrevid||same.some(r=>!r.hash)||new Set(refs.map(r=>r.hash)).size!==refs.length)blocked='Påstående/referens/revision är inte entydig.';
      else if(!mergeable.length)blocked='Källan innehåller arkivlänk eller annan proveniens; bevaras.';
      else if(exact.length>1)blocked='Flera identiska aktuella block; granska manuellt.';
      const needs=mergeable.length>1||exact.length===0;
      if(!blocked&&!needs)continue;
      rows.push({p,stmt,id,match,blocked,canonical,mergeable,exact,archive:mergeable.some(r=>archivedMetria(r,id)),protected:same.filter(r=>!mergeable.includes(r)),needs});
    }
    return rows;
  }
  function verifyNormalized(before,after,row) {
    if(!before||!after||stableClaim(before)!==stableClaim(after))return false;
    const former=before.references||[],now=after.references||[];
    const canonical=now.filter(r=>canon(cleanSnaks(r.snaks))===canon(row.canonical));
    const oldHashes=new Set(row.mergeable.map(r=>r.hash));
    const unaffected=former.filter(r=>!oldHashes.has(r.hash)).map(r=>r.hash).sort();
    return canonical.length===1 && canon(now.filter(r=>r!==canonical[0]).map(r=>r.hash).sort())===canon(unaffected);
  }
  async function applyNormalization({initial,nv,compared,date,title,rows,read,write,onProgress=()=>{}}) {
    let current=await read();
    if(current.lastrevid!==initial.lastrevid)throw new Error('Wikidata har ändrats. Kör om kontrollen.');
    const done=[];
    const getStmt=(e,row)=>(e.claims?.[row.p]||[]).find(x=>x.id===row.stmt.id);
    for(const chosen of rows){
      const row=normalizationInventory(current,nv,compared,date,title).find(x=>x.stmt.id===chosen.stmt.id&&!x.blocked);
      if(!row||stableClaim(row.stmt)!==stableClaim(chosen.stmt)||canon(row.mergeable.map(x=>x.hash).sort())!==canon(chosen.mergeable.map(x=>x.hash).sort()))throw new Error('Referenser har ändrats. Kör om kontrollen.');
      const before=row.stmt;
      let kept=row.exact[0]?.hash;
      onProgress(done.length,rows.length);
      if(!kept){
        // Replace exactly one old registry block with a freshly verified current reference.
        const first=row.mergeable[0];
        const result=await write({action:'wbsetreference',statement:row.stmt.id,reference:first.hash,snaks:JSON.stringify(row.canonical),'snaks-order':JSON.stringify(Object.keys(row.canonical)),baserevid:current.lastrevid,summary:'Förnyar källhänvisning till aktuellt verifierat Naturvårdsregister (P3613).'});
        current=await read();
        const after=getStmt(current,row);
        if(!verifyMigration(before,after,{ref:first,snaks:row.canonical}))throw new Error('Efterkontroll av ny källa misslyckades; gamla källor tas inte bort.');
        if(result?.pageinfo?.lastrevid&&current.lastrevid!==result.pageinfo.lastrevid)throw new Error('Samtidig redigering efter sparning. Kör om kontrollen.');
        kept=after.references.find(r=>canon(cleanSnaks(r.snaks))===canon(row.canonical)).hash;
      }
      const currentStmt=getStmt(current,row);
      // Only remove exact redundant registry blocks after the canonical source is present.
      if(!currentStmt.references.some(r=>r.hash===kept&&canon(cleanSnaks(r.snaks))===canon(row.canonical)))throw new Error('Aktuell källa saknas; borttagning stoppad.');
      const remove=currentStmt.references.filter(r=>r.hash!==kept&&row.mergeable.some(old=>old.hash===r.hash)).map(r=>r.hash);
      if(remove.length){
        const result=await write({action:'wbremovereferences',statement:row.stmt.id,references:remove.join('|'),baserevid:current.lastrevid,summary:'Samordnar äldre Naturvårdsregister-referenser efter förnyad kontroll; behåller aktuell P3613-källa.'});
        current=await read();
        if(result?.pageinfo?.lastrevid&&current.lastrevid!==result.pageinfo.lastrevid)throw new Error('Samtidig redigering efter sparning. Kör om kontrollen.');
      }
      if(!verifyNormalized(before,getStmt(current,row),row))throw new Error('Efterkontroll av samordning misslyckades; kontrollera historiken.');
      done.push(row.stmt.id);
      onProgress(done.length,rows.length);
    }
    return done;
  }
  // Core exported for local tests. Only the separately confirmed Metria migration button writes.
  if(typeof module!=='undefined'&&module.exports){module.exports={bulkRenewable,renewLine,archivedMetria,duplicateSources,cleanupCommands,fallbackLine,migrationStop,parseWfs,idOf,validateNV,sourceTitle,sourceState,compare,rowsFor,qsLine,day,pointInside,ha,publicHost,qsMain,referenceInventory,dnsVerdict,removalLine,selectionSafe,reviewKey,legacyNvrId,migrationInventory,migrationPlan,verifyMigration,cleanSnaks,applySelectedMigrations,canonicalNvrRef,normalizationInventory,mergeableNvrSource,verifyNormalized,applyNormalization,retryMaxlag,retryAfterSeconds,apiUserAgent,validContact,signedApi};return;}
  const q=location.pathname.match(/^\/wiki\/(Q\d+)$/)?.[1]||new URLSearchParams(location.search).get('title');
  if(!/^Q\d+$/.test(q||''))return;
  const elt=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
  const link=(txt,url)=>elt('a',txt,{href:url,target:'_blank',rel:'noopener noreferrer'});
  const container=elt('section',null,{id:'nvr-wd-audit'});
  const css=elt('style',`
#nvr-wd-audit{margin:12px 0;padding:14px;border:1px solid #a2a9b1;border-radius:8px;background:#fff;color:#202122;font:14px/1.45 sans-serif}
#nvr-wd-audit h2{margin:0 0 8px;font-size:19px;border:0}#nvr-wd-audit button{margin:4px;padding:5px 10px;cursor:pointer}
#nvr-wd-audit table{width:100%;border-collapse:collapse;font-size:13px}#nvr-wd-audit th,#nvr-wd-audit td{padding:7px;vertical-align:top;border:1px solid #a2a9b1;overflow-wrap:anywhere}#nvr-wd-audit th{text-align:left;background:#e9eef4}
#nvr-wd-audit .ok{background:#e2f4e3}#nvr-wd-audit .missing{background:#fff1b8}#nvr-wd-audit .source{background:#dcecff}#nvr-wd-audit .diff{background:#fce0dd}#nvr-wd-audit .unknown{background:#f2f3f5}#nvr-wd-audit .candidate{background:#f0e5ff}#nvr-wd-audit small{display:block;color:#444}#nvr-wd-audit textarea{width:100%;min-height:75px;box-sizing:border-box;font-family:monospace}#nvr-wd-audit a{color:#0645ad}
`);
  document.head.append(css);
  container.append(elt('h2','Skyddad natur · Wikidata-granskning'));
  const run=elt('button','Kontrollera NVR-ID · '+VERSION), progress=elt('progress',null,{max:'5',value:'0'}), status=elt('div','Ingen kontroll gjord.',{'aria-live':'polite'}), output=elt('div');
  const contactLabel=elt('label','API-kontakt (valfritt): '), contactInput=elt('input',null,{type:'email',placeholder:'namn@exempel.se','aria-label':'API-kontakt för Wikimedia',autocomplete:'off'});
  contactInput.value=apiContact;contactLabel.append(contactInput);
  const saveContact=elt('button','Spara API-kontakt'), contactStatus=elt('small','Sparas endast lokalt i Tampermonkey. Skickas endast till Wikidatas API.');
  saveContact.onclick=()=>{const v=contactInput.value.trim();if(v&&!validContact(v)){contactStatus.textContent='Ange en giltig e-postadress eller lämna tomt.';return;}try{GM_setValue('nvrApiContact',v);apiContact=v;contactStatus.textContent=v?'API-kontakt sparad lokalt.':'API-kontakt återställd till projektlänk.';}catch{contactStatus.textContent='Kunde inte spara lokal kontakt.';}};
  const contactBox=elt('details');contactBox.append(elt('summary','API-inställningar'),contactLabel,saveContact,contactStatus);
  const waitBanner=elt('div',null,{'aria-live':'polite'});waitBanner.hidden=true;
  waitBanner.style.cssText='position:fixed;bottom:12px;right:12px;max-width:350px;z-index:10000;background:#fff3ce;color:#222;border:1px solid #a68b00;padding:12px;border-radius:6px;box-shadow:0 2px 6px #0004';
  maxlagNotice=info=>{waitBanner.hidden=!info;if(info){waitBanner.textContent='Wikidata maxlag – väntar '+info.seconds+' sekunder före försök '+info.attempt+' av '+info.retries+'. Starta inte om.';}};
  container.append(run,progress,status,contactBox,output,waitBanner);
  const footer=elt('small','Version '+VERSION+' · ');footer.append(link('GitHub #205',ISSUE),' · Granskning och kopiering. Metria-byte endast med uttrycklig bekräftelse.');container.append(footer);
  const anchor=document.querySelector('#wikibase-itemtermsview,.wikibase-entityview-main,.wikibase-entityview,#mw-content-text')||document.body;
  anchor.prepend(container);
  const copied=(text)=>{GM_setClipboard(text,'text');status.textContent='Kopierat – granska innan du använder uppgiften.';};
  run.addEventListener('click',async()=>{
    run.disabled=true;output.replaceChildren();progress.value=0;
    try{
      status.textContent='1/5 · Hämtar Wikidata '+q;
      const e=(await getEntities([q]))[q];if(!e||e.missing)throw new Error('Wikidataobjekt saknas.');
      const id=idOf(e);progress.value=1;
      const url=BASE+'/rest/v3/omrade/'+id+'/G%C3%A4llande';
      status.textContent='2/5 · Hämtar Skyddad natur '+id;
      const nv=validateNV(await request(url),id), date=day(), title=sourceTitle(nv,id);progress.value=2;
      status.textContent='3/5 · Hämtar WFS-geometri';let wfs=null,warnings=[];
      try{wfs=parseWfs(await request(wfsUrl(id),'xml'),id,nv.skyddstyp);}catch(err){warnings.push('WFS: '+err.message);}
      progress.value=3;
      status.textContent='4/5 · Matchar kommuner och förvaltare (namnkandidater)';
      const municipalities=[];const counties=split(nv.lanAsText).map(norm);
      for(const name of split(nv.kommunerAsText)){
        try{municipalities.push({name,...await resolveName(name,'municipality',counties,qids(e,'P131'))});}catch(err){municipalities.push({name,id:null,label:err.message});warnings.push('Kommun: '+err.message);}
      }
      let operator=null;
      if(nv.forvaltare?.trim())try{operator=await resolveName(nv.forvaltare.trim(),'operator',[],qids(e,'P137'));}catch(err){operator={id:null,label:err.message};warnings.push('Förvaltare: '+err.message);}
      progress.value=4;
      const rows=rowsFor(e,nv,wfs,municipalities,operator);
      const normalized=normalizationInventory(e,nv,rows,date,title);
      for(const row of rows)if(row.action&&row.expected&&normalized.some(n=>!n.blocked&&n.p===row.p&&row.expected.matches(n.stmt.mainsnak)&&(row.p!=='P2046'||qPart(n.stmt,row.part||null)))){row.action=null;row.msg='Samordna NVR-källor (ersätt/avdubblettera i stället för att lägga till en ny).';}
      const head=elt('p',title+' · '+(nv.skyddstyp||'Okänd skyddstyp')+' · Hämtad '+date+' · WD-revision '+(e.lastrevid||'okänd')+' · ');head.append(link('Skyddad natur','https://skyddadnatur.naturvardsverket.se/sknat/?nvrid='+id),' · ',link('REST JSON',url),' · ',link('WFS',wfsUrl(id)));output.append(head);
      if(warnings.length)output.append(elt('p','Delvis resultat: '+warnings.join(' | ')));
      const locked=reviewOnly(e,nv);
      if(locked) output.append(elt('p','Endast granskning. Kontrollera P31 och skyddsformen i registret. QS och källbyten är avstängda.'));
      const source='P3613: '+id+'\nP813: '+date+'\nP1476 (sv): '+title;
      const b=elt('button','Kopiera källans tre fält');b.onclick=()=>copied(source);if(!locked)output.append(b,link('Öppna QuickStatements','https://quickstatements.toolforge.org/'));
      const table=elt('table'), tr=elt('tr');for(const h of ['Egenskap','Skyddad natur / förslag','Wikidata','Bedömning / åtgärd'])tr.append(elt('th',h));table.append(tr);
      const selected=[];
      const available=rows.filter(r=>r.action==='qs').length;
      const selector=elt('div');const count=elt('strong','');
      const selectAll=elt('button','Välj alla'), deselectAll=elt('button','Avmarkera alla');selector.append(count,selectAll,deselectAll);if(!locked)output.append(selector);
      const updateCount=()=>{count.textContent=selected.filter(v=>v.check.checked).length+' av '+available+' QS-förslag valda. ';selectAll.title='Väljer alla entydiga QS-förslag; namnkandidater måste granskas individuellt.';selectAll.disabled=!selected.some(v=>!v.r.candidate&&!v.check.checked);deselectAll.disabled=!selected.some(v=>v.check.checked);};
      for(const r of rows){
        const row=elt('tr',null,{class:r.status}), property=elt('td');property.append(link(r.p,WD+'/wiki/Property:'+r.p),' '+r.name);
        const nvCell=elt('td',r.raw), wdCell=elt('td',r.wd), msg=elt('td',r.msg);
        wdCell.append(elt('br'),link('Visa påståendet',WD+'/wiki/'+q+'#'+r.p));
        if(r.expected?.qs.match(/^Q\d+$/))nvCell.append(elt('br'),link(r.expected.display,WD+'/wiki/'+r.expected.qs));
        if(r.detail)msg.append(elt('small',r.detail));
        if(r.action==='manual'){const button=elt('button','Kopiera källa');button.onclick=()=>copied(source);msg.append(button);}
        if(r.action==='qs'){
          const check=elt('input',null,{type:'checkbox','aria-label':'Välj '+r.name});
          selected.push({check,r});
          const lbl=elt('label');lbl.append(check,r.candidate?' Jag har kontrollerat namnkandidaten':' Välj för QS');
          const line=qsLine(q,r,id,date,title), button=elt('button','Kopiera QS');
          button.disabled=!!r.candidate;check.onchange=()=>{if(r.candidate)button.disabled=!check.checked;updateCount();};
          selected[selected.length-1].button=button;
          button.onclick=()=>copied(line);msg.append(elt('br'),lbl,button);
        }
        row.append(property,nvCell,wdCell,msg);table.append(row);
      }
      selectAll.onclick=()=>{for(const v of selected)if(!v.r.candidate)v.check.checked=true;updateCount();};
      deselectAll.onclick=()=>{for(const v of selected){v.check.checked=false;if(v.r.candidate)v.button.disabled=true;}updateCount();};
      updateCount();output.append(table);
      if(locked){
        progress.value=5;
        status.textContent='Kontroll klar · endast granskning · '+rows.filter(r=>r.status==='diff').length+' avvikelser.';
        return;
      }
      const exportButton=elt('button','Kopiera valda QS-rader');
      const preview=elt('textarea',null,{readonly:'','aria-label':'Förhandsvisning av QuickStatements',placeholder:'Välj rader och klicka på kopiera.'});
      exportButton.onclick=()=>{const lines=selected.filter(v=>v.check.checked).map(v=>qsLine(q,v.r,id,date,title));preview.value=lines.join('\n');if(lines.length)copied(preview.value);else status.textContent='Ingen rad vald.';};
      output.append(exportButton,preview,elt('small','Gult: saknar värde · blått: saknar/komplettera källa · rött: avvikelse · grönt: match · grått: otillräckligt underlag · lila: kandidat. Granska QS innan import. Ingen källa föreslås för en okontrollerad avvikelse.'));
      const nsec=elt('section',null,{id:'nvr-wd-normalize'});
      nsec.append(elt('h3','Samordna NVR-källor · en aktuell referens'),elt('p','Identiska verifierade värden får en gemensam aktuell källa (P3613, dagens P813, samma P1476). Äldre NVR-källblock ersätts/avdubbletteras. Avvikande och okontrollerade värden behåller historiska datum; andra källor bevaras.'));
      const nopen=elt('button','Samordna NVR-källor ('+normalized.filter(r=>!r.blocked).length+')');selector.append(nopen);nopen.onclick=()=>nsec.scrollIntoView?.({behavior:'smooth',block:'start'});
      const nt=elt('table'),nh=elt('tr');for(const h of ['Välj','Påstående','NVR-källor idag','Ny gemensam källa','Bedömning'])nh.append(elt('th',h));nt.append(nh);
      const npicks=[];
      for(const r of normalized){
        const tr=elt('tr',null,{class:r.blocked?'unknown':r.match?.candidate?'candidate':'source'}), check=elt('input',null,{type:'checkbox','aria-label':'Samordna '+r.p+' '+showSnak(r.stmt.mainsnak)});check.disabled=!!r.blocked;
        const c=elt('td');c.append(check);npicks.push({r,check});const pcell=elt('td');pcell.append(link(r.p,WD+'/wiki/'+q+'#'+r.p),' · '+showSnak(r.stmt.mainsnak));
        const old=elt('td',r.mergeable.length+' NVR-block');old.append(elt('small',r.mergeable.map(ref=>(ref.snaks?.P813||[]).map(showSnak).join(', ')||'datum saknas').join(' · ')));
        const nxt=elt('td',r.blocked?'Ingen ändring':title+' · '+date);
        const msg=elt('td',r.blocked||((r.match?.candidate?'Bekräfta namnkandidaten själv. ':'Aktuellt registervärde matchar. ')+(r.exact.length?'Behåll dagens källa och ta bort dubletter.':'Ersätt äldre NVR-källa med dagens.')));
        if(r.archive)msg.append(elt('strong',' Arkivlänk och arkivdatum för Metria tas bort vid ersättning.'));
        if(r.protected.length)msg.append(elt('small',r.protected.length+' andra NVR-block med egen proveniens bevaras.'));
        tr.append(c,pcell,old,nxt,msg);nt.append(tr);
      }
      if(e.lastrevid)nsec.append(link('Version före bytet · '+e.lastrevid,WD+'/wiki/Special:PermanentLink/'+e.lastrevid),elt('p','Välj alla omfattar även äldre Metria-källor med matchande arkivlänk. Namnkandidater väljer du separat.'));
      const nall=elt('button','Välj alla verifierade NVR-källor'),nnone=elt('button','Avmarkera alla NVR-källor'),napply=elt('button','Samordna valda källor i Wikidata…');
      nall.disabled=!npicks.some(x=>!x.check.disabled&&bulkRenewable(x.r));napply.disabled=!npicks.some(x=>!x.check.disabled);
      nall.onclick=()=>{for(const x of npicks)if(!x.check.disabled&&bulkRenewable(x.r))x.check.checked=true;};nnone.onclick=()=>{for(const x of npicks)x.check.checked=false;};
      napply.onclick=async()=>{
        const chosen=npicks.filter(x=>x.check.checked&&!x.check.disabled).map(x=>x.r);
        if(!chosen.length){status.textContent='Välj källor att samordna.';return;}
        if(!window.confirm((chosen.some(r=>r.archive)?chosen.filter(r=>r.archive).length+' påståenden har äldre Metria-block vars arkivlänk och arkivdatum tas bort. ':'')+'Samordna NVR-källor på '+chosen.length+' aktuellt verifierade påståenden i '+q+'? Äldre registerkällor ersätts eller tas bort först när den nya verifierade källan finns. Detta ändrar Wikidata med ditt konto. Fortsätta?'))return;
        fallback.disabled=true;resetQS();napply.disabled=true;run.disabled=true;let done=0;const ns=elt('p','Kontrollerar revision…',{'aria-live':'polite'});nsec.append(ns);
        try{
          const read=async()=>{const result=await signedApi({action:'wbgetentities',ids:q,props:'info|labels|claims',languages:'sv|en'});return result.entities[q];};
          const token=(await signedApi({action:'query',meta:'tokens',type:'csrf'})).query?.tokens?.csrftoken;
          if(!token||token==='+\\')throw new Error('Inte inloggad i Wikidata.');
          const actual=await applyNormalization({initial:e,nv,compared:rows,date,title,rows:chosen,read,write:params=>signedApi({...params,token},true),onProgress:(n,t)=>{done=n;ns.textContent='Verifierade '+n+' av '+t+' påståenden.';}});
          ns.textContent=actual.length+' påståenden samordnade och verifierade. Kör om kontrollen för nya förslag.';
        }catch(err){ns.textContent='Stopp efter '+done+' verifierade påståenden: '+err.message+' Kontrollera historiken och kör om kontrollen.';}
        finally{run.disabled=false;}
      };
      const freshPreview=elt('textarea',null,{readonly:'','aria-label':'QS för aktuell registerkälla'});
      const freshMsg=elt('p','',{'aria-live':'polite'});
      const qsAdd=elt('button','1 · Kopiera nya källor'), qsRemove=elt('button','2 · Kopiera rensning till QS3');
      const clearRenew=()=>{freshPreview.value='';freshMsg.textContent='';};
      for(const b of [nall,nnone,napply])b.addEventListener('click',clearRenew);
      nt.addEventListener('change',clearRenew);
      async function exportRenew(mode){
        clearRenew();
        const choices=npicks.filter(x=>x.check.checked&&!x.check.disabled).map(x=>x.r);
        if(!choices.length){freshMsg.textContent='Markera påståenden i tabellen.';return;}
        if(mode==='remove'&&!window.confirm('Kopiera kommandon som vid körning tar bort hela gamla Metria-block inklusive arkivuppgifter?'))return;
        qsAdd.disabled=qsRemove.disabled=napply.disabled=nall.disabled=nnone.disabled=true;
        npicks.forEach(x=>x.check.disabled=true);
        try{
          const fresh=(await getEntities([q]))[q];
          if(!fresh?.lastrevid||fresh.lastrevid!==e.lastrevid||fresh.id!==q)throw Error('Kör om kontrollen. Revisionen har ändrats.');
          const inventory=normalizationInventory(fresh,nv,rows,date,title), lines=[],skip=[];
          for(const old of choices){
            const r=inventory.find(x=>x.stmt.id===old.stmt.id&&!x.blocked);
            if(!r)throw Error('Underlaget ändrat. Kör om kontrollen.');
            try{lines.push(renewLine(fresh,r,mode));}catch(err){skip.push(r.p+' '+showSnak(r.stmt.mainsnak)+' – '+err.message);}
          }
          freshPreview.value=lines.join('\n');
          if(lines.length)copied(freshPreview.value);
          freshMsg.textContent=lines.length+' kommandon kopierade. '+skip.join(' ');
        }catch(err){freshMsg.textContent='Ingen export. '+err.message;}
        finally{qsAdd.disabled=qsRemove.disabled=napply.disabled=false;npicks.forEach(x=>x.check.disabled=!!x.r.blocked);nnone.disabled=false;nall.disabled=!npicks.some(x=>!x.check.disabled&&bulkRenewable(x.r));}
      }
      qsAdd.onclick=()=>exportRenew('add');qsRemove.onclick=()=>exportRenew('remove');
      nnone.disabled=!npicks.some(x=>!x.check.disabled);
      nsec.append(nall,nnone,nt,napply,elt('h4','Alternativ via QuickStatements – ersätt med dagens källa'),elt('p','Välj verifierade rader. Kör steg 1 i QS och gör en ny NVR-kontroll. Om dagens källa redan finns, gå direkt till steg 2. Granska före import. QS3 tar bort hela Metria-blocket inklusive arkivuppgifter. Använd direktbytet för arealer.'),qsAdd,link('QuickStatements V1','https://quickstatements.toolforge.org/'),qsRemove,link('QuickStatements 3.0',QS3),freshMsg,freshPreview);output.append(nsec);
      const cleanup=elt('section',null,{id:'nvr-wd-cleanup'});
      const inventory=referenceInventory(e), checkOld=elt('button','Kontrollera gamla källor ('+inventory.length+' URL-förekomster)');
      const cleanStatus=elt('p','Kontrollerar värdnamn via två DNS-resolvrar. Ingen HTTP-kontroll av själva webbsidan.',{'aria-live':'polite'});
      const cleanOutput=elt('div');
      selector.append(checkOld); cleanup.append(elt('h3','Städa bort gamla referenser'),cleanStatus,cleanOutput);output.append(cleanup);
      checkOld.disabled=!inventory.length;
      checkOld.onclick=async()=>{
        checkOld.disabled=true;run.disabled=true;cleanOutput.replaceChildren();cleanup.scrollIntoView?.({behavior:'smooth',block:'start'});
        const domains=[...new Set(inventory.map(r=>r.host).filter(Boolean))], results=new Map();
        for(const [i,host] of domains.entries()){
          cleanStatus.textContent='DNS-kontroll '+(i+1)+'/'+domains.length+' · '+host;
          results.set(host,await checkDomain(host));
        }
        const all=inventory.map(r=>({...r,verdict:results.get(r.host)||{state:'unknown',text:'Ingen offentlig domän'}}));
        const rt=elt('table'), hr=elt('tr');
        for(const h of ['Påstående','Källans URL (P854)','DNS-resultat','Borttagningsförslag (QS3)'])hr.append(elt('th',h));rt.append(hr);
        const picks=[],reviewed=new Set();
        const survivorBox=elt('div');survivorBox.append(elt('h4','Granska kvarvarande källor för påståendet'));
        const seen=new Set();
        for(const r of all.filter(x=>x.verdict.state==='dead')) for(const ref of r.stmt.references||[]){
          const key=reviewKey(r.stmt,ref);if(seen.has(key)||all.some(a=>a.stmt.id===r.stmt.id&&a.ref.hash===ref.hash&&a.verdict.state==='dead'))continue;seen.add(key);
          const c=elt('input',null,{type:'checkbox'}),l=elt('label');c.onchange=()=>{if(c.checked)reviewed.add(key);else reviewed.delete(key);};
          l.append(c,' Jag har granskat att denna källa stöder '+r.p+' '+showSnak(r.stmt.mainsnak)+' · '+Object.entries(ref.snaks).map(([p,ss])=>p+' '+ss.map(showSnak).join(', ')).join(' · '));survivorBox.append(l,elt('br'));
        }
        for(const r of all){
          const tr=elt('tr',null,{class:r.verdict.state==='dead'?'diff':r.verdict.state==='exists'?'candidate':'unknown'}), pc=elt('td');
          pc.append(link(r.p,WD+'/wiki/'+q+'#'+r.p),' · '+showSnak(r.stmt.mainsnak));
          const ref=elt('td');
          if(r.host)ref.append(link(r.url,r.url));else ref.textContent=r.url;
          ref.append(elt('small','Referens: '+(r.ref.hash||'okänd')+' · '+Object.keys(r.ref.snaks||{}).join(', ')));
          const state=elt('td',r.verdict.text), act=elt('td');
          if(r.blocked)act.textContent=r.blocked;
          else if(r.verdict.state!=='dead')act.textContent='Inget automatiskt borttagningsförslag.';
          else {
            const save=elt('input',null,{type:'checkbox','aria-label':'Välj borttagning av '+r.url+' från '+r.p}), lbl=elt('label');lbl.append(save,' Granskad, föreslå borttagning');
            if(!(r.stmt.references||[]).some(ref=>ref.hash!==r.ref.hash&&!all.some(x=>x.stmt.id===r.stmt.id&&x.ref.hash===ref.hash&&x.verdict.state==='dead'))){save.disabled=true;act.append(elt('small','En annan verifierad källa måste finnas först. Lägg till ersättningskälla, kör om kontrollen.'));}
            picks.push({check:save,r});act.append(lbl);
          }
          tr.append(pc,ref,state,act);rt.append(tr);
        }
        const markDead=elt('button','Välj alla möjliga döda källor'),clearDead=elt('button','Avmarkera alla källor');
        markDead.disabled=!picks.some(x=>!x.check.disabled);markDead.onclick=()=>{for(const v of picks)if(!v.check.disabled)v.check.checked=true;};clearDead.onclick=()=>{for(const v of picks)v.check.checked=false;};
        const remove=elt('button','Ta bort valda källor – kopiera QS3'), preview=elt('textarea',null,{readonly:'','aria-label':'Förhandsvisning borttagning av källor',placeholder:'Inga källor valda. Inga ändringar görs här.'});
        remove.onclick=async()=>{
          const chosen=picks.filter(v=>v.check.checked&&!v.check.disabled).map(v=>v.r);
          preview.value='';
          if(!chosen.length){cleanStatus.textContent='Ingen källa vald.';return;}
          if(!selectionSafe(chosen,all,reviewed)){cleanStatus.textContent='Stopp: granska och bekräfta minst en kvarvarande källa per påstående.';return;}
          // Re-fetch full entity before producing commands. Do not generate stale deletions.
          remove.disabled=true;
          try {
            const fresh=(await getEntities([q]))[q];
            const current=referenceInventory(fresh), confirmed=[];
            for(const r of chosen) {
              const f=current.find(c=>c.stmt.id===r.stmt.id&&c.ref.hash===r.ref.hash&&c.url===r.url&&c.main===r.main);
              if(!f||f.blocked)throw new Error('Påståendet eller källan har ändrats. Kör om kontrollen.');
              confirmed.push({...f,verdict:r.verdict});
            }
            const now=current.map(c=>({...c,verdict:results.get(c.host)}));
            if(!selectionSafe(confirmed,now,reviewed))throw new Error('Källor har ändrats. Kör om kontrollen.');
            preview.value=confirmed.map(r=>removalLine(fresh,r,r.verdict)).join('\n');
            copied(preview.value);
            cleanStatus.textContent=confirmed.length+' QS3-kommandon kopierade. Ingen källa borttagen ännu. Granska i QS3 V1.';
          } catch(err){cleanStatus.textContent='Stopp: '+err.message;}
          finally{remove.disabled=false;}
        };
        cleanOutput.append(markDead,clearDead,rt,survivorBox,remove,link('Öppna QuickStatements 3.0 (V1)',QS3),preview,elt('small','REMOVE_REF_BLOCK tar bort enbart det valda referensblocket. Skyddar arkivlänkar, andra källidentifierare, föråldrade och tvetydiga påståenden. Tillfälliga DNS-fel är inte bevis på länkröta. Granska alltid kommandona; ersätt enda källan före borttagning.'));
        cleanStatus.textContent='Kontrollerade '+domains.length+' domäner · '+all.filter(r=>r.verdict.state==='dead').length+' URL-förekomster med dubbel NXDOMAIN. Välj endast granskade källor.';
        checkOld.disabled=false;run.disabled=false;
      };
      const migrations=migrationInventory(e,nv);
      const mig=elt('section',null,{id:'nvr-wd-migration'});
      mig.append(elt('h3','Byt gammal Metria-källa till NVR-ID'),elt('p','Migrering av källans adress, inte ny verifiering av historiska påståenden. P248, P577, P813, arkivlänkar och alla andra källfält behålls. Dagens data jämförs separat ovan.'));
      const openMig=elt('button','Metria → P3613 ('+migrations.length+')');selector.append(openMig);openMig.onclick=()=>mig.scrollIntoView?.({behavior:'smooth',block:'start'});openMig.disabled=!migrations.length;
      const mt=elt('table'),mh=elt('tr');for(const h of ['Välj','Påstående','Gammal P854','Ny P3613 / bevarad proveniens','Bedömning'])mh.append(elt('th',h));mt.append(mh);
      const msel=[];
      for(const r of migrations){
        const tr=elt('tr',null,{class:r.blocked?'unknown':'candidate'}), check=elt('input',null,{type:'checkbox','aria-label':'Migrera '+r.p+' '+showSnak(r.stmt.mainsnak)});check.disabled=!!r.blocked;msel.push({r,check});
        const cell=elt('td');cell.append(check);const claim=elt('td');claim.append(link(r.p,WD+'/wiki/'+q+'#'+r.p),' · '+showSnak(r.stmt.mainsnak));
        const old=elt('td',r.legacy.join('\n')), next=elt('td');next.append(link(r.id,'https://skyddadnatur.naturvardsverket.se/sknat/?nvrid='+r.id),elt('small',Object.entries(r.snaks).filter(([p])=>p!=='P3613').map(([p,ss])=>p+' '+ss.map(showSnak).join(', ')).join(' · ')));
        tr.append(cell,claim,old,next,elt('td',r.blocked||'Samma NVR-ID · byt endast adressfältet'));mt.append(tr);
      }
      const mall=elt('button','Välj alla migreringar'),mnone=elt('button','Avmarkera alla migreringar'),plan=elt('button','Kopiera exakt migreringsplan (JSON)'),mpreview=elt('textarea',null,{readonly:'','aria-label':'Migreringsplan JSON',placeholder:'Välj referenser. Kopiera planen; inga ändringar görs förrän du bekräftar Utför.'});
      mall.disabled=!msel.some(x=>!x.check.disabled);mall.onclick=()=>{for(const x of msel)if(!x.check.disabled)x.check.checked=true;};mnone.onclick=()=>{for(const x of msel)x.check.checked=false;};plan.disabled=mall.disabled;
      plan.onclick=async()=>{
        mpreview.value='';const rows=msel.filter(x=>x.check.checked&&!x.check.disabled).map(x=>x.r);
        if(!rows.length){status.textContent='Ingen migrering vald.';return;}
        plan.disabled=true;
        try{
          const fresh=(await getEntities([q]))[q], candidates=migrationInventory(fresh,nv);
          if(fresh.lastrevid!==e.lastrevid)throw new Error('Wikidata har ändrats. Kör om kontrollen.');
          const exact=rows.map(r=>{const hit=candidates.find(c=>c.stmt.id===r.stmt.id&&c.ref.hash===r.ref.hash&&!c.blocked&&canon(c.snaks)===canon(r.snaks));if(!hit)throw new Error('Referensen har ändrats. Kör om kontrollen.');return hit;});
          mpreview.value=JSON.stringify({qid:q,revision:fresh.lastrevid,nvrid:id,information:'Plan, inte utförd redigering. Varje wbsetreference byter exakt ett referensblock; baserevid måste uppdateras efter varje ändring.',changes:exact.map(r=>({oldUrls:r.legacy,api:migrationPlan(r,fresh)}))},null,2);
          copied(mpreview.value);
        }catch(err){status.textContent='Stopp: '+err.message;}finally{plan.disabled=false;}
      };
      const fallback=elt('button','Plan B · Steg 1 – Kopiera valda källor till QuickStatements');
      const qsPreview=elt('textarea',null,{readonly:'','aria-label':'Plan B – nya källor i QuickStatements'});
      const report=elt('p','',{'aria-live':'polite'});
      const resetQS=()=>{qsPreview.value='';report.textContent='';};
      mt.addEventListener('change',resetQS);
      for(const b of [mall,mnone])b.addEventListener('click',resetQS);
      fallback.disabled=mall.disabled;
      fallback.onclick=()=>{
        resetQS();
        const lines=new Set(),skips=[];
        for(const {check,r} of msel)if(check.checked&&!check.disabled){
          try{lines.add(fallbackLine(e,r));}catch(err){skips.push(r.p+' – '+err.message);}
        }
        qsPreview.value=[...lines].join('\n');
        if(lines.size)copied(qsPreview.value);
        report.textContent=(lines.size?lines.size+' QS-rader kopierade. Granska innan körning.':skips.length?'Inget kopierat.':'Välj minst en källa.')+' '+skips.join(' ');
      };
      const apply=elt('button','Utför valda byten i Wikidata…');apply.disabled=mall.disabled;
      apply.onclick=async()=>{
        const rows=msel.filter(x=>x.check.checked&&!x.check.disabled).map(x=>x.r);
        if(!rows.length){status.textContent='Ingen migrering vald.';return;}
        if(!window.confirm('Byt P854 till P3613 '+id+' i '+rows.length+' valda referensblock på '+q+'? Detta ändrar Wikidata med ditt inloggade konto. Alla andra källfält och påståenden ska vara oförändrade. Fortsätta?'))return;
        fallback.disabled=true;resetQS();apply.disabled=true;plan.disabled=true;run.disabled=true;
        const ms=elt('p','Kontrollerar inloggning och revision…',{'aria-live':'polite'});mig.append(ms);
        let verified=0,stage='before';
        try{
          const read=async()=>{const data=await signedApi({action:'wbgetentities',ids:q,props:'info|labels|claims',languages:'sv|en'});return data.entities[q];};
          const token=(await signedApi({action:'query',meta:'tokens',type:'csrf'})).query?.tokens?.csrftoken;
          if(!token||token==='+\\')throw new Error('Inte inloggad i Wikidata.');
          const done=await applySelectedMigrations({initial:e,nv,rows,read,write:async params=>{
            stage='write';
            const response=await signedApi({...params,token},true);
            stage='verify';
            return response;
          },onProgress:(n,total)=>{stage='before';verified=n;ms.textContent='Verifierade '+n+' av '+total+' byten.';}});
          ms.textContent=done.length+' byten verifierade på Wikidata. Kör om kontrollen för nya förslag.';
        }catch(err){
          if(!verified&&err.code==='maxlag'&&stage!=='verify')fallback.disabled=mall.disabled;
          ms.textContent=migrationStop(err,verified,stage)+' ';
          ms.append(elt('a','Visa historik för '+q+' ↗',{href:WD+'/w/index.php?title='+encodeURIComponent(q)+'&action=history',target:'_blank',rel:'noopener noreferrer'}));
        }
        finally{run.disabled=false;/* Require a fresh scan before any more edits. */}
      };
      const cleanupBox=elt('section');
      cleanupBox.append(elt('h4','Plan B · Steg 2 – Rensa ersatta Metria-källor'));
      const pairs=duplicateSources(e,nv);
      cleanupBox.append(elt('p',pairs.length?'Markera bara gamla källor som ska tas bort. Alla andra källfält matchar den nya P3613-källan. QS3 tar bort hela det gamla blocket. Granska direkt före körning.':'Inga entydiga dubbletter. Kör om NVR-kontrollen efter att steg 1 är klart.'));
      if(pairs.length){
        const preview=elt('textarea',null,{readonly:'','aria-label':'QS3 – borttagning av gamla Metria-källor'});
        const msg=elt('p','',{'aria-live':'polite'});
        const picks=pairs.map(pair=>{
          const box=elt('input',null,{type:'checkbox'}),label=elt('label');
          label.append(box,' '+pair.p+' '+pair.main+' · Ta bort '+pair.url+' · Behåll P3613 '+pair.id);
          box.onchange=()=>{preview.value='';msg.textContent='';};
          cleanupBox.append(label,elt('br'));return {pair,box};
        });
        const exportOld=elt('button','Kontrollera igen och kopiera borttagning till QS3');
        exportOld.onclick=async()=>{
          preview.value='';
          const chosen=picks.filter(x=>x.box.checked).map(x=>x.pair);
          if(!chosen.length){msg.textContent='Markera en gammal källa först.';return;}
          exportOld.disabled=true;for(const x of picks)x.box.disabled=true;
          msg.textContent='Kontrollerar båda källorna mot Wikidata…';
          try{
            const fresh=(await signedApi({action:'wbgetentities',ids:q,props:'info|claims'})).entities[q];
            const lines=cleanupCommands(e,fresh,nv,chosen);
            preview.value=lines;copied(lines);
            msg.textContent=chosen.length+' kommandon kopierade. Ingen källa borttagen ännu. Kör i QS3 V1 efter granskning.';
          }catch(err){msg.textContent='Inget kopierat. '+err.message;}
          finally{exportOld.disabled=false;for(const x of picks)x.box.disabled=false;}
        };
        cleanupBox.append(exportOld,link('Öppna QuickStatements 3.0 (V1)',QS3),msg,preview);
      }
      mig.append(elt('p','Vill du ta bort gamla källor och lägga till dagens?'),Object.assign(elt('button','Samordna NVR-källor ↑'),{onclick:nopen.onclick}),mall,mnone,mt,fallback,link('Öppna QuickStatements (V1)','https://quickstatements.toolforge.org/'),elt('p','För att ersätta äldre källor inklusive Metria-arkiv, välj Samordna NVR-källor ovan. Plan B här lägger till en separat källa med P3613. Den gamla P854 ligger kvar. Granska påståendet före import och kontrollera båda källorna efteråt. Kör inte båda metoderna på samma urval.'),report,qsPreview,cleanupBox,plan,mpreview,apply,elt('small','QuickStatements kan inte entydigt ändra en referens via dess hash och samtidigt bevara alla historiska metadata. JSON-planen är granskningsbar; den separata Utför-knappen använder exakt wbsetreference efter din bekräftelse och verifierar varje sparad ändring. Ingen redigering sker vid vanlig kontroll.'));output.append(mig);
      progress.value=5;status.textContent='Kontroll klar: '+rows.length+' rader. '+rows.filter(r=>r.status==='missing').length+' saknade värden, '+rows.filter(r=>r.status==='source').length+' källförslag, '+rows.filter(r=>r.status==='diff').length+' avvikelser.'+(warnings.length?' Delvis resultat.':'');
    }catch(err){status.textContent='Kontrollen avbröts: '+err.message;output.replaceChildren();}finally{run.disabled=false;}
  });
})();
