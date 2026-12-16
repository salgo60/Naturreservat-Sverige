const audit=require('./naturdata.user.js');
async function get(url){
 const r=await fetch(url,{headers:{'User-Agent':'NaturreservatAudit/1.0 (https://github.com/salgo60/Naturreservat-Sverige)'},signal:AbortSignal.timeout(30000)});
 if(!r.ok) throw Error('HTTP '+r.status);
 return r.json();
}
(async()=>{
 for(const path of process.argv.slice(2)){
  try{
   const report=await audit(path,get);
   console.log(JSON.stringify(report));
   if(report.incomplete) process.exitCode=1;
  }catch(e){console.log(JSON.stringify({path,error:e.message}));process.exitCode=1;}
 }
})();