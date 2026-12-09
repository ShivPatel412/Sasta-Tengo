import assert from 'node:assert/strict';
import {database} from './lib/db.mjs';
import {backendHealth} from './lib/backend-monitoring.mjs';
const db=database(),base=process.env.APP_ORIGIN;
assert.equal(base,'http://127.0.0.1:3000');assert.equal(process.env.DB_NAME,'phase04');assert.equal(process.env.DB_HOST,'database');assert.equal(process.env.MAIL_DELIVERY_ENABLED,'0');
async function call(path,status,data,cookie,origin=base){
 const r=await fetch(base+path,{method:data===undefined?'GET':'POST',headers:{origin,...(cookie?{cookie}:{}),...(data===undefined?{}:{'content-type':'application/json'})},body:data===undefined?undefined:JSON.stringify(data)});
 assert.equal(r.status,status,path);return r;
}
try{
 const path='/api/admin/backend-health';
 await call(path,401);
 const login=await call('/api/admin/login',200,{email:'owner@example.invalid',password:'Synthetic Phase 4 admin login'});
 const cookie=login.headers.get('set-cookie').split(';')[0];
 const response=await call(path,200,undefined,cookie);
 assert.match(response.headers.get('cache-control'),/no-store/);
 const health=await response.json();
 assert.equal(health.database.status,'available');assert.equal(health.storage.status,'available');
 assert.equal(health.telemetry.db_errors,0);assert(health.telemetry.requests>=984);
 assert.equal(health.resources.scope,'application_container_or_process_not_windows_host');
 assert.equal(health.collector.gpu.available,null);assert.equal(health.collector.n8n.status,'unknown');
 assert.match(response.headers.get('x-correlation-id'),/^[a-f0-9-]{36}$/);
 console.log('PASS health API authentication, telemetry and unknown collector reporting');
 await call(path,403,{},cookie,'https://example.invalid');
 const capture=await (await call(path,200,{},cookie)).json();
 const history=await (await call(path+'?view=history',200,undefined,cookie)).json();
 assert(history.data.some(r=>r.correlation_id===capture.correlation_id));
 const [[row]]=await db.execute('SELECT COUNT(*) n FROM next_backend_health_history WHERE correlation_id=?',[capture.correlation_id]);
 assert.equal(Number(row.n),1);
 console.log('PASS health history persistence and cross-origin protection');
 const unavailable=await backendHealth({run:async()=>{throw Error('synthetic');},readSnapshot:async()=>null,space:async()=>{throw Error('synthetic');},env:{MEDIA_STORAGE_ROOT:'/synthetic'}});
 assert.equal(unavailable.status,'unhealthy');assert(unavailable.alerts.includes('DATABASE_UNAVAILABLE'));assert(unavailable.alerts.includes('STORAGE_UNAVAILABLE'));
 console.log('PASS injected database and storage outage classification');
}finally{await db.end();}
