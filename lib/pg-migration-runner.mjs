import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

export const ORDERED_PG_MIGRATIONS = [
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
  '015-studio-tables.sql',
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
  '040-md17-automation-center.sql',
  '041-job-hunter-local.sql'
].map(filename => ({ id: filename.slice(0, 3), filename }));

export const PG_MIGRATION_CONTRACTS = {
  '000': {
    postconditions: {
      tables: ['users', 'services', 'project_types', 'projects', 'contacts', 'appointments', 'experience', 'education'],
      indexes: [['users', 'users_email_ci_unique'], ['projects', 'projects_category_ci_idx']],
      constraints: [['appointments', 'appointments_service_fk']]
    }
  },
  '001': {
    postconditions: { tables: ['next_sessions', 'next_rate_limits', 'next_mail_outbox', 'next_booking_mutex'] }
  },
  '002': {
    postconditions: { tables: ['next_dashboard_preferences'] }
  },
  '003': {
    postconditions: {
      tables: ['project_automation_drafts'],
      indexes: [['project_automation_drafts', 'project_automation_drafts_repository_ci_unique']]
    }
  },
  '004': {
    postconditions: { tables: ['next_control_snapshot'] }
  },
  '006': {
    postconditions: { tables: ['next_workspace_tasks', 'next_workflow_runs'] }
  },
  '007': {
    postconditions: { tables: ['next_lead_conversations'] }
  },
  '010': {
    postconditions: { tables: ['next_v7_source_requests'] }
  },
  '011': {
    postconditions: {
      tables: [
        'next_v7_framing_heads',
        'next_v7_framing_assets',
        'next_v7_framing_dossiers',
        'next_v7_framing_candidates',
        'next_v7_framing_events'
      ]
    }
  },
  '012': {
    postconditions: {
      tables: ['shiv_whatsapp_message_claims', 'shiv_whatsapp_leads'],
      triggers: [['shiv_whatsapp_leads', 'trg_shiv_whatsapp_leads_updated_at']]
    }
  },
  '014': {
    postconditions: { tables: ['next_rsvps'] }
  },
  '015': {
    postconditions: {
      tables: [
        'studio_album_photos',
        'studio_albums',
        'studio_drafts',
        'studio_job_events',
        'studio_jobs',
        'studio_photos',
        'studio_post_history',
        'studio_settings'
      ]
    }
  },
  '016': {
    postconditions: { tables: ['next_automation_executions'] }
  },
  '017': {
    preconditions: { tables: ['next_mail_outbox'] },
    postconditions: {
      tables: ['next_mail_dedup', 'next_mail_delivery_state', 'next_notification_preferences', 'next_system_notifications']
    }
  },
  '019': {
    postconditions: { tables: ['next_backend_health_history'] }
  },
  '020': {
    preconditions: { tables: ['users'] },
    postconditions: { tables: ['next_master_notification_reads'] }
  },
  '021': {
    preconditions: { tables: ['projects'] },
    postconditions: { indexes: [['projects', 'md01_projects_updated']] }
  },
  '022': {
    preconditions: { tables: ['contacts'] },
    postconditions: { columns: [['contacts', 'is_manual']] }
  },
  '023': {
    preconditions: { tables: ['contacts'] },
    postconditions: {
      tables: ['next_crm_leads', 'next_crm_lead_sources', 'next_crm_activity'],
      constraints: [['next_crm_lead_sources', 'next_crm_lead_sources_lead_id_fkey'], ['next_crm_activity', 'next_crm_activity_lead_id_fkey']]
    }
  },
  '024': {
    preconditions: { tables: ['appointments'] },
    postconditions: {
      tables: ['next_crm_appointment_events'],
      columns: [
        ['appointments', 'contact_id'],
        ['appointments', 'lead_id'],
        ['appointments', 'meeting_type'],
        ['appointments', 'meeting_location'],
        ['appointments', 'meeting_url'],
        ['appointments', 'duration_minutes'],
        ['appointments', 'version']
      ],
      indexes: [['appointments', 'appointments_contact'], ['appointments', 'appointments_lead_id']],
      constraints: [['next_crm_appointment_events', 'crm_appt_event_fk']]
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
    postconditions: {
      tables: ['next_task_subtasks', 'next_task_dependencies', 'next_task_time_entries', 'next_task_saved_filters', 'next_system_notifications'],
      columns: [
        ['next_workspace_tasks', 'project_id'],
        ['next_workspace_tasks', 'lead_id'],
        ['next_workspace_tasks', 'recurrence_key']
      ],
      indexes: [['next_workspace_tasks', 'uniq_task_recurrence_key'], ['next_workspace_tasks', 'idx_tasks_due']],
      constraints: [['next_workspace_tasks', 'next_workspace_tasks_status_check']]
    }
  },
  '028': {
    preconditions: { tables: ['next_workspace_tasks'] },
    postconditions: {
      tables: ['next_project_workspaces', 'next_project_phases', 'next_project_milestones', 'next_project_events'],
      columns: [['next_workspace_tasks', 'workspace_id'], ['next_workspace_tasks', 'phase_id'], ['next_workspace_tasks', 'milestone_id']],
      indexes: [['next_workspace_tasks', 'idx_tasks_workspace']]
    }
  },
  '029': {
    preconditions: { tables: ['experience'] },
    postconditions: { tables: ['next_experience_profiles'] }
  },
  '030': {
    preconditions: { tables: ['users'] },
    postconditions: { tables: ['next_gaming_sources', 'next_gaming_reel_reviews'] }
  },
  '031': {
    preconditions: { tables: ['users'] },
    postconditions: { tables: ['next_job_tracker_jobs', 'next_job_resumes', 'next_job_drafts', 'next_job_interviews'] }
  },
  '032': {
    preconditions: { tables: ['users'] },
    postconditions: { tables: ['next_master_user_settings'] }
  },
  '033': {
    preconditions: { tables: ['users'] },
    postconditions: {
      tables: [
        'next_ideas',
        'next_idea_conversations',
        'next_idea_documents',
        'next_idea_resources',
        'next_idea_roadmap_items',
        'next_idea_reminders',
        'next_idea_revisions'
      ]
    }
  },
  '034': {
    preconditions: { tables: ['next_ideas'] },
    postconditions: { tables: ['next_kb_collections', 'next_kb_documents', 'next_kb_links', 'next_kb_revisions'] }
  },
  '035': {
    preconditions: { tables: ['next_kb_documents'] },
    postconditions: { tables: ['next_ai_runtimes', 'next_ai_models', 'next_ai_runs', 'next_ai_benchmarks', 'next_ai_evaluations'] }
  },
  '036': {
    preconditions: { tables: ['next_ai_models'] },
    postconditions: { tables: ['next_prompt_collections', 'next_prompts', 'next_prompt_revisions', 'next_prompt_evaluations', 'next_prompt_links'] }
  },
  '037': {
    preconditions: { tables: ['next_crm_leads'] },
    postconditions: { tables: ['next_businesses', 'next_business_offerings', 'next_business_ledger', 'next_business_goals', 'next_business_links'] }
  },
  '038': {
    preconditions: { tables: ['next_business_goals'] },
    postconditions: {
      tables: [
        'next_personal_goals',
        'next_personal_milestones',
        'next_learning_items',
        'next_personal_skills',
        'next_personal_habits',
        'next_personal_habit_logs',
        'next_personal_journal'
      ]
    }
  },
  '039': {
    preconditions: { tables: ['users'] },
    postconditions: { tables: ['next_server_backups', 'next_server_service_ops'] }
  },
  '040': {
    preconditions: { tables: ['next_automation_executions'] },
    postconditions: { tables: ['next_automation_metadata', 'next_automation_audit'] }
  },
  '041': {
    preconditions: { tables: ['next_job_tracker_jobs', 'next_job_drafts', 'next_job_interviews', 'next_job_resumes'] },
    postconditions: {
      tables: ['job_hunter_jobs', 'job_hunter_scores', 'job_hunter_drafts', 'job_hunter_agent_tasks', 'job_hunter_reminders'],
      columns: [['job_hunter_jobs', 'application_notes']],
      indexes: [['job_hunter_jobs', 'job_hunter_follow_up_due'], ['job_hunter_jobs', 'job_hunter_jobs_created']],
      constraints: [['job_hunter_jobs', 'job_hunter_jobs_url_hash_key'], ['job_hunter_scores', 'job_hunter_scores_job_id_fkey'], ['job_hunter_drafts', 'job_hunter_drafts_job_id_kind_content_hash_key'], ['job_hunter_agent_tasks', 'job_hunter_agent_tasks_content_hash_key'], ['job_hunter_reminders', 'job_hunter_reminders_job_id_reminder_type_key']]
    }
  }
};

export function assertValidIdentifier(name, label = 'identifier') {
  if (typeof name !== 'string' || !/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/.test(name)) {
    throw new Error(`Invalid PostgreSQL ${label}: "${name}"`);
  }
  return name;
}

/** Split PostgreSQL script into statements while respecting strings, comments, and $tag$...$tag$ blocks. */
export function splitPgStatements(sql) {
  const statements = [];
  let buf = '';
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;
  let dollarTag = null;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (dollarTag) {
      if (sql.startsWith(dollarTag, i)) {
        buf += dollarTag;
        i += dollarTag.length - 1;
        dollarTag = null;
      } else {
        buf += ch;
      }
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === '-' && next === '-') {
        inLineComment = true;
        i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        i++;
        continue;
      }
      if (ch === '$') {
        const rest = sql.slice(i);
        const dm = rest.match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
        if (dm) {
          dollarTag = dm[0];
          buf += dollarTag;
          i += dollarTag.length - 1;
          continue;
        }
      }
    }
    if (ch === "'" && !inDouble) {
      if (inSingle && next === "'") {
        buf += "''";
        i++;
        continue;
      }
      inSingle = !inSingle;
      buf += ch;
      continue;
    }
    if (ch === '"' && !inSingle) {
      if (inDouble && next === '"') {
        buf += '""';
        i++;
        continue;
      }
      inDouble = !inDouble;
      buf += ch;
      continue;
    }
    if (ch === ';' && !inSingle && !inDouble) {
      if (buf.trim()) statements.push(buf.trim());
      buf = '';
      continue;
    }
    buf += ch;
  }
  if (buf.trim()) statements.push(buf.trim());
  return statements;
}

