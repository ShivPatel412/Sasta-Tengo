import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import mysql from 'mysql2/promise';
import {
  applyMigrations,
  baselinePre020,
  inspectMigrationPlan,
  loadMigrationFile
} from '../lib/migration-runner.mjs';

const dbHost = process.env.P5D_DB_HOST || 'p5d-mysql';
const dbPassword = process.env.P5D_DB_PASSWORD;
assert.ok(dbPassword && !dbHost.includes('master'), 'Isolated disposable MySQL host/password required');

const scriptsDir = resolve(import.meta.dirname, '../scripts');
const cfg = { host: dbHost, port: 3306, user: 'root', password: dbPassword, dateStrings: true };

async function connect(database) {
  return mysql.createConnection({ ...cfg, database });
}

const results = {};

// 1. Clean installation (000..040 on empty DB -> 93 app tables + next_schema_migrations = 94)
{
  const conn = await connect('p5d_fresh');
  const planBefore = await inspectMigrationPlan(conn, { scriptsDir, from: '000', to: '040' });
  assert.equal(planBefore.length, 35);
  assert.ok(planBefore.every(i => i.ledgerStatus === 'pending'));

  const res = await applyMigrations(conn, { scriptsDir, from: '000', to: '040' });
  assert.equal(res.applied.length, 35);
  assert.equal(res.skipped.length, 0);

  const [tbls] = await conn.query('SHOW TABLES');
  assert.equal(tbls.length, 94);
  results.cleanInstall = { tables: tbls.length, applied: res.applied.length };
  await conn.end();
}

// 2. Real restored 41-table production snapshot upgrade (baselinePre020 -> 020..040 -> 102 tables incl ledger)
{
  const conn = await connect('p5d_clone');
  const [preTbls] = await conn.query('SHOW TABLES');
  assert.equal(preTbls.length, 41);

  const [[{ projCount }]] = await conn.query('SELECT COUNT(*) AS projCount FROM projects');
  const [[{ photoCount }]] = await conn.query('SELECT COUNT(*) AS photoCount FROM studio_photos');

  // Cannot apply 020 without baseline
  await assert.rejects(
    applyMigrations(conn, { scriptsDir, from: '020', to: '040' }),
    /Sequential migration guard/
  );

  const base = await baselinePre020(conn, { scriptsDir });
  assert.equal(base.recorded.length, 14);

  const upg = await applyMigrations(conn, { scriptsDir, from: '020', to: '040' });
  assert.equal(upg.applied.length, 21);

  const [postTbls] = await conn.query('SHOW TABLES');
  assert.equal(postTbls.length, 102); // 41 existing + 60 new + 1 next_schema_migrations

  const [[{ projAfter }]] = await conn.query('SELECT COUNT(*) AS projAfter FROM projects');
  const [[{ photoAfter }]] = await conn.query('SELECT COUNT(*) AS photoAfter FROM studio_photos');
  assert.equal(projAfter, projCount);
  assert.equal(photoAfter, photoCount);

  // 3. Repeated execution is idempotent via ledger (0 applied, 21 skipped, 0 duplicate DDL errors)
  const rerun = await applyMigrations(conn, { scriptsDir, from: '020', to: '040' });
  assert.equal(rerun.applied.length, 0);
  assert.equal(rerun.skipped.length, 21);

  // 4. Modified previously applied migration checksum detection
  const tmpScripts = mkdtempSync(join(tmpdir(), 'p5d-tamper-'));
  try {
    cpSync(scriptsDir, tmpScripts, { recursive: true });
    const f023 = join(tmpScripts, '023-crm-sales-leads.sql');
    writeFileSync(f023, `${readFileSync(f023, 'utf8')}\n-- tampered comment\n`);
    await assert.rejects(
      applyMigrations(conn, { scriptsDir: tmpScripts, from: '020', to: '040' }),
      /Checksum mismatch/
    );
  } finally {
    rmSync(tmpScripts, { recursive: true, force: true });
  }

  // 5. Concurrent migration lock test (second session cannot run while lock held)
  const conn2 = await connect('p5d_clone');
  try {
    const [[lockRow]] = await conn.query("SELECT GET_LOCK('sasta_schema_migration', 2) AS acq");
    assert.equal(Number(lockRow.acq), 1);
    await assert.rejects(
      applyMigrations(conn2, { scriptsDir, from: '020', to: '040', lockTimeoutSec: 0 }),
      /another migration run is active/
    );
    await conn.query("SELECT RELEASE_LOCK('sasta_schema_migration')");
  } finally {
    await conn2.end();
  }

  results.prodSnapshotUpgrade = {
    preTables: preTbls.length,
    baselineRecorded: base.recorded.length,
    applied: upg.applied.length,
    postTables: postTbls.length,
    rerunSkipped: rerun.skipped.length,
    tamperBlocked: true,
    concurrencyBlocked: true
  };
  await conn.end();
}

// 6. Interrupted migration crash recovery + unledgered state rejection
{
  const conn = await connect('p5d_clone');
  // Simulate an interrupted 027 on a dedicated isolated partial DB restored from snapshot
  const partConn = await connect('p5d_partial');
  await baselinePre020(partConn, { scriptsDir });
  await applyMigrations(partConn, { scriptsDir, from: '020', to: '026' });

  // Simulate DDL implicit commit: run statement 0 of 027 (ALTER TABLE next_workspace_tasks) and crash leaving status='applying', applied_statements=0
  const m027 = await loadMigrationFile(scriptsDir, '027-md03-tasks.sql');
  await partConn.query(m027.statements[0]);
  await partConn.execute(
    `INSERT INTO next_schema_migrations (id, filename, checksum_sha256, status, applied_statements, total_statements, started_at, error_message)
     VALUES ('027', ?, ?, 'applying', 0, ?, UTC_TIMESTAMP(3), 'Simulated crash mid-DDL')`,
    [m027.filename, m027.checksum, m027.statements.length]
  );

  // Normal apply MUST refuse silent skip or continuation
  await assert.rejects(
    applyMigrations(partConn, { scriptsDir, from: '020', to: '040', recover: false }),
    /Interrupted\/partial migration/
  );

  // Explicit --recover completes statement 1..end of 027 (handling DDL duplicate column on stmt 0 safely) and finishes 028..040
  const rec = await applyMigrations(partConn, { scriptsDir, from: '020', to: '040', recover: true });
  assert.equal(rec.applied[0].id, '027');
  assert.equal(rec.applied[0].recovered, true);
  assert.equal(rec.applied.length, 14); // 027..040

  const [partTbls] = await partConn.query('SHOW TABLES');
  assert.equal(partTbls.length, 102);

  // Unledgered partial DB guard: 022 column exists without ledger entry -> refuses silent acceptance
  const unledgConn = await connect('p5d_unledgered');
  await baselinePre020(unledgConn, { scriptsDir });
  await applyMigrations(unledgConn, { scriptsDir, from: '020', to: '021' });
  await unledgConn.query('ALTER TABLE contacts ADD COLUMN is_manual TINYINT UNSIGNED NOT NULL DEFAULT 0');
  await assert.rejects(
    applyMigrations(unledgConn, { scriptsDir, from: '020', to: '040' }),
    /Unledgered state guard failed for 022/
  );

  results.interruptedAndUnledgered = {
    interruptedBlockedByDefault: true,
    recoveredFrom027To040: rec.applied.length,
    recoveredTotalTables: partTbls.length,
    unledgeredBlocked: true
  };

  await partConn.end();
  await unledgConn.end();
  await conn.end();
}

console.log(JSON.stringify({ status: 'PASS', ...results }, null, 2));
