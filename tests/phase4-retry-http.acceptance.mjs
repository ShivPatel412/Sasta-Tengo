import assert from 'node:assert/strict';
import {database} from './lib/db.mjs';
import {dispatchReviewedRetries} from './lib/automation-retry-dispatcher.mjs';
const db=database();
assert.equal(process.env.DB_NAME,'phase04');
assert.equal(process.env.DB_HOST,'database');
assert.equal(process.env.MAIL_DELIVERY_ENABLED,'0');
const env={AUTOMATION_RETRY_DISPATCH_ENABLED:'1',MIGRATION_READ_ONLY:'0'};
const handlers=new Map();
let sends=0;
handlers.set('retry-fixture:github:inspect',async()=>{sends++;return {verified:true,status:'succeeded'}});
async function seed(digest,delay=0,status='queued',workflow='retry-fixture',operation='inspect'){
 await db.execute("INSERT INTO next_automation_executions (workflow_id,workflow_name,integration,operation,idempotency_key,correlation_id,status,retry_count,version,started_at,heartbeat_at,available_at,completed_at) VALUES (?,?,'github',?,?,UUID(),?,1,3,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3),DATE_ADD(UTC_TIMESTAMP(3),INTERVAL ? SECOND),IF(?='failed',UTC_TIMESTAMP(3),NULL))",[workflow,'Synthetic retry',operation,digest.padStart(64,'0'),status,delay,status]);
}
try{
 await seed('a');
 await seed('b',3600);
 await seed('c',0,'queued','retry-fixture','publish');
 const results=await Promise.all([dispatchReviewedRetries({env,handlers}),dispatchReviewedRetries({env,handlers})]);
 assert.equal(sends,1);
 assert.equal(results.reduce((n,r)=>n+r.claimed,0),1);
 console.log('PASS real MySQL concurrent claims, delay and unsafe operation protection');
 for(let i=0;i<5;i++)await seed('d'+i,0,'failed');
 await seed('e');
 const blocked=await dispatchReviewedRetries({env,handlers});
 assert.equal(blocked.claimed,0);assert.equal(sends,1);
 console.log('PASS real MySQL circuit breaker');
 const [rows]=await db.query("SELECT status,version FROM next_automation_executions WHERE idempotency_key=?",['a'.padStart(64,'0')]);
 assert.equal(rows[0].status,'succeeded');assert.equal(Number(rows[0].version),5);
 console.log('PASS durable retry completion and version advancement');
}finally{await db.end();}
