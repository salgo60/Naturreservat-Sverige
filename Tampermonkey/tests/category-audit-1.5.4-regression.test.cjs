const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const src=fs.readFileSync(process.argv[2]||'Skyddad-natur-Wikipedia-Wikidata-OSM-1.5.4.user.js','utf8');
const code=src.slice(src.indexOf('    async function categoryPages('),src.indexOf('    async function categoryEntities('));
const article=(id,title='Artikel '+id,qid='Q'+id)=>({ns:0,pageid:id,title,pageprops:qid?{wikibase_item:qid}:{}});
const cat=(id,title)=>({ns:14,pageid:id,title:'Kategori:'+title});
const resp=(pages,cont)=>({batchcomplete:true,query:{pages},...(cont?{continue:cont}:{})});
function mock(fn,stopped=()=>false){
 const calls=[],progress=[];
 const run=new Function('json','mwApi','titleNorm','errorText','CATEGORY_MAX','CATEGORY_TREE_MAX',code+'\nreturn categoryPages;')(
  async q=>{calls.push(q);return fn(q,calls.length)},x=>x,s=>s.replace(/_/g,' ').trim().normalize('NFC'),e=>e.message,500,1000);
 return {calls,progress,run:(opts={})=>run('Kategori:Rot',x=>progress.push(x),stopped,opts)};
}
test('direktkategori – inga underkategorier, sidfortsättning, unik artikel',async()=>{
 const m=mock(q=>q.gcmcontinue?resp([article(1),article(2)]):resp([article(1)],{gcmcontinue:'next',continue:'-||'}));
 const r=await m.run();assert.deepEqual(r.pages.map(x=>x.pageid),[1,2]);assert.equal(r.completed,1);assert.equal(r.limited,'');assert.equal(m.calls[0].gcmtype,'page');
});
test('rekursiv BFS – cykler, flera grenar, paginering och Q-ID',async()=>{
 const m=mock(q=>{
  if(q.gcmtitle==='Kategori:Rot')return q.gcmcontinue?resp([cat(3,'B'),article(10)]):resp([cat(2,'A'),article(10)],{gcmcontinue:'n',continue:'-||'});
  if(q.gcmtitle==='Kategori:A')return resp([cat(4,'C'),article(10),article(11)]);
  if(q.gcmtitle==='Kategori:B')return resp([cat(4,'C'),article(11)]);
  if(q.gcmtitle==='Kategori:C')return resp([cat(1,'Rot'),article(12)]);
  throw Error('unexpected');
 });
 const r=await m.run({recursive:true});assert.equal(r.completed,4);assert.equal(r.discovered,4);assert.equal(r.pages.length,3);assert.deepEqual(r.pages[0].categories,['Kategori:Rot','Kategori:A']);assert.deepEqual(r.pages[1].categories,['Kategori:A','Kategori:B']);assert.equal(m.calls.length,5);assert.equal(m.calls[0].gcmtype,'page|subcat');assert.equal(r.pages[2].qid,'Q12');
});
test('exakt gräns är komplett om inga fler artiklar finns',async()=>{
 const m=mock(()=>resp([article(1),article(2)]));const r=await m.run({limit:2});assert.equal(r.limited,'');assert.equal(r.completed,1);
});
test('artikelgräns tydlig, även när sista sidan innehåller fler',async()=>{
 const m=mock(()=>resp([article(1),article(2),article(3)]));const r=await m.run({limit:2});assert.equal(r.pages.length,2);assert.equal(r.limited,'artikelgräns');
});
test('kategorigräns – granskar bara upptäckta inom budget',async()=>{
 const m=mock(q=>q.gcmtitle.endsWith('Rot')?resp([cat(2,'A'),cat(3,'B')]):resp([article(1)]));
 const r=await m.run({recursive:true,categoryLimit:2});assert.equal(r.completed,2);assert.equal(r.limited,'kategorigräns');assert.equal(r.pages.length,1);assert.equal(m.calls.length,2);
});
test('API-fel bevarar tidigare artiklar och markerar delvis',async()=>{
 const m=mock(q=>{if(q.gcmtitle.endsWith('Rot'))return resp([cat(2,'A'),article(7)]);throw Error('HTTP 429')});
 const r=await m.run({recursive:true});assert.equal(r.pages.length,1);assert.equal(r.completed,1);assert.equal(r.failure.category,'Kategori:A');assert.equal(r.failure.message,'HTTP 429');
});
test('avbrott hindrar nästa kategori',async()=>{
 let stop=false; const m=mock(()=>{stop=true;return resp([cat(2,'A'),article(7)])},()=>stop);
 const r=await m.run({recursive:true});assert.equal(m.calls.length,1);assert.equal(r.cancelled,true);
});
test('upprepad continuation stoppar loop',async()=>{
 const m=mock(()=>resp([article(1)],{gcmcontinue:'x'}));const r=await m.run();assert.equal(m.calls.length,2);assert.match(r.failure.message,/Upprepad/);
});
test('tom kategori, saknat Wikidata och namespacefilter',async()=>{
 let m=mock(()=>({batchcomplete:true}));let r=await m.run();assert.equal(r.completed,1);assert.equal(r.pages.length,0);
 m=mock(()=>resp([article(1,'Utan Q',''),{ns:6,pageid:2,title:'Fil:Bild'},{...article(3),missing:true}]));r=await m.run({recursive:true});assert.equal(r.pages.length,1);assert.equal(r.pages[0].qid,'');
});
test('version och klickbar issue, kategori-kolumn i CSV',()=>{
 assert.match(src,/\/\/ @version\s+1\.5\.4/);
 assert.match(src,/const VERSION = '1\.5\.4'/);
 assert.match(src,/const issue=link\(head,'GitHub #191','https:\/\/github\.com\/salgo60\/Naturreservat-Sverige\/issues\/191'\)/);
 assert.match(src,/Kategorier \(observerade\)/);
});