export function resolvePgMigrationSlice(from = '000', to = '040') {
  const fromIdx = ORDERED_PG_MIGRATIONS.findIndex(m => m.id === from);
  const toIdx = ORDERED_PG_MIGRATIONS.findIndex(m => m.id === to);
  if (fromIdx === -1) throw new Error(`Unknown PostgreSQL source migration id: ${from}`);
  if (toIdx === -1) throw new Error(`Unknown PostgreSQL target migration id: ${to}`);
  if (fromIdx > toIdx) throw new Error(`Invalid PostgreSQL migration range: ${from} > ${to}`);
  return ORDERED_PG_MIGRATIONS.slice(fromIdx, toIdx + 1);
}

export async function loadPgMigrationFile(scriptsDir, filename) {
  const raw = await readFile(resolve(scriptsDir, filename), 'utf8');
  const checksum = createHash('sha256').update(raw, 'utf8').digest('hex');
  const statements = splitPgStatements(raw);
  return { filename, raw, checksum, statements };
}

async function setSessionScope(client, schema, role) {
  const safeSchema = assertValidIdentifier(schema, 'schema');
  await client.query(`SET LOCAL search_path TO "${safeSchema}", public`);
  if (role) {
    const safeRole = assertValidIdentifier(role, 'role');
    await client.query(`SET LOCAL ROLE "${safeRole}"`);
  }
}

