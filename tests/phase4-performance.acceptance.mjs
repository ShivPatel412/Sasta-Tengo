import assert from 'node:assert/strict';
import {database} from './lib/db.mjs';
const db=database(),base=process.env.APP_ORIGIN;
assert.equal(base,'http://127.0.0.1:3000');
assert.equal(process.env.DB_NAME,'phase04');
assert.equal(process.env.DB_HOST,'database');
assert.equal(process.env.MAIL_DELIVERY_ENABLED,'0');
const percentile=(a,p)=>a[Math.ceil(a.length*p)-1];
async function benchmark(path,headers,concurrency,target){
 const times=[];let errors=0,bytes=0;const statuses={};
 const start=performance.now();
 await Promise.all(Array.from({length:concurrency},async()=>{
  for(let i=0;i<8;i++){
   const t=performance.now();
   try{const r=await fetch(base+path,{headers,signal:AbortSignal.timeout(10000)});const b=await r.arrayBuffer();bytes+=b.byteLength;statuses[r.status]=(statuses[r.status]||0)+1;if(!r.ok)errors++;}
   catch{errors++;statuses.transport=(statuses.transport||0)+1;}
   times.push(performance.now()-t);
  }
 }));
 times.sort((a,b)=>a-b);
 const result={path,concurrency,requests:times.length,errors,statuses,p50_ms:+percentile(times,.5).toFixed(1),p95_ms:+percentile(times,.95).toFixed(1),max_ms:+times.at(-1).toFixed(1),requests_per_second:+(times.length*1000/(performance.now()-start)).toFixed(1),bytes,target_ms:target};
 console.log('BENCHMARK '+JSON.stringify(result));
 if(errors){const health=await fetch(base+"/api/admin/backend-health",{headers});if(health.ok){const h=await health.json();console.log("OVERLOAD "+JSON.stringify({telemetry:h.telemetry,alerts:h.alerts}));}}
 
 assert.equal(errors,0);
 assert(result.p95_ms<target,JSON.stringify(result));
}
try{
 const login=await fetch(base+'/api/admin/login',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:JSON.stringify({email:'owner@example.invalid',password:'Synthetic Phase 4 admin login'})});
 assert.equal(login.status,200);
 const auth={cookie:login.headers.get('set-cookie').split(';')[0]};
 const projects=await (await fetch(base+'/api/v1/projects')).json();
 assert(projects.length);
 const media=projects[0].poster;
 assert.match(media,/^\/api\/media\/projects\//);
 const [[count]]=await db.query('SELECT COUNT(*) n FROM next_automation_executions');
 console.log('FIXTURE '+JSON.stringify({projects:projects.length,executions:Number(count.n)}));
 for(const concurrency of [1,5,10,25]){
  await benchmark('/api/v1/projects',{},concurrency,200);
  await benchmark('/api/admin/automation-executions?limit=10',auth,concurrency,500);
  await benchmark(media,{},concurrency,200);
 }
 console.log('PASS isolated performance latency and concurrent request targets');
}finally{await db.end();}
