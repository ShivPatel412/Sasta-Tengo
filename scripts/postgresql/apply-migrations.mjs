import { resolve } from 'node:path';
import pg from 'pg';
import { applyPgMigrations, assertValidIdentifier, inspectPgMigrationPlan } from '../../lib/pg-migration-runner.mjs';

const args = new Set(process.argv.slice(2));
const valueOf = (flag, fallback) => {
  const idx = process.argv.indexOf(flag);
  return idx !== -1 && process.argv[idx + 1] ? process.argv[idx + 1] : fallback;
};

const scriptsDir = resolve(import.meta.dirname);
const from = valueOf('--from', '000');
const to = valueOf('--to', '040');
const schema = assertValidIdentifier(valueOf('--schema', process.env.PG_SCHEMA || 'sasta'), 'schema');
const role = valueOf('--role', process.env.PG_MIGRATION_ROLE || 'sasta_pg_migration');
const recover = args.has('--recover');
const dryRun = args.has('--dry-run');
const apply = args.has('--apply');

const pool = new pg.Pool({
  host: process.env.PGHOST || '127.0.0.1',
  port: Number(process.env.PGPORT || 5432),
  database: process.env.PGDATABASE || 'sasta_tengo',
  user: process.env.PGUSER || 'postgres_root',
  password: process.env.PGPASSWORD || undefined,
  max: 4
});

const client = await pool.connect();
try {
  if (!apply && !dryRun) {
    const plan = await inspectPgMigrationPlan(client, { scriptsDir, schema, from, to });
    console.log(JSON.stringify({ mode: 'plan', schema, from, to, items: plan }, null, 2));
  } else {
    if (apply && !dryRun && process.env.PG_MIGRATION_APPROVED !== '1') {
      throw new Error('Refusing execution: set PG_MIGRATION_APPROVED=1 to persist PostgreSQL migrations.');
    }
    const res = await applyPgMigrations(client, { scriptsDir, schema, role, from, to, recover, dryRun });
    console.log(JSON.stringify({ mode: dryRun ? 'dry_run' : 'apply', schema, role, from, to, recover, ...res }, null, 2));
  }
} catch (error) {
  console.error(error?.message || String(error));
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
