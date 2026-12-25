// ==UserScript==
// @name         Wikidata · Skyddad natur – värden och källor
// @namespace    https://github.com/salgo60/Naturreservat-Sverige
// @version      1.1.0
// @description  Jämför Wikidata mot Naturvårdsregistret via P3613. Endast granskning och kopierbara förslag.
// @match        https://www.wikidata.org/wiki/Q*
// @match        https://www.wikidata.org/w/index.php*
// @grant        GM_xmlhttpRequest
// @grant        GM_setClipboard
// @connect      geodata.naturvardsverket.se
// @connect      www.wikidata.org
// @connect      dns.google
// @connect      cloudflare-dns.com
// @homepageURL  https://github.com/salgo60/Naturreservat-Sverige/issues/205
// @supportURL   https://github.com/salgo60/Naturreservat-Sverige/issues/205
// @downloadURL  https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/Tampermonkey/Wikidata-Skyddad-natur-1.1.0.user.js
// @run-at       document-idle
// ==/UserScript==
(() => {
  'use strict';
  const VERSION = '1.1.0', ISSUE = 'https://github.com/salgo60/Naturreservat-Sverige/issues/205';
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
  function validateNV(nv,id) {
    if (!nv || Array.isArray(nv) || String(nv.id)!==id || nv.beslutsstatus!=='Gällande') throw new Error('REST-svaret är inte en entydig gällande registerpost med samma NVR-ID.');
    if (nv.skyddstyp!=='Naturreservat') throw new Error('Version 1.1.0 gäller gällande naturreservat. Annan skyddsform kräver separat modell.');
    return nv;
  }
  function sourceState(s,id) {
    const refs=s.references||[];
    const same=refs.filter(r=>(r.snaks?.P3613||[]).some(k=>value(k)===id));
    // Legacy titel utan bindestreck är fortfarande en användbar källa, och dupliceras inte.
    const complete=same.some(r=>(r.snaks.P813||[]).some(k=>value(k)?.precision>=11 && value(k)?.time) &&
      (r.snaks.P1476||[]).some(k=>value(k)?.language==='sv' && value(k)?.text?.trim()));
    return complete?'complete':same.length?'partial':'none';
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
  function request(url,kind='json',accept=null) {
    return new Promise((resolve,reject)=>GM_xmlhttpRequest({method:'GET',url,timeout:25000,anonymous:true,
      headers:{Accept:accept||(kind==='json'?'application/json':'application/xml')},onload:r=>{
        if(r.status!==200) return reject(new Error('HTTP '+r.status+' för '+new URL(url).pathname+(r.status===429?' – avvakta, ingen omstart.':'')));
        try{resolve(kind==='json'?JSON.parse(r.responseText):r.responseText)}catch{reject(new Error('Ogiltigt svar från '+new URL(url).hostname));}
      },onerror:()=>reject(new Error('Nätverksfel: '+new URL(url).hostname)),ontimeout:()=>reject(new Error('Timeout: '+new URL(url).hostname))}));
  }
  const api = params => request(WD+'/w/api.php?'+new URLSearchParams({format:'json',maxlag:5,uselang:'sv',...params})).then(x=>{if(x.error) throw new Error(x.error.code);return x;});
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
  function parseWfs(text,id) {
    const doc=new DOMParser().parseFromString(text,'application/xml');
    const features=[...doc.getElementsByTagNameNS(NS,'SkyddadeOmraden')], fld=(el,k)=>el.getElementsByTagNameNS(NS,k)[0]?.textContent?.trim();
    if(doc.querySelector('parsererror')||features.length!==1||fld(features[0],'NVRID')!==id||fld(features[0],'BESLUTSSTATUS')!=='Gällande'||fld(features[0],'SKYDDSTYP')!=='Naturreservat') throw new Error('WFS: ingen entydig giltig yta.');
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
    rows.push(compare(e,'P31',expectedItem('Q179049'),nv.skyddstyp));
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
    return rows;
  }
  // QS3's REMOVE_REF_BLOCK identifies the statement via property and value,
  // and a reference block by a reference property and value. Never use -Q... (removes statement).
  const QS3='https://iw.toolforge.org/';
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
  function selectionSafe(selected,all) {
    // At least one reference must remain. Check all selected blocks together,
    // not only the count per row. A sole dead source requires adding a new verified source first.
    const groups=new Map();
    for(const r of selected){const k=r.stmt.id;if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r);}
    return [...groups.values()].every(group=>{
      const hashes=new Set(group.map(r=>r.ref.hash));
      return !!group[0].stmt.id && group.every(r=>!!r.ref.hash) &&
        (group[0].stmt.references||[]).some(ref=>!hashes.has(ref.hash)&&!all.some(r=>r.ref.hash===ref.hash&&r.stmt.id===group[0].stmt.id&&r.verdict?.state==='dead'));
    });
  }
  // Core exported only for local tests; browser userscript never writes to the sources.
  if(typeof module!=='undefined'&&module.exports){module.exports={idOf,validateNV,sourceTitle,sourceState,compare,rowsFor,qsLine,day,pointInside,ha,publicHost,qsMain,referenceInventory,dnsVerdict,removalLine,selectionSafe};return;}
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
  const run=elt('button','Kontrollera NVR-ID'), progress=elt('progress',null,{max:'5',value:'0'}), status=elt('div','Ingen kontroll gjord.',{'aria-live':'polite'}), output=elt('div');
  container.append(run,progress,status,output);
  const footer=elt('small','Version '+VERSION+' · ');footer.append(link('GitHub #205',ISSUE),' · Läsning och kopiering, inga automatiska redigeringar.');container.append(footer);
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
      try{wfs=parseWfs(await request(wfsUrl(id),'xml'),id);}catch(err){warnings.push('WFS: '+err.message);}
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
      const head=elt('p',title+' · Hämtad '+date+' · WD-revision '+(e.lastrevid||'okänd')+' · ');head.append(link('Skyddad natur','https://skyddadnatur.naturvardsverket.se/sknat/?nvrid='+id),' · ',link('REST JSON',url),' · ',link('WFS',wfsUrl(id)));output.append(head);
      if(warnings.length)output.append(elt('p','Delvis resultat: '+warnings.join(' | ')));
      const source='P3613: '+id+'\nP813: '+date+'\nP1476 (sv): '+title;
      const b=elt('button','Kopiera källans tre fält');b.onclick=()=>copied(source);output.append(b,link('Öppna QuickStatements','https://quickstatements.toolforge.org/'));
      const table=elt('table'), tr=elt('tr');for(const h of ['Egenskap','Skyddad natur / förslag','Wikidata','Bedömning / åtgärd'])tr.append(elt('th',h));table.append(tr);
      const selected=[];
      const available=rows.filter(r=>r.action==='qs').length;
      const selector=elt('div');const count=elt('strong','');
      const selectAll=elt('button','Välj alla'), deselectAll=elt('button','Avmarkera alla');selector.append(count,selectAll,deselectAll);output.append(selector);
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
      const exportButton=elt('button','Kopiera valda QS-rader');
      const preview=elt('textarea',null,{readonly:'','aria-label':'Förhandsvisning av QuickStatements',placeholder:'Välj rader och klicka på kopiera.'});
      exportButton.onclick=()=>{const lines=selected.filter(v=>v.check.checked).map(v=>qsLine(q,v.r,id,date,title));preview.value=lines.join('\n');if(lines.length)copied(preview.value);else status.textContent='Ingen rad vald.';};
      output.append(exportButton,preview,elt('small','Gult: saknar värde · blått: saknar/komplettera källa · rött: avvikelse · grönt: match · grått: otillräckligt underlag · lila: kandidat. Granska QS innan import. Ingen källa föreslås för en okontrollerad avvikelse.'));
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
        const picks=[];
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
            if(!selectionSafe([r],all)){save.disabled=true;act.append(elt('small','En annan källa måste finnas först. Lägg till verifierad ersättningskälla, kör om kontrollen.'));}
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
          if(!selectionSafe(chosen,all)){cleanStatus.textContent='Stopp: minst ett påstående skulle förlora sin sista källa som inte konstaterats död.';return;}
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
            if(!selectionSafe(confirmed,now))throw new Error('Källor har ändrats. Kör om kontrollen.');
            preview.value=confirmed.map(r=>removalLine(fresh,r,r.verdict)).join('\n');
            copied(preview.value);
            cleanStatus.textContent=confirmed.length+' QS3-kommandon kopierade. Ingen källa borttagen ännu. Granska i QS3 V1.';
          } catch(err){cleanStatus.textContent='Stopp: '+err.message;}
          finally{remove.disabled=false;}
        };
        cleanOutput.append(markDead,clearDead,rt,remove,link('Öppna QuickStatements 3.0 (V1)',QS3),preview,elt('small','REMOVE_REF_BLOCK tar bort enbart det valda referensblocket. Skyddar arkivlänkar, andra källidentifierare, föråldrade och tvetydiga påståenden. Tillfälliga DNS-fel är inte bevis på länkröta. Granska alltid kommandona; ersätt enda källan före borttagning.'));
        cleanStatus.textContent='Kontrollerade '+domains.length+' domäner · '+all.filter(r=>r.verdict.state==='dead').length+' URL-förekomster med dubbel NXDOMAIN. Välj endast granskade källor.';
        checkOld.disabled=false;run.disabled=false;
      };
      progress.value=5;status.textContent='Kontroll klar: '+rows.length+' rader. '+rows.filter(r=>r.status==='missing').length+' saknade värden, '+rows.filter(r=>r.status==='source').length+' källförslag, '+rows.filter(r=>r.status==='diff').length+' avvikelser.'+(warnings.length?' Delvis resultat.':'');
    }catch(err){status.textContent='Kontrollen avbröts: '+err.message;output.replaceChildren();}finally{run.disabled=false;}
  });
})();
