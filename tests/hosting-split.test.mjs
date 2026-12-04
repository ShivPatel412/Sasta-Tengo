import test from 'node:test';
import assert from 'node:assert/strict';
import worker,{route} from '../hosting/public-worker.mjs';
import {GET} from '../lib/public-api.mjs';
import {withDatabase,query} from '../lib/db.mjs';

test('public edge rejects private APIs without touching storage',async()=>{
 let touched=false;
 const env={ASSETS:{fetch(){touched=true;}}};
 for(const path of ['/api/admin/login','/api/control-room/snapshot','/api/jobs/leads']){
  const response=await worker.fetch(new Request('https://www.shivpatel.in'+path),env,{});
  assert.equal(response.status,404);
 }
 assert.equal(touched,false);
});
test('public route selection preserves project category encoding and limits mutations',()=>{
 assert.equal(route(new Request('https://www.shivpatel.in/api/v1/projects/category/Web%20Design')),'read');
 assert.equal(route(new Request('https://www.shivpatel.in/api/v1/contacts',{method:'POST'})),'write');
 assert.equal(route(new Request('https://www.shivpatel.in/api/v1/projects',{method:'DELETE'})),'blocked');
});
test('missing managed database binding fails closed without disclosing secrets',async()=>{
 const result=await worker.fetch(new Request('https://www.shivpatel.in/api/v1/services'),{},{});
 assert.equal(result.status,503);
 assert.deepEqual(await result.json(),{message:'The service is temporarily unavailable. Please try again.'});
});
test('dashboard redirect retains path and query on the fixed private origin',async()=>{
 const result=await worker.fetch(new Request('https://www.shivpatel.in/dashboard/reels?tab=draft'),{},{});
 assert.equal(result.headers.get('location'),'https://studio.shivpatel.in/dashboard/reels?tab=draft');
});
test('public API retains parameterized queries through scoped database',async()=>{
 const calls=[];
 const db={async execute(sql,params){calls.push({sql,params});return [[{id:'1',title:'Example project'}]];}};
 const response=await withDatabase(db,()=>GET(new Request('https://www.shivpatel.in/api/v1/projects'),
   {params:Promise.resolve({path:['projects']})}));
 assert.equal(response.status,200);
 assert.equal((await response.json())[0].title,'Example project');
 assert.match(calls[0].sql,/SELECT \* FROM/);
});
test('overlapping request database contexts remain isolated',async()=>{
 const work=name=>withDatabase({async execute(){await new Promise(r=>setTimeout(r,5));return [[name]];}},()=>query('SELECT fixture'));
 const result=await Promise.all([work('first'),work('second')]);
 assert.deepEqual(result,[['first'],['second']]);
});

test('Hyperdrive uses escaped text protocol and preserves transaction connection ownership',async()=>{
 const {hyperdriveDatabase}=await import('../hosting/hyperdrive-database.mjs');
 const calls=[];
 const lease={
  query:async(sql,values)=>{calls.push(['lease',sql,values]);return [[]];},
  beginTransaction:async()=>calls.push(['begin']),
  commit:async()=>calls.push(['commit']),
  rollback:async()=>calls.push(['rollback']),
  release:()=>calls.push(['release'])
 };
 const pool={
  query:async(sql,values)=>{
   if(sql==="SHOW VARIABLES LIKE 'sql_mode'")return [[{Value:'STRICT_TRANS_TABLES'}]];
   calls.push(['pool',sql,values]);return [[]];
  },
  getConnection:async()=>lease,end:async()=>calls.push(['end'])
 };
 const db=await hyperdriveDatabase(pool);
 const input="x' OR 1=1 --";
 await db.execute('SELECT id FROM projects WHERE category=?',[input]);
 const c=await db.getConnection();
 await c.beginTransaction();await c.execute('INSERT INTO contacts (message) VALUES (?)',[input]);
 await c.rollback();c.release();await db.end();
 assert.deepEqual(calls,[
  ['pool','SELECT id FROM projects WHERE category=?',[input]],['begin'],
  ['lease','INSERT INTO contacts (message) VALUES (?)',[input]],['rollback'],['release'],['end']
 ]);
});
test('Hyperdrive rejects incompatible or unknown SQL escaping modes',async()=>{
 const {hyperdriveDatabase}=await import('../hosting/hyperdrive-database.mjs');
 for(const rows of [[],[{}],[{Value:'STRICT_TRANS_TABLES,NO_BACKSLASH_ESCAPES'}]]){
  await assert.rejects(()=>hyperdriveDatabase({query:async()=>[rows]}),/Unsupported SQL escaping mode/);
 }
});
