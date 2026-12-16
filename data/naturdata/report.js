'use strict';
const $=id=>document.getElementById(id), osm=location.pathname.endsWith('osm.html');
document.body.classList.toggle('osm',osm);
$(osm?'osm':'wiki').setAttribute('aria-current','page');
document.title=$('title').textContent=osm?'Granska områden i OpenStreetMap':'Granska Wikipedia och Wikidata';
$('intro').textContent=osm?'Hitta avvikelser i taggar och länkar. Välj område på kartan eller öppna objektet i iD.':'Jämför artiklar och Wikidata med Naturvårdsregistret. Öppna en artikel, kontrollera källan och följ länkarna mellan objekten.';
const labels={
 saknar_ref_NVRID:'OSM saknar träff på ref:NVRID',bakåtlänk_utanför_urval:'OSM-länk utanför urvalet',
 saknar_OSM_wikidata:'OSM saknar wikidata-tagg',äldre_lst_revision:'LST-revision minst 10 år',
 granska_bakåtlänk:'Kontrollera OSM-bakåtlänk',flera_OSM:'Flera OSM-kandidater',
 saknar_P402_P10689:'Wikidata saknar OSM-länk',granska_skyddstyp:'Avvikande skyddsform',
 granska_QID:'Kontrollera Wikidata-ID',granska_NVRID:'Kontrollera NVRID',
 saknar_P3613:'Ingen träff på P3613',flera_QID:'Flera Wikidataobjekt',flera_NVRID:'Flera NVRID på samma QID'
};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const a=(url,label)=>'<a target="_blank" rel="noopener" href="'+esc(url)+'">'+esc(label)+' ↗</a>';
const wp='https://sv.wikipedia.org/', os='https://www.openstreetmap.org/', wd='https://www.wikidata.org/wiki/';
const nvr=id=>'https://skyddadnatur.naturvardsverket.se/sknat/?nvrid='+id;
const wikiUrl=t=>wp+'wiki/'+encodeURIComponent(t.replaceAll(' ','_'));
const num=n=>n.toLocaleString('sv-SE'), split=s=>(s||'').split(/[,;|]/).map(s=>s.trim()).filter(Boolean);
const cmp=new Intl.Collator('sv').compare;
const fields=['search','county','town','type','article','mode','sort'];
const url=new URLSearchParams(location.search);
let all=[],filtered=[],page=1,keys=[],map,layer,shown=[],points=[];
function choices(id,items,selected){
 const node=$(id);
 node.replaceChildren(new Option('Alla',''),...[...new Set(items)].sort(cmp).map(x=>new Option(x,x)));
 node.value=selected||''; if(node.selectedIndex<0)node.selectedIndex=0;
}
function towns(v){
 choices('town',all.filter(r=>!$('county').value||r.counties.includes($('county').value)).flatMap(r=>r.towns),v);
}
function getFlags(){return [...$('flags').querySelectorAll('input:checked')].map(e=>e.value)}
function sync(){
 const q=new URLSearchParams();
 for(const id of fields)if($(id).value && $(id).value!==({mode:'issues',sort:'issues'}[id]||''))q.set(id,$(id).value);
 getFlags().forEach(k=>q.append('flag',k));
 if($('every').checked)q.set('every','1');
 const suffix=q.size?'?'+q:'';
 history.replaceState(null,'',location.pathname+suffix);
 $('wiki').href='./'+suffix;$('osm').href='osm.html'+suffix;
}
function render(){
 const val=id=>$(id).value, search=val('search').trim().toLowerCase().split(/\s+/), flags=getFlags();
 const subset=all.filter(r=>(!val('county')||r.counties.includes(val('county'))) &&
  (!val('town')||r.towns.includes(val('town'))) && (!val('type')||r.nv[0]===val('type')) &&
  (!val('article')||r.article===val('article')) && search.every(word=>r.text.includes(word)));
 const counts={};
 subset.forEach(r=>r.flags.forEach(k=>counts[k]=(counts[k]||0)+1));
 keys.forEach((k,i)=>$('f'+i).textContent=num(counts[k]||0));
 $('selected').textContent=flags.length?'· '+flags.length+' valda':'';
 filtered=subset.filter(r=>flags.length?flags[$('every').checked?'every':'some'](k=>r.flags.includes(k)):
  val('mode')==='all'||(val('mode')==='clean'?!r.flags.length:r.flags.length));
 filtered.sort((a,b)=>val('sort')==='id'?a.id-b.id:(val('sort')==='issues'?(b.flags.length-a.flags.length):0)||cmp(a.name,b.name));
 $('count').textContent=num(filtered.length)+' av '+num(all.length)+' områden';
 $('csv').disabled=!filtered.length;
 const stat=(n,label)=>'<div><b>'+num(n)+'</b>'+label+'</div>';
 $('stats').innerHTML=stat(filtered.length,'I urvalet')+stat(filtered.filter(r=>r.flags.length).length,'Med anmärkning')+
 (osm?stat(filtered.filter(r=>r.flags.includes('saknar_ref_NVRID')).length,'Utan ref:NVRID-träff')+stat(filtered.filter(r=>r.flags.includes('äldre_lst_revision')).length,'Äldre LST-revision'):
 stat(filtered.filter(r=>r.article==='yes').length,'Med svensk artikel')+stat(filtered.filter(r=>!r.qs.length).length,'Utan P3613-träff'));
 page=1;sync();list();if(map)draw();
}
function osmLinks(path){
 if(!/^(relation|way|node)\/\d+$/.test(path))return esc(path);
 return a(os+path,path)+a(os+path+'/history','Historik')+a(os+'edit?editor=id&'+path.replace('/','='),'iD');
}
function card(r){
 const locationText=[r.pos[3],r.pos[2]].filter(Boolean).join(' · ');
 const identity='<div><h2>'+esc(r.name)+'</h2>'+esc(locationText)+'<br>'+a(nvr(r.id),'NVRID '+r.id)+(['2002586','2001952'].includes(r.id)?a('hokensas/','Beslut och proveniens'):'')+
 '<div class="small">'+(r.nv[0]==='NR'?'Naturreservat':'Naturvårdsområde')+' · '+(r.nv[2]>0?num(r.nv[2])+' ha':'Areal okänd')+'</div></div>';
 const wiki=r.qs.map(q=>a(wd+q+'?uselang=sv',q)+a(wd+q+'#P3613','P3613')).join(' ');
 const articles=r.titles.map(t=>a(wikiUrl(t),t)).join(' ')||a(wp+'w/index.php?search='+encodeURIComponent(r.name),'Sök på Wikipedia');
 const paths=[...new Set([...Object.keys(r.osm),...Object.values(r.wd).flatMap(x=>x[0])])];
 const links=paths.map(p=>'<div>'+osmLinks(p)+(r.osm[p]?'':' (via WD)')+'</div>').join('');
 const loc=r.pos.length?a(os+'?mlat='+r.pos[0]+'&mlon='+r.pos[1]+'#map=14/'+r.pos[0]+'/'+r.pos[1],'OSM-karta'):'';
 const focus=osm&&map&&r.pos.length?'<button data-focus="'+r.id+'">Visa på kartan</button>':'';
 const actions='<div>'+(osm?links+loc+focus+'<br>'+wiki+articles:articles+'<br>'+wiki+links+loc)+'</div>';
 const flags='<div>'+r.flags.map(k=>'<span class="tag">'+esc(labels[k]||k)+'</span>').join(' ')+(r.flags.length?'':'Inga registrerade anmärkningar')+'</div>';
 const commons=Object.values(r.wd).flatMap(x=>x[1]).filter(x=>/^https?:\/\/commons\.wikimedia\.org\//.test(x)).map(x=>a(x.replace(/^http:/,'https:'),'Commons-karta')).join(' ');
 return '<article>'+identity+actions+flags+'<details><summary>Jämför källor och taggar</summary>'+
 a('https://geodata.naturvardsverket.se/naturvardsregistret/rest/v3/omrade?id='+r.id,'NV API')+commons+
 '<pre>'+esc(JSON.stringify({NVRID:r.id,skyddsform:r.nv[0],namn:r.name,hektar:r.nv[2],Wikidata:r.wd,OSM:r.osm,felkoder:r.flags},null,2))+'</pre></details></article>';
}
function list(){
 const pages=Math.max(1,Math.ceil(filtered.length/30));
 $('pager').innerHTML='<button id="prev">← Föregående</button> '+page+' / '+pages+' <button id="next">Nästa →</button>';
 $('prev').disabled=page===1;$('next').disabled=page===pages;
 $('prev').onclick=()=>{page--;list()};$('next').onclick=()=>{page++;list()};
 $('list').innerHTML=filtered.slice((page-1)*30,page*30).map(card).join('')||'<p>Inga träffar. Prova att ta bort ett filter.</p>';
}
function popup(r){
 L.popup().setLatLng(r.pos.slice(0,2)).setContent('<b>'+esc(r.name)+'</b><br>'+a(nvr(r.id),r.id)+'<br>'+r.flags.map(k=>esc(labels[k]||k)).join('<br>')+'<br>'+Object.keys(r.osm).map(osmLinks).join('<br>')+a(os+'#map=15/'+r.pos[0]+'/'+r.pos[1],'Öppna OSM')).openOn(map);
}
function markers(){
 layer.clearLayers();
 const groups=new Map();
 for(const r of points){
  const pt=map.project(r.pos.slice(0,2)),k=Math.floor(pt.x/48)+','+Math.floor(pt.y/48);
  if(!groups.has(k))groups.set(k,[]);
  groups.get(k).push(r);
 }
 for(const rows of groups.values()){
  const r=rows[0],coords=rows.map(x=>x.pos.slice(0,2));
  if(rows.length===1){
   L.circleMarker(coords[0],{radius:8,color:'white',weight:2,fillColor:r.flags.length?'#bd4b13':'#126950',fillOpacity:1}).bindTooltip(esc(r.name)).on('click',()=>popup(r)).addTo(layer);
  }else{
   const bounds=L.latLngBounds(coords);
   L.marker(bounds.getCenter(),{icon:L.divIcon({className:'cluster',iconSize:[36,36],html:String(rows.length)})}).on('click',()=>{
    if(map.getZoom()>=18)L.popup().setLatLng(bounds.getCenter()).setContent(rows.map(x=>a(nvr(x.id),x.name)).join('<br>')).openOn(map);
    else map.setView(bounds.getCenter(),map.getZoom()+2);
   }).addTo(layer);
  }
 }
}
function draw(){
 points=filtered.filter(r=>r.pos.length);
 map.closePopup();
 if(points.length)map.fitBounds(points.map(x=>x.pos.slice(0,2)),{padding:[24,24],maxZoom:13});
 markers();
 $('mapnote').textContent=num(points.length)+' kartpunkter · Orange visar anmärkningar, grönt övriga. Klicka på ett antal för att zooma. Punkterna ligger inom områdena och visar inte gränser eller entréer.';
}
function initMap(){
 if(!osm)return;
 $('geo').hidden=false;
 if(!window.L){$('map').hidden=true;$('mapnote').textContent='Kartan kunde inte läsas in. Använd OSM-länkarna i listan.';return}
 map=L.map('map',{maxZoom:18,scrollWheelZoom:false}).setView([62,16],5);
 L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'}).addTo(map);
 layer=L.layerGroup().addTo(map);map.on('zoomend',markers);
 $('list').onclick=e=>{const r=filtered.find(x=>x.id===e.target.dataset.focus);if(r){$('map').scrollIntoView({block:'center'});map.setView(r.pos.slice(0,2),14,{animate:false});popup(r)}};
}
async function data(file){
 for(const base of ['https://raw.githubusercontent.com/salgo60/Naturreservat-Sverige/main/data/naturdata/','./']){
  try{const res=await fetch(base+file,{signal:AbortSignal.timeout(18000)});if(res.ok)return await res.json()}catch{}
 }
 throw Error('Kunde inte hämta '+file);
}
async function main(){
 const [snapshot,geo]=await Promise.all([data('latest.json'),data('places.json')]);
 all=Object.entries(snapshot.rows).map(([id,r])=>{
  const pos=geo.places[id]||[],name=r.nv[1]||id,qs=Object.keys(r.wd),titles=qs.map(q=>geo.wiki[q]).filter(Boolean);
  const article=titles.length?'yes':qs.length?'no':'unknown';
  const text=[name,id,...qs,...titles,...Object.keys(r.osm),...Object.values(r.wd).flatMap(x=>x[0]),...Object.values(r.osm).flatMap(t=>Object.values(t)),...r.flags,pos[2],pos[3]].join(' ').toLowerCase();
  return {...r,id,pos,name,qs,titles,article,text,counties:split(pos[2]),towns:split(pos[3])};
 });
 $('date').innerHTML='Granskad '+esc(new Date(snapshot.meta.utc).toLocaleString('sv-SE',{timeZone:'Europe/Stockholm'}))+' · Kartpunkter och artikellänkar '+esc(geo.utc.slice(0,10))+' · '+a('https://github.com/salgo60/Naturreservat-Sverige/actions/runs/'+snapshot.meta.run,'Körning');
 keys=[...new Set(all.flatMap(r=>r.flags))].sort((a,b)=>cmp(labels[a]||a,labels[b]||b));
 $('flags').innerHTML=keys.map((k,i)=>'<label title="'+esc(k)+'"><input type="checkbox" value="'+esc(k)+'" '+(url.getAll('flag').includes(k)?'checked':'')+'>'+esc(labels[k]||k)+' <b id="f'+i+'"></b></label>').join('');
 choices('county',all.flatMap(r=>r.counties),url.get('county'));towns(url.get('town'));
 for(const id of fields){
  const el=$(id);
  if(url.has(id)&&(id==='search'||[...el.options].some(o=>o.value===url.get(id))))el.value=url.get(id);
  el.oninput=()=>{if(id==='county')towns('');if(id==='mode')uncheck();render()};
 }
 function uncheck(){$('flags').querySelectorAll('input').forEach(e=>e.checked=false)}
 $('every').checked=url.has('every');$('every').onchange=render;
 $('flags').onchange=()=>{$('mode').value='issues';render()};
 $('clear').onclick=()=>{uncheck();render()};
 $('reset').onclick=()=>{location.href=location.pathname};
 $('copy').onclick=async()=>{try{await navigator.clipboard.writeText(location.href);$('copy').textContent='Kopierad';setTimeout(()=>$('copy').textContent='Kopiera filterlänk',1700)}catch{prompt('Kopiera länken',location.href)}};
 $('csv').onclick=()=>{
  const rows=[['NVRID','Namn','Typ','Län','Kommun','Lat','Lon','Wikidata','Wikipedia','OSM','Koder','Skyddad natur'],...filtered.map(r=>[r.id,r.name,r.nv[0],r.pos[2],r.pos[3],r.pos[0],r.pos[1],r.qs.join('|'),r.titles.map(wikiUrl).join('|'),Object.keys(r.osm).map(p=>os+p).join('|'),r.flags.join('|'),nvr(r.id)])];
  const csv=rows.map(row=>row.map(x=>'"'+String(x??'').replace(/^\s*[=+@-]/,"'$&").replaceAll('"','""')+'"').join(';')).join('\r\n');
  const link=document.createElement('a');link.download='naturdata.csv';link.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));link.click();setTimeout(()=>URL.revokeObjectURL(link.href),2000);
 };
 $('app').hidden=false;initMap();render();
}
main().catch(e=>{$('date').textContent='Rapporten kunde inte visas. '+e.message+' · Ladda om sidan.';console.error(e)});