export async function currentPgSchemaObjects(client, schema) {
  const safeSchema = assertValidIdentifier(schema, 'schema');
  const { rows: tableRows } = await client.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = $1 AND table_type = 'BASE TABLE'`,
    [safeSchema]
  );
  const { rows: colRows } = await client.query(
    `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = $1`,
    [safeSchema]
  );
  const { rows: idxRows } = await client.query(
    `SELECT tablename AS table_name, indexname AS index_name FROM pg_indexes WHERE schemaname = $1`,
    [safeSchema]
  );
  const { rows: conRows } = await client.query(
    `SELECT c.relname AS table_name, con.conname AS constraint_name
     FROM pg_constraint con
     JOIN pg_class c ON c.oid = con.conrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = $1`,
    [safeSchema]
  );
  const { rows: trigRows } = await client.query(
    `SELECT c.relname AS table_name, t.tgname AS trigger_name
     FROM pg_trigger t
     JOIN pg_class c ON c.oid = t.tgrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = $1 AND NOT t.tgisinternal`,
    [safeSchema]
  );

  return {
    tables: new Set(tableRows.map(r => r.table_name)),
    columns: new Set(colRows.map(r => `${r.table_name}.${r.column_name}`)),
    indexes: new Set(idxRows.map(r => `${r.table_name}.${r.index_name}`)),
    constraints: new Set(conRows.map(r => `${r.table_name}.${r.constraint_name}`)),
    triggers: new Set(trigRows.map(r => `${r.table_name}.${r.trigger_name}`))
  };
}

async function checkPgSpec(client, schema, spec, { label, migrationId }) {
  if (!spec) return;
  const objs = await currentPgSchemaObjects(client, schema);
  for (const tbl of spec.tables || []) {
    if (!objs.tables.has(tbl)) {
      throw new Error(`${label} failed for migration ${migrationId}: missing table '${tbl}' in schema '${schema}'.`);
    }
  }
  for (const [tbl, col] of spec.columns || []) {
    if (!objs.columns.has(`${tbl}.${col}`)) {
      throw new Error(`${label} failed for migration ${migrationId}: missing column '${tbl}.${col}' in schema '${schema}'.`);
    }
  }
  for (const [tbl, idx] of spec.indexes || []) {
    if (!objs.indexes.has(`${tbl}.${idx}`)) {
      throw new Error(`${label} failed for migration ${migrationId}: missing index '${tbl}.${idx}' in schema '${schema}'.`);
    }
  }
  for (const [tbl, con] of spec.constraints || []) {
    if (!objs.constraints.has(`${tbl}.${con}`)) {
      throw new Error(`${label} failed for migration ${migrationId}: missing constraint '${tbl}.${con}' in schema '${schema}'.`);
    }
  }
  for (const [tbl, trig] of spec.triggers || []) {
    if (!objs.triggers.has(`${tbl}.${trig}`)) {
      throw new Error(`${label} failed for migration ${migrationId}: missing trigger '${tbl}.${trig}' in schema '${schema}'.`);
    }
  }
}

async function ensurePgLedgerTable(client, schema, role) {
  const safeSchema = assertValidIdentifier(schema, 'schema');
  await client.query('BEGIN');
  try {
    await setSessionScope(client, safeSchema, role);
    await client.query(`
      CREATE TABLE IF NOT EXISTS next_schema_migrations (
        id VARCHAR(16) PRIMARY KEY,
        filename VARCHAR(160) NOT NULL,
        checksum_sha256 CHAR(64) NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('applying', 'applied', 'failed')),
        applied_statements INTEGER NOT NULL DEFAULT 0,
        total_statements INTEGER NOT NULL DEFAULT 0,
        started_at TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        applied_at TIMESTAMPTZ(3) NULL,
        execution_ms DOUBLE PRECISION NULL,
        error_message VARCHAR(1000) NULL
      )
    `);
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sasta_pg_app') THEN
          REVOKE ALL ON next_schema_migrations FROM sasta_pg_app;
          GRANT SELECT ON next_schema_migrations TO sasta_pg_app;
        END IF;
      END
      $$
    `);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  }
}

