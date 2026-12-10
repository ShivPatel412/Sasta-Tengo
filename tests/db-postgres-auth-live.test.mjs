import test from 'node:test';
import assert from 'node:assert/strict';
import {query,transaction,closePostgresDatabase} from '../lib/db.mjs';
import {authStatement} from '../lib/auth-sql.mjs';

test('shared PostgreSQL interface and authentication SQL read-only smoke', {
 skip:process.env.PG06B_LIVE!=='1', timeout:60000
},async()=>{
 assert.equal(process.env.DB_DIALECT,'postgres');
 assert.equal(process.env.PG_MIGRATION_STAGING,'1');
 try {
  const [r]=await query('SELECT current_user AS username, current_database() AS db');
  assert.equal(r.username,'sasta_pg_runtime');
  assert.equal(r.db,'sasta_tengo');
  await transaction(async connection=>{
   await connection.query('SET TRANSACTION READ ONLY');
   const [a]=await query('SELECT pg_backend_pid() AS pid');
   const [b]=await query('SELECT pg_backend_pid() AS pid',[],connection);
   assert.equal(a.pid,b.pid);
   // Parse/plan each authentication statement without executing it.
   // Requires the isolated validation tables and read/write grants.
   const values={admin:['0'.repeat(64)],user:['synthetic@example.invalid'],create:['0'.repeat(64),'1'],deleteOwned:['0'.repeat(64),'1'],deleteToken:['0'.repeat(64)],list:['1'],revokeLookup:['1'],cleanRate:[],cleanSessions:[],rateUpsert:['0'.repeat(64)],rateRead:['0'.repeat(64)]};
   for(const [name,args] of Object.entries(values)){
    // EXPLAIN without ANALYZE never executes the DML.
    await query('EXPLAIN '+authStatement(name),args,connection);
   }
  });
 }finally{await closePostgresDatabase();}
});
