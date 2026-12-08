import assert from 'node:assert/strict';
import {database} from './lib/db.mjs';
const db=database(),url='http://127.0.0.1:3000/api/jobs/automation-events',key=process.env.AUTOMATION_CALLBACK_KEY;
assert.equal(process.env.DB_NAME,'phase04');assert.equal(process.env.DB_HOST,'database');
assert.equal(process.env.MAIL_DELIVERY_ENABLED,'0');assert.equal(process.env.PROJECT_AUTOMATION_AUTO_PUBLISH,'0');assert(key?.length>=32);
async function post(input,expected,token=key){
 const r=await fetch(url,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(input),signal:AbortSignal.timeout(10000)});
 assert.equal(r.status,expected);return r.json();
}
try{
 const fixture={action:'begin',workflow_id:'fixture',workflow_name:'Synthetic provider',integration:'github',operation:'inspect',idempotency_key:'fixture-1'};
 await post(fixture,401,'');await post(fixture,401,'invalid');
 for(const integration of ['github','gaming','n8n','job_hunter']){
  const input={...fixture,integration};
  const start=await post(input,200);assert.equal(start.duplicate,false);
  const duplicate=await post(input,200);assert.equal(String(duplicate.id),String(start.id));assert.equal(duplicate.duplicate,true);
  const event={id:String(start.id),version:Number(start.version),status:'running',execution_id:'synthetic-execution'};
  const running=await post(event,200);assert.equal(running.version,event.version+1);
  await post(event,409);
  await post({...event,version:running.version,status:'succeeded'},200);
  await post({...event,version:running.version+1},409);
  const [[row]]=await db.query('SELECT status,version FROM next_automation_executions WHERE id=?',[start.id]);
  assert.equal(row.status,'succeeded');assert.equal(Number(row.version),running.version+1);
  console.log('PASS '+integration+' synthetic callback lifecycle, duplicate and stale event rejection');
 }
 console.log('PASS callback authentication and terminal protection');
}finally{await db.end();}
