const assert=require('node:assert/strict');
const t=require('../Wikidata-Skyddad-natur-1.4.5.user.js');
const maxlag=(lag=11.366,retryAfter='5')=>({data:{error:{code:'maxlag',info:'Waiting for wdqs1011',lag}},retryAfter});
(async()=>{
 assert.match(t.apiUserAgent(),/NVR-Wikidata-Audit\/1\.4\.5 \(https:\/\/github.com\/salgo60\/Naturreservat-Sverige\)/);
 assert.match(t.apiUserAgent('test@example.org'),/test@example.org/);
 assert.equal(t.validContact('test@example.org\r\nX-Test: injected'),false);
 assert.equal(t.apiUserAgent('test@example.org\r\nX-Test: injected'),t.apiUserAgent());
 assert.equal(t.retryAfterSeconds('12'),12);
 assert.equal(t.retryAfterSeconds('Thu, 01 Jan 1970 00:00:10 GMT',0),10);
 let calls=0, waits=[], notices=[];
 let r=await t.retryMaxlag(async()=>{calls++;return calls===1?maxlag():{data:{success:1}};},{wait:async n=>waits.push(n),onWait:x=>notices.push(x)});
 assert.equal(r.success,1);assert.equal(calls,2);assert.deepEqual(waits,[12000]);assert.equal(notices[0].seconds,12);assert.equal(notices.at(-1),null);
 calls=0;waits=[];
 await assert.rejects(t.retryMaxlag(async()=>{calls++;return maxlag(2,'5');},{wait:async n=>waits.push(n),onWait:()=>{}}),/maxlag kvarstår/);
 assert.equal(calls,6);assert.deepEqual(waits,[5000,10000,20000,40000,80000]);
 calls=0;waits=[];
 await assert.rejects(t.retryMaxlag(async()=>{calls++;return maxlag(181,'181');},{wait:async n=>waits.push(n),onWait:()=>{}}),/maxlag kvarstår/);
 assert.equal(calls,1);assert.deepEqual(waits,[]);
 calls=0;
 await assert.rejects(t.retryMaxlag(async()=>{calls++;throw Error('Timeout');},{wait:async()=>{},onWait:()=>{}}),/Timeout/);
 assert.equal(calls,1);
 calls=0;
 await assert.rejects(t.retryMaxlag(async()=>{calls++;return {data:{error:{code:'editconflict',info:'conflict'}}};},{wait:async()=>{},onWait:()=>{}}),/editconflict/);
 assert.equal(calls,1);
 calls=0;
 await assert.rejects(t.retryMaxlag(async()=>{calls++;return {data:{success:1,error:{code:'maxlag',info:'ambiguous'}}};},{wait:async()=>{},onWait:()=>{}}),/maxlag/);
 assert.equal(calls,1);
 calls=0;waits=[];
 r=await t.retryMaxlag(async()=>++calls<=4?maxlag(9.7):{data:{success:1}},{wait:async n=>waits.push(n)});
 assert.equal(r.success,1);assert.deepEqual(waits,[10000,10000,20000,40000]);
 const err=Object.assign(Error('maxlag'),{code:'maxlag'});
 assert.match(t.migrationStop(err,0,'before'),/Ingen skrivning/);
 assert.match(t.migrationStop(err,0,'write'),/avvisade/);
 assert.match(t.migrationStop(err,0,'verify'),/redan vara sparat/);
 assert.match(t.migrationStop(Error('Timeout'),1,'write'),/osäkert/);
 // Exact authenticated edit payload is replayed only after a definite maxlag response.
 const saved=global.fetch, sent=[];
 global.fetch=async (url,options)=>{
   sent.push({url,method:options.method,headers:options.headers,body:options.body.toString()});
   return {ok:true,headers:new Map([['Retry-After','5']]),json:async()=>sent.length===1?maxlag().data:{success:1}};
 };
 try{
   r=await t.signedApi({action:'wbsetreference',statement:'Q1$fixture',reference:'fixture',baserevid:123,token:'redacted-test'},true,{wait:async()=>{},onWait:()=>{}});
   assert.equal(r.success,1);assert.equal(sent.length,2);assert.deepEqual(sent[0],sent[1]);
   assert.equal(new URLSearchParams(sent[0].body).get('maxlag'),'5');assert.equal(new URLSearchParams(sent[0].body).get('baserevid'),'123');
   assert.match(sent[0].headers['Api-User-Agent'],/NVR-Wikidata-Audit/);
   calls=0;global.fetch=async()=>{calls++;return {ok:false,status:503};};
   await assert.rejects(t.signedApi({action:'wbsetreference',statement:'Q1$fixture',token:'test'},true,{wait:async()=>{},onWait:()=>{}}),/HTTP 503/);
   assert.equal(calls,1);
 }finally{global.fetch=saved;}
 console.log('Maxlag: explicit rejection waits 12s, retry-after/backoff/budget respected, unchanged baserevid and write payload, no retry after timeout, HTTP 503 or edit conflict. API identification tested.');
})().catch(err=>{console.error(err);process.exit(1)});

