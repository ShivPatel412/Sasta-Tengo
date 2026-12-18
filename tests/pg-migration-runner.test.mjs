import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ORDERED_PG_MIGRATIONS,
  PG_MIGRATION_CONTRACTS,
  applyPgMigrations,
  assertValidIdentifier,
  inspectPgMigrationPlan,
  resolvePgMigrationSlice,
  splitPgStatements
} from '../lib/pg-migration-runner.mjs';

const pgScriptsDir = path.resolve(import.meta.dirname, '..', 'scripts', 'postgresql');

test('assertValidIdentifier accepts safe PG identifiers and rejects injection', () => {
  assert.equal(assertValidIdentifier('sasta_pg05_val', 'schema'), 'sasta_pg05_val');
  assert.throws(() => assertValidIdentifier('sasta; DROP SCHEMA public;', 'schema'), /Invalid PostgreSQL schema/);
  assert.throws(() => assertValidIdentifier('123bad', 'role'), /Invalid PostgreSQL role/);
  assert.throws(() => assertValidIdentifier('', 'schema'), /Invalid PostgreSQL schema/);
});

test('splitPgStatements preserves dollar-quoted trigger functions and ignores comments', () => {
  const sample = `
    -- leading comment
    CREATE OR REPLACE FUNCTION set_updated_at()
    RETURNS TRIGGER AS $$
    BEGIN
      NEW.updated_at := CURRENT_TIMESTAMP(0);
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
    /* block ; comment */
    CREATE TABLE IF NOT EXISTS t1 (id BIGINT PRIMARY KEY, msg TEXT DEFAULT 'a;b');
  `;
  const stmts = splitPgStatements(sample);
  assert.equal(stmts.length, 2);
  assert.match(stmts[0], /NEW\.updated_at := CURRENT_TIMESTAMP\(0\);/);
  assert.match(stmts[1], /DEFAULT 'a;b'/);
});

test('all 37 PostgreSQL migration scripts exist, cover 000-041, and define contracts', async () => {
  assert.equal(ORDERED_PG_MIGRATIONS.length, 37);
  assert.equal(resolvePgMigrationSlice().length, 36);
  assert.equal(resolvePgMigrationSlice('041', '041')[0].filename, '041-job-hunter-local.sql');
  const files = (await fs.readdir(pgScriptsDir)).filter(f => f.endsWith('.sql')).sort();
  assert.deepEqual(files, ORDERED_PG_MIGRATIONS.map(m => m.filename));
  const slice2040 = resolvePgMigrationSlice('020', '040');
  assert.equal(slice2040.length, 21);
  for (const m of ORDERED_PG_MIGRATIONS) {
    assert.ok(PG_MIGRATION_CONTRACTS[m.id], `Missing contract for migration ${m.id}`);
    const content = await fs.readFile(path.join(pgScriptsDir, m.filename), 'utf8');
    assert.ok(splitPgStatements(content).length >= 1, `Empty statements in ${m.filename}`);
  }
});

test('applyPgMigrations refuses lock timeout cleanly', async () => {
  const mockClient = {
    async query(sql) {
      if (sql.includes('pg_try_advisory_lock')) return { rows: [{ locked: false }] };
      throw new Error('Unexpected SQL: ' + sql);
    }
  };
  await assert.rejects(
    () => applyPgMigrations(mockClient, { scriptsDir: pgScriptsDir, schema: 'sasta_test', lockTimeoutMs: 60 }),
    /Could not acquire PostgreSQL migration advisory lock/
  );
});

test('inspectPgMigrationPlan detects tampered applied checksums', async () => {
  const mockClient = {
    async query(sql) {
      if (sql.includes("FROM information_schema.tables WHERE table_schema = $1 AND table_name = 'next_schema_migrations'")) {
        return { rows: [{ '?column?': 1 }] };
      }
      if (sql.includes('FROM "sasta_test".next_schema_migrations')) {
        return {
          rows: [
            { id: '000', filename: '000-fresh-portfolio.sql', checksum_sha256: '0'.repeat(64), status: 'applied', applied_statements: 1, total_statements: 1 }
          ]
        };
      }
      return { rows: [] };
    }
  };
  const plan = await inspectPgMigrationPlan(mockClient, { scriptsDir: pgScriptsDir, schema: 'sasta_test', from: '000', to: '001' });
  assert.equal(plan[0].action, 'conflict_modified_checksum');
  assert.equal(plan[1].action, 'apply');
});


test('041 preserves local Job Hunter contracts and restricts access', async () => {
  const sql = await fs.readFile(path.join(pgScriptsDir, '041-job-hunter-local.sql'), 'utf8');
  const stmts = splitPgStatements(sql);
  for (const table of PG_MIGRATION_CONTRACTS['041'].postconditions.tables) {
    assert.ok(stmts.some(s => s.toLowerCase().startsWith('create table '+table+' ')), table);
  }
  assert.match(sql, /application_notes text/);
  assert.match(sql, /unique \(job_id, kind, content_hash\)/i);
  assert.match(sql, /check \(requires_approval\)/i);
  assert.match(sql, /check \(not send_external_message\)/i);
  assert.equal((sql.match(/SET search_path FROM CURRENT/g) || []).length, 2);
  assert.doesNotMatch(sql, /public\.job_hunter_|service_role|\bDROP\s+TABLE\b/i);
  assert.match(sql, /REVOKE ALL ON FUNCTION .* FROM PUBLIC;/);
  assert.doesNotMatch(sql, /GRANT[^;]*\bDELETE\b/i);
});
