const assert=require('node:assert/strict');
const t=require('../Wikidata-Skyddad-natur-1.3.1.user.js');
const maxlag=(lag=11.366,retryAfter='5')=>({data:{error:{code:'maxlag',info:'Waiting for wdqs1011',lag}},retryAfter});
(async()=>{
 assert.match(t.apiUserAgent(),/NVR-Wikidata-Audit\/1\.3\.1 \(https:\/\/github.com\/salgo60\/Naturreservat-Sverige\)/);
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
 assert.equal(calls,4);assert.deepEqual(waits,[5000,10000,20000]);
 calls=0;waits=[];
 await assert.rejects(t.retryMaxlag(async()=>{calls++;return maxlag(120,'120');},{wait:async n=>waits.push(n),onWait:()=>{}}),/maxlag kvarstår/);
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
