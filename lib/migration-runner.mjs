import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export const ORDERED_MIGRATIONS = [
  '000-fresh-portfolio.sql',
  '001-next-support.sql',
  '002-dashboard-appearance.sql',
  '003-project-automation.sql',
  '004-control-snapshot.sql',
  '006-workspace-management.sql',
  '007-lead-conversations.sql',
  '010-v7-intake.sql',
  '011-v7-framing.sql',
  '012-shiv-whatsapp-leads.sql',
  '014-rsvps.sql',
  '016-phase4-automation.sql',
  '017-phase4-notifications.sql',
  '019-phase4-monitoring.sql',
  '020-master-notification-reads.sql',
  '021-master-project-order-index.sql',
  '022-crm-manual-contacts.sql',
  '023-crm-sales-leads.sql',
  '024-crm-appointments.sql',
  '025-crm-notes.sql',
  '026-crm-automation.sql',
  '027-md03-tasks.sql',
  '028-md04-projects.sql',
  '029-md05-experience.sql',
  '030-md06-gaming-studio.sql',
  '031-md08-job-hunter.sql',
  '032-md09-master-settings.sql',
  '033-md10-idea-vault.sql',
  '034-md11-knowledge-base.sql',
  '035-md12-ai-model-lab.sql',
  '036-md15-prompt-library.sql',
  '037-md13-business-hub.sql',
  '038-md14-personal-roadmap.sql',
  '039-md16-server-control.sql',
  '040-md17-automation-center.sql'
].map(filename => ({ id: filename.slice(0, 3), filename }));

export const PRE_020_REQUIRED_TABLES = [
  'users',
  'projects',
  'project_types',
  'experience',
  'contacts',
  'appointments',
  'next_sessions',
  'next_workspace_tasks',
  'next_control_snapshot',
  'next_automation_executions',
  'next_system_notifications'
];

