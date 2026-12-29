const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {parseHTML}=require('linkedom');
const src=fs.readFileSync(process.argv[2]||'Skyddad-natur-Wikipedia-Wikidata-OSM-1.5.4.user.js','utf8');
const URL_BASE='https://sv.wikipedia.org/wiki/Lista_%C3%B6ver_naturreservat_i_Dalarnas_l%C3%A4n';
const loc=new URL(URL_BASE);
const title='Lista över naturreservat i Dalarnas län';
function context(html,extra={}){
 let {document,window}=parseHTML(html);
 const proto=Object.getPrototypeOf(document.createElement('select'));
 if(!Object.getOwnPropertyDescriptor(proto,'value')?.set)Object.defineProperty(proto,'value',{configurable:true,get(){return this._value??this.querySelector('option')?.value??''},set(v){this._value=String(v)}});
 return {document,window,location:loc,URL,URLSearchParams,console,setTimeout,clearTimeout,GM_getValue:(_k,v)=>v,GM_setValue:()=>{},GM_registerMenuCommand:()=>{},...extra};
}
function exposed(html,extra){
 const ctx=context(html,extra);
 const start=src.lastIndexOf("    if (location.origin === 'https://www.wikidata.org')");
 vm.runInNewContext(src.slice(0,start)+'globalThis.testFns={countyListTitle,countyListEntries,countyPages,categoryTitle,categoryAuditRow,request};\n})();',ctx);
 return ctx;
}
function markup(){
 return '<html><body class="ns-0 action-view"><div id="mw-content-text"><div class="mw-parser-output"><p><a href="/wiki/Dalarnas_län">Dalarna</a></p><section><h2>Falu kommun</h2><ul><li><a href="/wiki/Reservat_A">A</a> <a href="/wiki/Extra">Extra</a></li><li><a href="/w/index.php?title=Röd&action=edit&redlink=1" class="new">Röd</a></li></ul></section><section><h2>Mora kommun</h2><ul><li><a href="/wiki/Reservat_A">A</a></li><li><a href="/wiki/Alias">Alias</a></li></ul></section><h2>Se även</h2><ul><li><a href="/wiki/Naturreservat">Naturreservat</a></li></ul></div></div></body></html>';
}
test('kommunavsnitt, dubbletter, redlink och ingen Se även eller extra länk',()=>{
 const ctx=exposed(markup());assert.equal(ctx.testFns.countyListTitle(),title);
 const r=ctx.testFns.countyListEntries(ctx.document.querySelector('.mw-parser-output'));
 assert.equal(r.sections,2);assert.equal(r.entries.length,3);assert.equal(r.entries[0].title,'Reservat A');assert.deepEqual(Array.from(r.entries[0].categories),['Falu kommun','Mora kommun']);assert.equal(r.entries[1].title,'Röd');assert.equal(r.entries[2].title,'Alias');
});
test('länslista: riktiga startkoden visar panel; API-resolver slår ihop redirect, markerar röd länk',async()=>{
 const calls=[];const ctx=context(markup(),{GM_xmlhttpRequest(opts){
   const u=new URL(opts.url);calls.push(u);assert.equal(opts.method,'GET');assert.equal(u.hostname,'sv.wikipedia.org');
   assert.equal(u.searchParams.get('maxlag'),'5');assert.equal(u.searchParams.get('redirects'),'1');
   opts.onload({status:200,responseText:JSON.stringify({query:{redirects:[{from:'Alias',to:'Reservat A'}],pages:[{title:'Reservat A',ns:0,pageid:1,pageprops:{}},{title:'Röd',ns:0,missing:true}]}})});
 }});
 vm.runInNewContext(src,ctx,{filename:'userscript.js'});
 const root=[...ctx.document.querySelectorAll('div')].find(x=>x.shadowRoot).shadowRoot;
 assert.match(root.innerHTML,/Länslista v1\.5\.4/);assert.equal(root.querySelector('select').value,'2000');
 assert.equal(root.querySelector('a').getAttribute('href'),'https://github.com/salgo60/Naturreservat-Sverige/issues/191');
 const start=[...root.querySelectorAll('button')].find(b=>b.textContent==='Granska länslista');start.onclick();
 for(let i=0;i<80&&start.disabled;i++)await new Promise(r=>setTimeout(r,25));
 assert.equal(start.disabled,false);assert.equal(calls.length,1);assert.match(root.innerHTML,/2 unika poster/);assert.match(root.innerHTML,/Wikipediaartikel saknas/);assert.match(root.innerHTML,/Falu kommun · Mora kommun/);
});
test('begränsning, API-fel skilda från saknad artikel',async()=>{
 const ctx=exposed(markup(),{GM_xmlhttpRequest(opts){opts.onload({status:403,responseText:''})}});
 const r=await ctx.testFns.countyPages(title,()=>{},()=>false,{limit:2});assert.equal(r.limited,'artikelgräns');assert.match(r.failure.message,/403/);assert.equal(r.pages.length,2);assert.ok(r.pages.every(p=>p.lookupError&&!p.missingArticle));
});
test('skonsamt läge och maxlag finns, inget hårdkodat 600-tak',()=>{
 assert.match(src,/host==='overpass-api.de'\?10000:1500/);assert.match(src,/d\?\.error\?\.code==='maxlag'/);assert.match(src,/audit\?\{maxlag:5\}/);assert.match(src,/a\.overpassStop='Overpass pausad efter/);
});
if(process.env.DALARNA_HTML)test('verklig Dalarna-HTML: alla 15 kommunavsnitt, endast huvudartikellänkar',()=>{
 const ctx=exposed(fs.readFileSync(process.env.DALARNA_HTML,'utf8'));
 const r=ctx.testFns.countyListEntries(ctx.document.querySelector('#mw-content-text .mw-parser-output'));
 assert.equal(r.sections,15);console.log('Dalarna: '+r.entries.length+' unika länktitlar');assert.ok(r.entries.length>350&&r.entries.length<500);
 assert.ok(r.entries.some(x=>x.title==='Bjurforsbäcken'));assert.ok(!r.entries.some(x=>x.title==='Kårarvet'||x.title==='Dalarnas län'||x.title==='Naturreservat'));
 fs.writeFileSync('selected-titles.json',JSON.stringify(r.entries));
});
test('Gotland – endast naturreservatens specifika navigationsruta',()=>{
 const html='<html><body class="ns-0 action-view"><div id="mw-content-text"><div class="mw-parser-output"><h2>Se även</h2><table class="navbox navbox-inner"><tr><th>Naturreservat i Gotlands kommun</th></tr><tr><td class="navbox-list"><a href="/wiki/Brucebo">Brucebo</a></td></tr></table></div></div></body></html>';
 const ctx=exposed(html,{location:new URL('https://sv.wikipedia.org/wiki/Lista_över_naturreservat_i_Gotlands_län')});
 const r=ctx.testFns.countyListEntries(ctx.document.querySelector('.mw-parser-output'));assert.equal(r.sections,1);assert.equal(r.entries[0].title,'Brucebo');
});
if(process.env.COUNTY_FIXTURES)for(const county of ['Stockholms län','Västra Götalands län','Norrbottens län','Gotlands län']){
 test('verklig HTML: '+county,()=>{
  const ctx=exposed(fs.readFileSync(county+'.html','utf8'),{location:new URL('https://sv.wikipedia.org/wiki/'+encodeURIComponent('Lista över naturreservat i '+county).replace(/%20/g,'_'))});
  const r=ctx.testFns.countyListEntries(ctx.document.querySelector('#mw-content-text .mw-parser-output'));
  console.log(county,r.sections,r.entries.length);assert.ok(r.sections>=1&&r.entries.length>80);
 });
}