{
 const nv={id:'2002709',namn:'Malingarna',skyddstyp:'Naturvårdsområde',beslutsstatus:'Gällande',areaHa:0,ursprBeslutsdatum:267663600000,iucnKategori:'0, Områden som ej kan klassificeras enligt IUCN: s system.'};
 const claim=value=>({rank:'normal',mainsnak:{snaktype:'value',datavalue:{value}}});
 const e={id:'Q10575923',claims:{P3613:[claim(nv.id)],P31:[claim({id:'Q10595016'})]}};
 assert.equal(t.validateNV(nv,t.idOf(e)),nv);
 assert.throws(()=>t.validateNV(nv,'2002708'));
 assert.throws(()=>t.validateNV({...nv,beslutsstatus:'Upphävd'},nv.id));
 const rows=t.rowsFor(e,nv,{shapeAreaHa:23});
 assert.equal(rows[0].status,'source');
 assert.equal(rows[0].action,'qs');
 assert.ok(rows.filter(r=>['P2046','P814'].includes(r.p)).every(r=>!r.action&&!r.expected));
 assert.ok(!t.sourceTitle(nv,nv.id).includes('naturreservat'));
 for(const [skyddstyp,id] of Object.entries({Naturreservat:'Q179049',Naturvårdsområde:'Q10595016',Nationalpark:'Q46169',Naturminne:'Q23790',Kulturreservat:'Q10550024'})){
   const record={...nv,skyddstyp};
   const entity={claims:{P3613:e.claims.P3613}};
   const type=t.rowsFor(entity,record)[0];
   assert.equal(type.status,'missing');
   assert.equal(t.qsLine(e.id,type,nv.id,'2026-12-28','Test').split('\t')[2],id);
   entity.claims.P31=[claim({id})];
   assert.equal(t.rowsFor(entity,record)[0].status,'source');
 }
 for(const skyddstyp of ['Nationalpark','Okänd',null]){
   const record={...nv,skyddstyp};
   const result=t.rowsFor(e,record);
   assert.equal(result[0].status,skyddstyp==='Nationalpark'?'diff':'unknown');
   assert.ok(result.every(r=>!r.action));
   assert.throws(()=>t.qsLine(e.id,result[1],nv.id,'2026-12-28','Test'));
   assert.deepEqual(t.migrationInventory(e,record),[]);
   assert.deepEqual(t.normalizationInventory(e,record,result),[]);
 }
 const hag={...nv,id:'2000703',namn:'Hagåsen',skyddstyp:'Naturreservat'};
 const h={id:'Q10516059',lastrevid:123,claims:{P3613:[claim(hag.id)],P31:[claim({id:'Q179049'})]}};
 const hs=h.claims.P31[0], hu='http://nvpub.vic-metria.nu/naturvardsregistret/rest/omrade/2000703/G%C3%A4llande', hk=v=>claim(v).mainsnak;
 const hist={hash:'abc',snaks:{P854:[hk(hu)],P248:[hk({id:'Q29580583'})],P1065:[hk('https://web.archive.org/web/20191017081156/'+hu)],P2960:[hk({time:'+2019-10-17T00:00:00Z'})]}};
 hs.id='Q10516059$test';hs.references=[hist];
 const inv=()=>t.normalizationInventory(h,hag,t.rowsFor(h,hag),'2026-12-28','Skyddad natur: Hagåsen naturreservat - 2000703')[0];
 assert.equal(t.bulkRenewable(inv()),true);
 assert.equal(t.bulkRenewable({...inv(),blocked:'Avvikelse'}),false);
 assert.equal(t.bulkRenewable({...inv(),match:{candidate:true}}),false);
 assert.ok(inv().archive);assert.match(t.renewLine(h,inv(),'add'),/S3613/);
 assert.throws(()=>t.renewLine(h,inv(),'remove'),/steg 1/);
 hs.references.push({hash:'today',snaks:inv().canonical});
 assert.throws(()=>t.renewLine(h,inv(),'add'),/steg 2/);
 assert.equal(t.renewLine(h,inv(),'remove'),['REMOVE_REF_BLOCK',h.id,'P31','Q179049','S854','"'+hu+'"'].join('\t'));
 assert.equal(t.bulkRenewable(inv()),true);
 const snapshot=structuredClone(h);
 const unrelated={hash:'unrelated',snaks:{P854:[hk('https://example.org')]}};
 snapshot.claims.P31[0].references.push(unrelated);
 (async()=>{
   let current=structuredClone(snapshot),writes=0;
   const args=[hag,t.rowsFor(snapshot,hag),'2026-12-28','Skyddad natur: Hagåsen naturreservat - 2000703'];
   const selected=t.normalizationInventory(snapshot,...args).filter(t.bulkRenewable);
   await t.applyNormalization({initial:snapshot,nv:hag,compared:args[1],date:args[2],title:args[3],rows:selected,read:async()=>structuredClone(current),write:async params=>{
     assert.equal(params.action,'wbremovereferences');assert.equal(params.references,'abc');assert.equal(params.baserevid,123);
     current.claims.P31[0].references.shift();current.lastrevid++;writes++;return {pageinfo:{lastrevid:124}};
   }});
   assert.equal(writes,1);
   assert.deepEqual(current.claims.P31[0].references.map(r=>r.hash),['today','unrelated']);
   console.log('Hagåsen: bulk cleanup preserves current and unrelated references.');
 })().catch(err=>{console.error(err);process.exitCode=1;});
 hist.snaks.P1065=[hk('https://web.archive.org/web/20191017081156/'+hu.replace('2000703','2000704'))];
 assert.equal(inv(),undefined);
 console.log('Hagåsen: renewal, archive identity and cleanup checks passed.');
 const sample=structuredClone(e), st=sample.claims.P31[0];
 st.id=e.id+'$abc';
 const sn=v=>claim(v).mainsnak;
 const legacy='https://nvpub.vic-metria.nu/naturvardsregistret/rest/omrade/2002709/Gällande';
 st.references=[{hash:'old',snaks:{P854:[sn(legacy)],P248:[sn({id:'Q123'})],P813:[sn({time:'+2017-01-02T00:00:00Z',precision:11,calendarmodel:'http://www.wikidata.org/entity/Q1985727'})],P1476:[sn({language:'sv',text:'Malingarna'})]}}];
 sample.lastrevid=123;
 assert.deepEqual(t.duplicateSources(sample,nv),[]);
 const twin={hash:'new',snaks:t.migrationInventory(sample,nv)[0].snaks};
 st.references.push(twin);
 const selected=t.duplicateSources(sample,nv);
 assert.equal(selected.length,1);
 assert.equal(t.cleanupCommands(sample,structuredClone(sample),nv,selected),['REMOVE_REF_BLOCK',e.id,'P31','Q10595016','S854','"'+legacy+'"'].join('\t'));
 assert.throws(()=>t.cleanupCommands(sample,{...sample,lastrevid:124},nv,selected),/revision/);
 const changed=structuredClone(sample);delete changed.claims.P31[0].references[1].snaks.P813;
 assert.throws(()=>t.cleanupCommands(sample,changed,nv,selected),/Källparet/);
 st.references.push({...twin,hash:'copy'});assert.equal(t.duplicateSources(sample,nv).length,0);st.references.pop();
 st.qualifiers={P518:[sn({id:'Q123'})]};assert.equal(t.duplicateSources(sample,nv).length,0);delete st.qualifiers;
 st.references.pop();assert.throws(()=>t.cleanupCommands(sample,sample,nv,selected),/Källparet/);
 console.log('Step 2: exact twin, dates, selection, ambiguity and revision guards passed.');
 const exportLine=()=>{const r=t.migrationInventory(sample,nv)[0];if(!r)throw Error('Tvetydigt registerunderlag');return t.fallbackLine(sample,r);};
 assert.equal(exportLine(),['Q10575923','P31','Q10595016','S3613','"2002709"','S248','Q123','S813','+2017-01-02T00:00:00Z/11','S1476','sv:"Malingarna"'].join('\t'));
 assert.equal(st.references[0].snaks.P854[0].datavalue.value,legacy);
 st.qualifiers={P518:[sn({id:'Q123'})]};assert.throws(exportLine,/Tvetydigt/);delete st.qualifiers;
 sample.claims.P31.push(structuredClone(st));assert.throws(exportLine,/Tvetydigt/);sample.claims.P31.pop();
 st.references.push({hash:'other',snaks:{P3613:[sn(nv.id)]}});assert.throws(exportLine,/redan/);st.references.pop();
 st.references[0].snaks.P1065=[sn('https://example.org')];assert.throws(exportLine,/arkiv/);delete st.references[0].snaks.P1065;
 st.references[0].snaks.P1476[0]=sn({language:'sv',text:'foo||CREATE'});assert.throws(exportLine,/P1476/);
 console.log('Plan B: historical fields preserved, ambiguous and unsafe exports blocked.');
 const fields={NVRID:nv.id,BESLUTSSTATUS:'Gällande',SKYDDSTYP:nv.skyddstyp};
 const feature={getElementsByTagNameNS:(_,key)=>key in fields?[{textContent:fields[key]}]:[]};
 const saved=global.DOMParser;
 try{
   global.DOMParser=class{parseFromString(){return {querySelector:()=>null,getElementsByTagNameNS:()=>[feature]}}};
   assert.throws(()=>t.parseWfs('',nv.id,'Naturreservat'),/WFS/);
   assert.doesNotThrow(()=>t.parseWfs('',nv.id,nv.skyddstyp));
 }finally{global.DOMParser=saved;}
 console.log('Malingarna, five P31 mappings, WFS consistency, area, status, unknown and conflicting protection types passed.');
}