export const MIGRATION_CONTRACTS = {
  '020': {
    preconditions: { tables: ['users'] },
    postconditions: { tables: ['next_master_notification_reads'] }
  },
  '021': {
    preconditions: { tables: ['projects'] },
    absentBefore: { indexes: [['projects', 'md01_projects_updated']] },
    postconditions: { indexes: [['projects', 'md01_projects_updated']] }
  },
  '022': {
    preconditions: { tables: ['contacts'] },
    absentBefore: { columns: [['contacts', 'is_manual']] },
    postconditions: { columns: [['contacts', 'is_manual']] }
  },
  '023': {
    preconditions: { tables: ['contacts'] },
    postconditions: { tables: ['next_crm_leads', 'next_crm_lead_sources', 'next_crm_activity'] }
  },
  '024': {
    preconditions: { tables: ['appointments'] },
    absentBefore: {
      columns: [['appointments', 'contact_id'], ['appointments', 'lead_id'], ['appointments', 'version']],
      indexes: [['appointments', 'appointments_contact'], ['appointments', 'appointments_lead_id']]
    },
    postconditions: {
      tables: ['next_crm_appointment_events'],
      columns: [['appointments', 'contact_id'], ['appointments', 'lead_id'], ['appointments', 'meeting_type'], ['appointments', 'meeting_location'], ['appointments', 'meeting_url'], ['appointments', 'duration_minutes'], ['appointments', 'version']],
      indexes: [['appointments', 'appointments_contact'], ['appointments', 'appointments_lead_id']]
    }
  },
  '025': {
    preconditions: { tables: ['users'] },
    postconditions: { tables: ['next_crm_notes'] }
  },
  '026': {
    preconditions: { tables: ['users'] },
    postconditions: { tables: ['next_crm_reminders'] }
  },
  '027': {
    preconditions: { tables: ['next_workspace_tasks'] },
    absentBefore: {
      columns: [['next_workspace_tasks', 'project_id'], ['next_workspace_tasks', 'recurrence_key']],
      indexes: [['next_workspace_tasks', 'uniq_task_recurrence_key']]
    },
    postconditions: {
      tables: ['next_task_subtasks', 'next_task_dependencies', 'next_task_time_entries', 'next_task_saved_filters', 'next_system_notifications'],
      columns: [['next_workspace_tasks', 'project_id'], ['next_workspace_tasks', 'lead_id'], ['next_workspace_tasks', 'category'], ['next_workspace_tasks', 'tags'], ['next_workspace_tasks', 'start_date'], ['next_workspace_tasks', 'estimated_minutes'], ['next_workspace_tasks', 'completed_at'], ['next_workspace_tasks', 'recurrence_rule'], ['next_workspace_tasks', 'recurrence_parent_id'], ['next_workspace_tasks', 'recurrence_key']],
      indexes: [['next_workspace_tasks', 'uniq_task_recurrence_key'], ['next_workspace_tasks', 'idx_tasks_due'], ['next_workspace_tasks', 'idx_tasks_project'], ['next_workspace_tasks', 'idx_tasks_lead']]
    }
  },
  '028': {
    preconditions: { tables: ['next_workspace_tasks'], columns: [['next_workspace_tasks', 'project_id']] },
    absentBefore: {
      columns: [['next_workspace_tasks', 'workspace_id'], ['next_workspace_tasks', 'milestone_id']],
      indexes: [['next_workspace_tasks', 'idx_tasks_workspace']]
    },
    postconditions: {
      tables: ['next_project_workspaces', 'next_project_phases', 'next_project_milestones', 'next_project_events'],
      columns: [['next_workspace_tasks', 'workspace_id'], ['next_workspace_tasks', 'phase_id'], ['next_workspace_tasks', 'milestone_id']],
      indexes: [['next_workspace_tasks', 'idx_tasks_workspace']]
    }
  },
  '029': { preconditions: { tables: ['experience'] }, postconditions: { tables: ['next_experience_profiles'] } },
  '030': { preconditions: { tables: ['users'] }, postconditions: { tables: ['next_gaming_sources', 'next_gaming_reel_reviews'] } },
  '031': { preconditions: { tables: ['users'] }, postconditions: { tables: ['next_job_tracker_jobs', 'next_job_resumes', 'next_job_drafts', 'next_job_interviews'] } },
  '032': { preconditions: { tables: ['users'] }, postconditions: { tables: ['next_master_user_settings'] } },
  '033': { preconditions: { tables: ['users'] }, postconditions: { tables: ['next_ideas', 'next_idea_conversations', 'next_idea_documents', 'next_idea_resources', 'next_idea_roadmap_items', 'next_idea_reminders', 'next_idea_revisions'] } },
  '034': { preconditions: { tables: ['users'] }, postconditions: { tables: ['next_kb_collections', 'next_kb_documents', 'next_kb_links', 'next_kb_revisions'] } },
  '035': { preconditions: { tables: ['users'] }, postconditions: { tables: ['next_ai_runtimes', 'next_ai_models', 'next_ai_runs', 'next_ai_benchmarks', 'next_ai_evaluations'] } },
  '036': { preconditions: { tables: ['users'] }, postconditions: { tables: ['next_prompt_collections', 'next_prompts', 'next_prompt_revisions', 'next_prompt_evaluations', 'next_prompt_links'] } },
  '037': { preconditions: { tables: ['users'] }, postconditions: { tables: ['next_businesses', 'next_business_offerings', 'next_business_ledger', 'next_business_goals', 'next_business_links'] } },
  '038': { preconditions: { tables: ['users'] }, postconditions: { tables: ['next_personal_goals', 'next_personal_milestones', 'next_learning_items', 'next_personal_skills', 'next_personal_habits', 'next_personal_habit_logs', 'next_personal_journal'] } },
  '039': { preconditions: { tables: ['users'] }, postconditions: { tables: ['next_server_backups', 'next_server_service_ops'] } },
  '040': { preconditions: { tables: ['users'] }, postconditions: { tables: ['next_automation_metadata', 'next_automation_audit'] } }
};