async function readPgLedgerMap(client, schema) {
  const safeSchema = assertValidIdentifier(schema, 'schema');
  const { rows: existsRows } = await client.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name = 'next_schema_migrations'`,
    [safeSchema]
  );
  if (!existsRows.length) return new Map();
  const { rows } = await client.query(
    `SELECT id, filename, checksum_sha256, status, applied_statements, total_statements, execution_ms, error_message
     FROM "${safeSchema}".next_schema_migrations ORDER BY id ASC`
  );
  return new Map(rows.map(r => [r.id, r]));
}

export async function withPgMigrationLock(client, schema, { timeoutMs = 3000 } = {}, fn) {
  const lockKey = `sasta_pg_migration:${assertValidIdentifier(schema, 'schema')}`;
  const deadline = Date.now() + timeoutMs;
  let acquired = false;
  while (true) {
    const { rows } = await client.query('SELECT pg_try_advisory_lock(hashtext($1)) AS locked', [lockKey]);
    if (rows[0]?.locked === true) {
      acquired = true;
      break;
    }
    if (Date.now() >= deadline) {
      throw new Error(`Could not acquire PostgreSQL migration advisory lock for schema '${schema}' within ${timeoutMs}ms.`);
    }
    await new Promise(r => setTimeout(r, 50));
  }
  try {
    return await fn();
  } finally {
    if (acquired) {
      await client.query('SELECT pg_advisory_unlock(hashtext($1))', [lockKey]).catch(() => {});
    }
  }
}

export async function inspectPgMigrationPlan(client, { scriptsDir, schema = 'sasta', from = '000', to = '040' }) {
  const safeSchema = assertValidIdentifier(schema, 'schema');
  const ledger = await readPgLedgerMap(client, safeSchema);
  const slice = resolvePgMigrationSlice(from, to);
  const plan = [];
  for (const mig of slice) {
    const file = await loadPgMigrationFile(scriptsDir, mig.filename);
    const entry = ledger.get(mig.id);
    let action = 'apply';
    if (entry) {
      if (entry.status === 'applied') {
        action = entry.checksum_sha256 === file.checksum ? 'skip_applied' : 'conflict_modified_checksum';
      } else {
        action = `recover_${entry.status}`;
      }
    }
    plan.push({
      id: mig.id,
      filename: mig.filename,
      checksum: file.checksum,
      statements: file.statements.length,
      recordedStatus: entry?.status || null,
      action
    });
  }
  return plan;
}

export async function applyPgMigrations(
  client,
  { scriptsDir, schema = 'sasta', role = null, from = '000', to = '040', recover = false, dryRun = false, lockTimeoutMs = 3000 } = {}
) {
  const safeSchema = assertValidIdentifier(schema, 'schema');
  return withPgMigrationLock(client, safeSchema, { timeoutMs: lockTimeoutMs }, async () => {
    if (!dryRun) {
      await ensurePgLedgerTable(client, safeSchema, role);
    }

    const ledger = await readPgLedgerMap(client, safeSchema);

    // Integrity check: verify checksums of every previously applied migration known to manifest
    for (const mig of ORDERED_PG_MIGRATIONS) {
      const existing = ledger.get(mig.id);
      if (existing && existing.status === 'applied') {
        const file = await loadPgMigrationFile(scriptsDir, mig.filename);
        if (existing.checksum_sha256 !== file.checksum) {
          throw new Error(`Checksum mismatch for already-applied migration '${mig.id}' (${mig.filename}). Refusing execution.`);
        }
      }
    }

    const slice = resolvePgMigrationSlice(from, to);
    const firstIdx = ORDERED_PG_MIGRATIONS.findIndex(m => m.id === from);
    if (firstIdx > 0 && !dryRun) {
      const priorId = ORDERED_PG_MIGRATIONS[firstIdx - 1].id;
      const priorEntry = ledger.get(priorId);
      if (!priorEntry || priorEntry.status !== 'applied') {
        throw new Error(`Sequential migration guard: prerequisite '${priorId}' is not marked 'applied' in next_schema_migrations.`);
      }
    }

    if (dryRun) {
      const wouldApply = [];
      const skipped = [];
      await client.query('BEGIN');
      try {
        await setSessionScope(client, safeSchema, role);
        for (const mig of slice) {
          const file = await loadPgMigrationFile(scriptsDir, mig.filename);
          const contract = PG_MIGRATION_CONTRACTS[mig.id];
          const existing = ledger.get(mig.id);
          if (existing?.status === 'applied') {
            await checkPgSpec(client, safeSchema, contract?.postconditions, { label: 'Dry-run postcondition', migrationId: mig.id });
            skipped.push(mig.id);
            continue;
          }
          if (existing && !recover) {
            throw new Error(`Interrupted/failed migration '${mig.id}' detected (status=${existing.status}); pass recover=true.`);
          }
          await checkPgSpec(client, safeSchema, contract?.preconditions, { label: 'Dry-run precondition', migrationId: mig.id });
          for (const stmt of file.statements) {
            await client.query(stmt);
          }
          await checkPgSpec(client, safeSchema, contract?.postconditions, { label: 'Dry-run postcondition', migrationId: mig.id });
          wouldApply.push(mig.id);
        }
      } finally {
        await client.query('ROLLBACK').catch(() => {});
      }
      return { dryRun: true, wouldApply, skipped };
    }

    const applied = [];
    const skipped = [];

    for (const mig of slice) {
      const file = await loadPgMigrationFile(scriptsDir, mig.filename);
      const contract = PG_MIGRATION_CONTRACTS[mig.id];
      const existing = ledger.get(mig.id);

      if (existing?.status === 'applied') {
        await checkPgSpec(client, safeSchema, contract?.postconditions, { label: 'Postcondition verification', migrationId: mig.id });
        skipped.push(mig.id);
        continue;
      }

      if (existing && (existing.status === 'applying' || existing.status === 'failed')) {
        if (!recover) {
          throw new Error(
            `Interrupted/failed migration '${mig.id}' detected (status=${existing.status}, error=${existing.error_message || 'unknown'}). Pass recover=true after inspection.`
          );
        }
        if (existing.checksum_sha256 !== file.checksum) {
          throw new Error(`Checksum mismatch during recovery of '${mig.id}'.`);
        }
      } else {
        await checkPgSpec(client, safeSchema, contract?.preconditions, { label: 'Precondition check', migrationId: mig.id });
      }

      const started = performance.now();
      await client.query('BEGIN');
      let completedCount = 0;
      try {
        await setSessionScope(client, safeSchema, role);
        for (const stmt of file.statements) {
          await client.query(stmt);
          completedCount++;
        }
        await checkPgSpec(client, safeSchema, contract?.postconditions, { label: 'Postcondition check', migrationId: mig.id });
        const elapsed = Number((performance.now() - started).toFixed(2));
        await client.query(
          `INSERT INTO "${safeSchema}".next_schema_migrations
           (id, filename, checksum_sha256, status, applied_statements, total_statements, started_at, applied_at, execution_ms, error_message)
           VALUES ($1, $2, $3, 'applied', $4, $5, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3), $6, NULL)
           ON CONFLICT (id) DO UPDATE SET
             filename = EXCLUDED.filename,
             checksum_sha256 = EXCLUDED.checksum_sha256,
             status = 'applied',
             applied_statements = EXCLUDED.applied_statements,
             total_statements = EXCLUDED.total_statements,
             applied_at = CURRENT_TIMESTAMP(3),
             execution_ms = EXCLUDED.execution_ms,
             error_message = NULL`,
          [mig.id, mig.filename, file.checksum, completedCount, file.statements.length, elapsed]
        );
        await client.query('COMMIT');
        applied.push(mig.id);
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        const msg = String(err?.message || err).slice(0, 990);
        // Persist failure metadata in ledger cleanly after DDL rollback
        await client.query('BEGIN');
        try {
          await setSessionScope(client, safeSchema, role);
          await client.query(
            `INSERT INTO "${safeSchema}".next_schema_migrations
             (id, filename, checksum_sha256, status, applied_statements, total_statements, started_at, applied_at, execution_ms, error_message)
             VALUES ($1, $2, $3, 'failed', 0, $4, CURRENT_TIMESTAMP(3), NULL, NULL, $5)
             ON CONFLICT (id) DO UPDATE SET
               status = 'failed',
               applied_statements = 0,
               error_message = EXCLUDED.error_message`,
            [mig.id, mig.filename, file.checksum, file.statements.length, msg]
          );
          await client.query('COMMIT');
        } catch {
          await client.query('ROLLBACK').catch(() => {});
        }
        throw new Error(`Migration ${mig.id} (${mig.filename}) failed and rolled back cleanly: ${msg}`);
      }
    }

    return { dryRun: false, applied, skipped };
  });
}
