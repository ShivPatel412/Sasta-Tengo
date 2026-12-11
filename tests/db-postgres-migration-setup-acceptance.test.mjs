import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import {
  ORDERED_PG_MIGRATIONS,
  currentPgSchemaObjects,
  inspectPgMigrationPlan,
  withPgMigrationLock
} from '../lib/pg-migration-runner.mjs';
import { initializeFreshDatabase, adminRecord, createInitialAdmin } from '../lib/database-setup.mjs';

const RUN_LIVE = process.env.PG06B_MIGRATION_SETUP === '1';
const scriptsDir = path.resolve(import.meta.dirname, '..', 'scripts', 'postgresql');

test('PG-06B.14 PG Migration Runner & Database Setup Live Acceptance (sasta_pg05_val)', {
  skip: !RUN_LIVE,
  timeout: 120000
}, async () => {
  assert.equal(process.env.DB_DIALECT, 'postgres');
  assert.equal(process.env.PG_MIGRATION_STAGING, '1');
  assert.equal(process.env.PGAPP_SCHEMA, 'sasta_pg05_val');

  const pool = new pg.Pool({
    host: process.env.PGHOST || '127.0.0.1',
    port: Number(process.env.PGPORT || 5432),
    database: process.env.PGDATABASE,
    user: process.env.PGAPP_USER || process.env.PGUSER,
    password: process.env.PGAPP_PASSWORD || process.env.PGPASSWORD,
    max: 4
  });

  const c1 = await pool.connect();
  const c2 = await pool.connect();
  const suffix = randomBytes(6).toString('hex');
  const synthEmail = `pgsetup-${suffix}@example.invalid`;
  let cleanupDone = false;

  try {
    // Verify every catalogued migration was applied with its recorded checksum.
    const plan = await inspectPgMigrationPlan(c1, {
      scriptsDir, schema: 'sasta_pg05_val',
      from: ORDERED_PG_MIGRATIONS[0].id, to: ORDERED_PG_MIGRATIONS.at(-1).id,
    });
    assert.deepEqual(plan.map(migration => migration.id), ORDERED_PG_MIGRATIONS.map(migration => migration.id));
    assert.ok(plan.every(p => p.action === 'skip_applied' && p.recordedStatus === 'applied'));

    // 2. Verify schema inventory (>=102 tables: 101 app + ledger, plus any additional staged tables)
    const valObjs = await currentPgSchemaObjects(c1, 'sasta_pg05_val');
    assert.ok(valObjs.tables.size >= 102, `Expected >=102 tables in sasta_pg05_val, got ${valObjs.tables.size}`);
    assert.ok(valObjs.tables.has('next_schema_migrations'));

    const sastaObjs = await currentPgSchemaObjects(c1, 'sasta');
    assert.ok(sastaObjs.tables.size === 0 || sastaObjs.tables.size === 102, `Unexpected table count in sasta: ${sastaObjs.tables.size}`);

    // 3. Advisory lock contention check between 2 connections
    await withPgMigrationLock(c1, 'sasta_pg05_val_testlock', { timeoutMs: 500 }, async () => {
      await assert.rejects(
        () => withPgMigrationLock(c2, 'sasta_pg05_val_testlock', { timeoutMs: 120 }, async () => {}),
        /Could not acquire PostgreSQL migration advisory lock/
      );
    });

    // 4. initializeFreshDatabase refuses non-empty schema
    await assert.rejects(
      () => initializeFreshDatabase(c1, { schema: 'sasta_pg05_val' }),
      /Database is not empty/
    );

    // 5. Restricted role runtime DDL guard check
    await assert.rejects(
      () => c1.query('CREATE TABLE "sasta_pg05_val".forbidden_runtime_ddl (id int)'),
      err => err?.code === '42501'
    );

    // 6. createInitialAdmin inserts in PG and blocks duplicate
    await c1.query('SET LOCAL search_path TO pg_catalog, sasta_pg05_val');
    const [{ count: existingUsers }] = (await c1.query('SELECT COUNT(*)::int AS count FROM sasta_pg05_val.users')).rows;
    if (existingUsers === 0) {
      const rec = await adminRecord(synthEmail, 'PG Setup Admin', 'Strong-Password-1234!');
      await c1.query('SET search_path TO pg_catalog, sasta_pg05_val');
      await createInitialAdmin(c1, rec);
      await assert.rejects(() => createInitialAdmin(c1, rec), /already exists/);
    }
  } finally {
    try {
      await c1.query('DELETE FROM sasta_pg05_val.users WHERE email = $1', [synthEmail]);
      const [{ cnt }] = (await c1.query('SELECT COUNT(*)::int AS cnt FROM sasta_pg05_val.users WHERE email = $1', [synthEmail])).rows;
      cleanupDone = Number(cnt) === 0;
    } finally {
      c1.release();
      c2.release();
      await pool.end();
    }
  }
  assert.equal(cleanupDone, true, 'All synthetic PG-06B.14 rows cleaned up');
});
