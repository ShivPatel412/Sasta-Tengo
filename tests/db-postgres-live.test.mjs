// Explicit integration test: no persistent data or DDL changes.
// Run with PG06A_LIVE=1 and a restricted login member of sasta_pg_app.
import test from 'node:test';
import assert from 'node:assert/strict';
import {openPostgresAdapter} from '../lib/db-postgres.mjs';

test('PG-06A real PostgreSQL adapter, privileges and transactions', {
  skip: process.env.PG06A_LIVE !== '1',
  timeout: 60000
}, async () => {
  const schema=process.env.PGAPP_SCHEMA || 'sasta';
  const db=await openPostgresAdapter();
  try {
    const [info]=await db.query(
      "SELECT current_database() AS database, current_setting('TimeZone') AS timezone, pg_has_role(current_user,'sasta_pg_app','MEMBER') AS app_member, has_schema_privilege(current_user,$1,'USAGE') AS schema_usage, has_schema_privilege(current_user,$1,'CREATE') AS schema_create, (SELECT rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls FROM pg_roles WHERE rolname=current_user) AS privileged",
      [schema]
    );
    assert.equal(info.database,process.env.PGDATABASE);
    assert.equal(info.timezone,'UTC');
    assert.equal(info.app_member,true);
    assert.equal(info.schema_usage,true);
    assert.equal(info.schema_create,false);
    assert.equal(info.privileged,false);
    const input="synthetic ' value";
    const [row]=await db.query('SELECT $1::text AS value, $2::bigint AS id, $3::numeric AS amount',[input,'9007199254740993','12.3400']);
    assert.equal(row.value,input);
    assert.equal(row.id,'9007199254740993');
    assert.equal(row.amount,'12.3400');
    await db.transaction(async client => {
      await client.query('SET TRANSACTION READ ONLY');
      const [a]=await db.query('SELECT pg_backend_pid() AS pid');
      const b=await client.query('SELECT pg_backend_pid() AS pid');
      assert.equal(a.pid,b.rows[0].pid);
    });
    await assert.rejects(db.transaction(async client=>{
      await client.query('SET TRANSACTION READ ONLY');
      await db.query('SELECT 1');
      throw new Error('synthetic rollback');
    }),/synthetic rollback/);
    const [alive]=await db.query('SELECT 1 AS ok');
    assert.equal(alive.ok,1);
  } finally {await db.close();}
});