const RECOVERABLE_DDL_CODES = new Set(['ER_TABLE_EXISTS_ERROR', 'ER_DUP_FIELDNAME', 'ER_DUP_KEYNAME']);

export function splitSqlStatements(sql) {
  return sql
    .replace(/^\s*--.*$/gm, '')
    .split(';')
    .map(stmt => stmt.trim())
    .filter(Boolean);
}

export async function loadMigrationFile(scriptsDir, filename) {
  const fullPath = resolve(scriptsDir, filename);
  const content = await readFile(fullPath, 'utf8');
  const checksum = createHash('sha256').update(content, 'utf8').digest('hex');
  return { filename, checksum, statements: splitSqlStatements(content) };
}

export async function ensureLedgerTable(connection) {
  await connection.query(`
    CREATE TABLE IF NOT EXISTS next_schema_migrations (
      id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
      filename VARCHAR(160) NOT NULL,
      checksum_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      status ENUM('applying','applied','failed') NOT NULL,
      applied_statements INT UNSIGNED NOT NULL DEFAULT 0,
      total_statements INT UNSIGNED NOT NULL DEFAULT 0,
      started_at DATETIME(3) NOT NULL,
      applied_at DATETIME(3) NULL,
      execution_ms INT UNSIGNED NULL,
      error_message VARCHAR(500) NULL
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

async function currentSchemaObjects(connection) {
  const [tblRows] = await connection.query('SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()');
  const [colRows] = await connection.query('SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()');
  const [idxRows] = await connection.query('SELECT DISTINCT TABLE_NAME AS t, INDEX_NAME AS i FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE()');
  return {
    tables: new Set(tblRows.map(r => r.t)),
    columns: new Set(colRows.map(r => `${r.t}.${r.c}`)),
    indexes: new Set(idxRows.map(r => `${r.t}.${r.i}`))
  };
}

async function checkSpec(connection, spec, { expectPresent = true, label = 'schema check', migrationId }) {
  if (!spec) return;
  const schema = await currentSchemaObjects(connection);
  for (const tbl of spec.tables || []) {
    const has = schema.tables.has(tbl);
    if (expectPresent && !has) throw new Error(`${label} failed for ${migrationId}: missing table '${tbl}'`);
    if (!expectPresent && has) throw new Error(`${label} failed for ${migrationId}: unledgered table '${tbl}' already exists`);
  }
  for (const [tbl, col] of spec.columns || []) {
    const has = schema.columns.has(`${tbl}.${col}`);
    if (expectPresent && !has) throw new Error(`${label} failed for ${migrationId}: missing column '${tbl}.${col}'`);
    if (!expectPresent && has) throw new Error(`${label} failed for ${migrationId}: unledgered column '${tbl}.${col}' already exists`);
  }
  for (const [tbl, idx] of spec.indexes || []) {
    const has = schema.indexes.has(`${tbl}.${idx}`);
    if (expectPresent && !has) throw new Error(`${label} failed for ${migrationId}: missing index '${tbl}.${idx}'`);
    if (!expectPresent && has) throw new Error(`${label} failed for ${migrationId}: unledgered index '${tbl}.${idx}' already exists`);
  }
}

export async function withMigrationLock(connection, { lockName = 'sasta_schema_migration', timeoutSec = 2 } = {}, fn) {
  const [[row]] = await connection.query('SELECT GET_LOCK(?, ?) AS acquired', [lockName, timeoutSec]);
  if (Number(row?.acquired) !== 1) {
    throw new Error(`Could not acquire migration lock '${lockName}'; another migration run is active.`);
  }
  try {
    return await fn();
  } finally {
    await connection.query('SELECT RELEASE_LOCK(?)', [lockName]).catch(() => {});
  }
}

async function readLedgerMap(connection) {
  const [exists] = await connection.query("SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'next_schema_migrations'");
  if (!exists.length) return new Map();
  const [rows] = await connection.query('SELECT * FROM next_schema_migrations ORDER BY id');
  return new Map(rows.map(r => [r.id, r]));
}

export function resolveMigrationSlice(from = '020', to = '040') {
  const fromIdx = ORDERED_MIGRATIONS.findIndex(m => m.id === from);
  const toIdx = ORDERED_MIGRATIONS.findIndex(m => m.id === to);
  if (fromIdx === -1 || toIdx === -1 || fromIdx > toIdx) {
    throw new Error(`Invalid migration range '${from}'..'${to}'`);
  }
  return ORDERED_MIGRATIONS.slice(fromIdx, toIdx + 1);
}

export async function inspectMigrationPlan(connection, { scriptsDir, from = '020', to = '040' }) {
  const slice = resolveMigrationSlice(from, to);
  const ledger = await readLedgerMap(connection);
  const items = [];
  for (const mig of slice) {
    const file = await loadMigrationFile(scriptsDir, mig.filename);
    const existing = ledger.get(mig.id);
    if (existing && existing.status === 'applied' && existing.checksum_sha256 !== file.checksum) {
      throw new Error(`Modified migration detected for already-applied '${mig.id}' (${mig.filename})`);
    }
    items.push({
      id: mig.id,
      filename: mig.filename,
      checksum: file.checksum,
      totalStatements: file.statements.length,
      ledgerStatus: existing?.status || 'pending',
      appliedStatements: existing?.applied_statements ?? 0,
      appliedAt: existing?.applied_at || null
    });
  }
  return items;
}

export async function baselinePre020(connection, { scriptsDir, lockTimeoutSec = 2 } = {}) {
  return withMigrationLock(connection, { timeoutSec: lockTimeoutSec }, async () => {
    await ensureLedgerTable(connection);
    const schema = await currentSchemaObjects(connection);
    for (const reqTbl of PRE_020_REQUIRED_TABLES) {
      if (!schema.tables.has(reqTbl)) {
        throw new Error(`Cannot record pre-020 baseline: required baseline table '${reqTbl}' is missing.`);
      }
    }
    const ledger = await readLedgerMap(connection);
    const pre020 = resolveMigrationSlice('000', '019');
    const recorded = [];
    for (const mig of pre020) {
      const file = await loadMigrationFile(scriptsDir, mig.filename);
      const existing = ledger.get(mig.id);
      if (existing) {
        if (existing.status !== 'applied' || existing.checksum_sha256 !== file.checksum) {
          throw new Error(`Baseline conflict on '${mig.id}': status=${existing.status}`);
        }
        continue;
      }
      await connection.execute(
        `INSERT INTO next_schema_migrations
         (id, filename, checksum_sha256, status, applied_statements, total_statements, started_at, applied_at, execution_ms, error_message)
         VALUES (?, ?, ?, 'applied', ?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3), 0, NULL)`,
        [mig.id, mig.filename, file.checksum, file.statements.length, file.statements.length]
      );
      recorded.push(mig.id);
    }
    return { recorded };
  });
}

export async function applyMigrations(connection, { scriptsDir, from = '020', to = '040', recover = false, lockTimeoutSec = 2 } = {}) {
  return withMigrationLock(connection, { timeoutSec: lockTimeoutSec }, async () => {
    await ensureLedgerTable(connection);
    const ledger = await readLedgerMap(connection);

    // Integrity check: verify checksums of every previously applied migration known to the manifest
    for (const mig of ORDERED_MIGRATIONS) {
      const existing = ledger.get(mig.id);
      if (existing && existing.status === 'applied') {
        const file = await loadMigrationFile(scriptsDir, mig.filename);
        if (existing.checksum_sha256 !== file.checksum) {
          throw new Error(`Checksum mismatch for already-applied migration '${mig.id}' (${mig.filename}). Refusing execution.`);
        }
      }
    }

    const slice = resolveMigrationSlice(from, to);
    const firstIdxInManifest = ORDERED_MIGRATIONS.findIndex(m => m.id === from);
    if (firstIdxInManifest > 0) {
      const priorId = ORDERED_MIGRATIONS[firstIdxInManifest - 1].id;
      const priorEntry = ledger.get(priorId);
      if (!priorEntry || priorEntry.status !== 'applied') {
        // Require pre-020 table verification if 'from' === '020' without prior ledger row? Prefer explicit baseline!
        throw new Error(`Sequential migration guard: prerequisite '${priorId}' is not marked 'applied' in next_schema_migrations.`);
      }
    }

    const applied = [];
    const skipped = [];

    for (const mig of slice) {
      const file = await loadMigrationFile(scriptsDir, mig.filename);
      const contract = MIGRATION_CONTRACTS[mig.id];
      const existing = ledger.get(mig.id);

      if (existing?.status === 'applied') {
        await checkSpec(connection, contract?.postconditions, { expectPresent: true, label: 'Postcondition verification', migrationId: mig.id });
        skipped.push(mig.id);
        continue;
      }

      if (existing && (existing.status === 'applying' || existing.status === 'failed')) {
        if (!recover) {
          throw new Error(
            `Interrupted/partial migration '${mig.id}' detected (status=${existing.status}, applied_statements=${existing.applied_statements}/${existing.total_statements}). ` +
            `Run with recovery mode after inspecting schema state.`
          );
        }
        if (existing.checksum_sha256 !== file.checksum) {
          throw new Error(`Checksum mismatch during recovery of '${mig.id}'.`);
        }
      } else {
        await checkSpec(connection, contract?.preconditions, { expectPresent: true, label: 'Precondition check', migrationId: mig.id });
        await checkSpec(connection, contract?.absentBefore, { expectPresent: false, label: 'Unledgered state guard', migrationId: mig.id });
      }

      const resumeFrom = existing ? Number(existing.applied_statements) : 0;
      const started = performance.now();

      await connection.execute(
        `INSERT INTO next_schema_migrations
         (id, filename, checksum_sha256, status, applied_statements, total_statements, started_at, applied_at, execution_ms, error_message)
         VALUES (?, ?, ?, 'applying', ?, ?, UTC_TIMESTAMP(3), NULL, NULL, NULL)
         ON DUPLICATE KEY UPDATE status='applying', error_message=NULL`,
        [mig.id, mig.filename, file.checksum, resumeFrom, file.statements.length]
      );

      try {
        for (let i = resumeFrom; i < file.statements.length; i++) {
          await connection.execute('UPDATE next_schema_migrations SET applied_statements=? WHERE id=?', [i, mig.id]);
          try {
            await connection.query(file.statements[i]);
          } catch (stmtErr) {
            // In explicit crash recovery, the single interrupted statement i may have committed DDL before crash recorded i+1.
            if (recover && existing && i === resumeFrom && RECOVERABLE_DDL_CODES.has(stmtErr.code)) {
              // Allow advancing past statement i ONLY if full migration postconditions pass at completion.
            } else {
              throw stmtErr;
            }
          }
          await connection.execute('UPDATE next_schema_migrations SET applied_statements=? WHERE id=?', [i + 1, mig.id]);
        }

        await checkSpec(connection, contract?.postconditions, { expectPresent: true, label: 'Postcondition check', migrationId: mig.id });
        const durationMs = Math.max(1, Math.round(performance.now() - started));
        await connection.execute(
          `UPDATE next_schema_migrations
           SET status='applied', applied_statements=?, applied_at=UTC_TIMESTAMP(3), execution_ms=?, error_message=NULL
           WHERE id=?`,
          [file.statements.length, durationMs, mig.id]
        );
        ledger.set(mig.id, { id: mig.id, status: 'applied', checksum_sha256: file.checksum, applied_statements: file.statements.length });
        applied.push({ id: mig.id, filename: mig.filename, ms: durationMs, statements: file.statements.length, recovered: Boolean(existing) });
      } catch (err) {
        const msg = String(err.sqlMessage || err.message || err).slice(0, 495);
        await connection.execute("UPDATE next_schema_migrations SET status='failed', error_message=? WHERE id=?", [msg, mig.id]).catch(() => {});
        throw new Error(`Migration '${mig.id}' failed: ${msg}`);
      }
    }

    return { applied, skipped };
  });
}
