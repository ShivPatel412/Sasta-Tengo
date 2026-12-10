import { resolve } from 'node:path';
import { database } from '../lib/db.mjs';
import { applyMigrations, baselinePre020, inspectMigrationPlan } from '../lib/migration-runner.mjs';

const args = new Set(process.argv.slice(2));
const valueOf = (flag, fallback) => {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
};

const scriptsDir = resolve(import.meta.dirname);
const from = valueOf('--from', '020');
const to = valueOf('--to', '040');
const recover = args.has('--recover');

if (!args.has('--apply') && !args.has('--baseline-pre-020')) {
  const pool = database();
  const conn = await pool.getConnection();
  try {
    const plan = await inspectMigrationPlan(conn, { scriptsDir, from, to });
    console.log(JSON.stringify({ mode: 'plan', from, to, items: plan }, null, 2));
  } finally {
    conn.release();
    await pool.end();
  }
  process.exit(0);
}

if (process.env.MIGRATION_EXECUTION_APPROVED !== '1') {
  console.error('Refusing execution: set MIGRATION_EXECUTION_APPROVED=1 to apply or baseline migrations.');
  process.exit(1);
}

const pool = database();
const conn = await pool.getConnection();
try {
  if (args.has('--baseline-pre-020')) {
    const base = await baselinePre020(conn, { scriptsDir });
    console.log(JSON.stringify({ mode: 'baseline-pre-020', ...base }, null, 2));
  }
  if (args.has('--apply')) {
    const res = await applyMigrations(conn, { scriptsDir, from, to, recover });
    console.log(JSON.stringify({ mode: 'apply', from, to, recover, ...res }, null, 2));
  }
} catch (error) {
  console.error(error?.message || String(error));
  process.exitCode = 1;
} finally {
  conn.release();
  await pool.end();
}
