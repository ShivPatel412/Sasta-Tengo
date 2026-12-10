import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  ORDERED_MIGRATIONS,
  applyMigrations,
  inspectMigrationPlan,
  resolveMigrationSlice,
  splitSqlStatements,
  withMigrationLock
} from '../lib/migration-runner.mjs';

test('migration manifest strictly includes 020 and 021 before 022..040', () => {
  const ids = ORDERED_MIGRATIONS.map(m => m.id);
  const idx020 = ids.indexOf('020');
  const idx021 = ids.indexOf('021');
  const idx022 = ids.indexOf('022');
  const idx040 = ids.indexOf('040');
  assert.ok(idx020 !== -1 && idx021 === idx020 + 1 && idx022 === idx021 + 1);
  assert.equal(resolveMigrationSlice('020', '040').length, idx040 - idx020 + 1);
  assert.throws(() => resolveMigrationSlice('040', '020'), /Invalid migration range/);
});

test('splitSqlStatements strips comment lines cleanly and keeps valid statements', () => {
  const stmts = splitSqlStatements('-- header comment\nCREATE TABLE a (id INT);\n-- middle\nALTER TABLE a ADD COLUMN b INT;');
  assert.equal(stmts.length, 2);
  assert.match(stmts[0], /^CREATE TABLE a/);
  assert.match(stmts[1], /^ALTER TABLE a/);
});

test('concurrent migration lock rejects acquisition when lock is held', async () => {
  const mockConn = {
    async query(sql) {
      if (sql.includes('GET_LOCK')) return [[{ acquired: 0 }]];
      return [[]];
    }
  };
  await assert.rejects(
    withMigrationLock(mockConn, { timeoutSec: 1 }, async () => {}),
    /another migration run is active/
  );
});

test('interrupted and tampered migrations are detected and blocked', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mig-test-'));
  try {
    writeFileSync(join(dir, '020-master-notification-reads.sql'), 'CREATE TABLE IF NOT EXISTS x (id INT);\n');
    const ledgerRows = [
      { id: '020', filename: '020-master-notification-reads.sql', checksum_sha256: '0'.repeat(64), status: 'applied', applied_statements: 1, total_statements: 1 }
    ];
    const mockConn = {
      async query(sql) {
        if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
        if (sql.includes('RELEASE_LOCK')) return [[]];
        if (sql.includes("TABLE_NAME = 'next_schema_migrations'")) return [[{ 1: 1 }]];
        if (sql.includes('FROM next_schema_migrations')) return [ledgerRows];
        return [[]];
      }
    };
    await assert.rejects(
      inspectMigrationPlan(mockConn, { scriptsDir: dir, from: '020', to: '020' }),
      /Modified migration detected/
    );

    const realDir = resolve(import.meta.dirname, '../scripts');
    const [item019, item026] = await inspectMigrationPlan({
      async query(sql) { return sql.includes("TABLE_NAME = 'next_schema_migrations'") ? [[]] : [[]]; }
    }, { scriptsDir: realDir, from: '019', to: '026' }).then(items => [items[0], items[items.length - 1]]);

    // 1. Out-of-order execution (missing prerequisite 026 before 027) is blocked
    const gapLedger = [
      { id: '019', filename: '019-phase4-monitoring.sql', checksum_sha256: item019.checksum, status: 'applied', applied_statements: 1, total_statements: 1 }
    ];
    const gapConn = {
      async query(sql) {
        if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
        if (sql.includes('RELEASE_LOCK')) return [[]];
        if (sql.includes("TABLE_NAME = 'next_schema_migrations'")) return [[{ 1: 1 }]];
        if (sql.includes('FROM next_schema_migrations')) return [gapLedger];
        return [[]];
      },
      async execute() { return [[]]; }
    };
    await assert.rejects(
      applyMigrations(gapConn, { scriptsDir: realDir, from: '027', to: '027', recover: false }),
      /Sequential migration guard/
    );

    // 2. Interrupted partial migration ('applying') is blocked without --recover
    const partialLedger = [
      { id: '026', filename: '026-crm-automation.sql', checksum_sha256: item026.checksum, status: 'applied', applied_statements: 1, total_statements: 1 },
      { id: '027', filename: '027-md03-tasks.sql', checksum_sha256: 'abc', status: 'applying', applied_statements: 1, total_statements: 6 }
    ];
    const partialConn = {
      async query(sql) {
        if (sql.includes('GET_LOCK')) return [[{ acquired: 1 }]];
        if (sql.includes('RELEASE_LOCK')) return [[]];
        if (sql.includes("TABLE_NAME = 'next_schema_migrations'")) return [[{ 1: 1 }]];
        if (sql.includes('FROM next_schema_migrations')) return [partialLedger];
        return [[]];
      },
      async execute() { return [[]]; }
    };
    await assert.rejects(
      applyMigrations(partialConn, { scriptsDir: realDir, from: '027', to: '027', recover: false }),
      /Interrupted\/partial migration/
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
