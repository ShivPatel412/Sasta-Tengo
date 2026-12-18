import test from 'node:test';
import assert from 'node:assert/strict';
import {createPostgresAdapter,postgresConfig} from '../lib/db-postgres.mjs';
function fixture({failRollback=false}={}){
 const calls=[], releases=[], observations=[];
 const client={async query(q){calls.push(q);if(q==='ROLLBACK'&&failRollback)throw Error('rollback failed');return {rows:[{id:'9007199254740993'}],rowCount:1};},release(discard){releases.push(discard);}};
 let connections=0;
 const pool={options:{max:6},async connect(){connections++;return client;},async end(){},on(){}};
 return {adapter:createPostgresAdapter({pool,observe:(...a)=>observations.push(a)}),calls,releases,observations,get connections(){return connections;}};
}
test('configuration rejects unsafe schema and defaults to verified TLS',()=>{
 const env={PGHOST:'db',PGDATABASE:'sasta_tengo',PGUSER:'app',PGPASSWORD:'synthetic'};
 assert.equal(postgresConfig(env).ssl.rejectUnauthorized,true);
 assert.equal(postgresConfig({...env,PGSSLMODE:'disable'}).ssl,false);
 assert.throws(()=>postgresConfig({...env,PGAPP_SCHEMA:'sasta;drop'}));
 assert.throws(()=>postgresConfig({...env,PGPOOL_MAX:'0'}));
});
test('query uses bound values and releases owned connection',async()=>{
 const f=fixture();assert.deepEqual(await f.adapter.query('SELECT $1',['x']),[{id:'9007199254740993'}]);
 assert.deepEqual(f.calls,[{text:'SELECT $1',values:['x']}]);assert.equal(f.releases.length,1);
});
test('insert returns exact id and quotes identifiers',async()=>{
 const f=fixture();assert.equal(await f.adapter.insert('projects',{title:"x'"}),'9007199254740993');
 assert.match(f.calls[0].text,/INSERT INTO "sasta"\."projects".*RETURNING id/);
 assert.deepEqual(f.calls[0].values,["x'"]);
 await assert.rejects(f.adapter.insert('projects;drop',{title:'x'}),/Invalid SQL identifier/);
});
test('transaction reuses client and commits',async()=>{
 const f=fixture();await f.adapter.transaction(async()=>{await f.adapter.query('SELECT 1');});
 assert.equal(f.connections,1);assert.equal(f.calls[0],'BEGIN');assert.equal(f.calls.at(-1),'COMMIT');assert.deepEqual(f.releases,[false]);
});
test('transaction rolls back and discards client on rollback failure',async()=>{
 const f=fixture({failRollback:true});await assert.rejects(f.adapter.transaction(async()=>{throw Error('original');}),/original/);
 assert.deepEqual(f.calls,['BEGIN','ROLLBACK']);assert.deepEqual(f.releases,[true]);
});
test('nested transaction is rejected without acquiring a second client',async()=>{
 const f=fixture();await assert.rejects(f.adapter.transaction(()=>f.adapter.transaction(()=>{})),/Nested/);
 assert.equal(f.connections,1);assert.equal(f.calls.at(-1),'ROLLBACK');
});
