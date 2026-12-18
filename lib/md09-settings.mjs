import {jobHunterConfigured} from './job-hunter.mjs';
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { HttpError, query } from './db.mjs';
import { currentSessionToken, listSessions, revokeSession } from './auth.mjs';
import { affectedCount, dialectSql, isPg } from './dialect-sql.mjs';
import { normalizeWidgetLayout, overviewWidgets } from './master-widget-layout.mjs';

export const themeModes = ['light', 'dark', 'system'];
export const densityModes = ['comfortable', 'compact'];
export const dateFormats = ['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', 'DD MMM YYYY'];
export const settingCurrencies = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD'];
export const settingLanguages = ['en-IN', 'en-US', 'en-GB', 'hi-IN'];
export const severityLevels = ['info', 'warning', 'critical'];
export const exportScopes = ['settings', 'tasks', 'projects', 'experiences', 'jobs'];
export const moduleKeys = ['forms', 'crm', 'appointments', 'contacts', 'tasks', 'projects', 'experiences', 'funny-reels', 'gaming-v7', 'jobs'];
export const notificationCategoryKeys = ['crm', 'tasks', 'projects', 'jobs', 'gaming', 'system'];

function isValidTimeZone(tz) {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const settingsUpdateSchema = z.object({
  display_title: z.string().trim().max(120).optional(),
  bio_note: z.string().trim().max(500).optional(),
  theme_mode: z.enum(themeModes).optional(),
  density: z.enum(densityModes).optional(),
  reduced_motion: z.boolean().optional(),
  timezone: z.string().trim().min(1).max(64).refine(isValidTimeZone, 'Unsupported IANA timezone.').optional(),
  date_format: z.enum(dateFormats).optional(),
  currency: z.enum(settingCurrencies).optional(),
  language: z.enum(settingLanguages).optional(),
  hidden_modules: z.array(z.enum(moduleKeys)).max(moduleKeys.length).optional(),
  widget_layout: z.object({
    version: z.literal(1).optional(),
    order: z.array(z.string()).max(20).optional(),
    hidden: z.array(z.string()).max(20).optional(),
    density: z.enum(densityModes).optional()
  }).optional(),
  notification_categories: z.array(z.enum(notificationCategoryKeys)).max(notificationCategoryKeys.length).optional(),
  min_severity: z.enum(severityLevels).optional(),
  quiet_hours_start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM 24h time.').optional(),
  quiet_hours_end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM 24h time.').optional(),
  version: z.number().int().min(0).max(1000000).default(0)
}).strict();

function parseJson(val, fallback) {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'string') {
    try { return JSON.parse(val); } catch { return fallback; }
  }
  return val;
}

export function readPackageMeta() {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    return { name: pkg.name || 'shivpatel-portfolio', version: pkg.version || '0.1.0' };
  } catch {
    return { name: 'shivpatel-portfolio', version: '0.1.0' };
  }
}

export function buildIntegrationStatus(env = process.env) {
  return {
    github: Boolean(env.PROJECT_GITHUB_OWNER && env.PROJECT_AUTOMATION_KEY?.length >= 32),
    jobHunter: jobHunterConfigured(env),
    gaming: Boolean(env.STUDIO_N8N_WEBHOOK_KEY?.length >= 32 || (env.REELS_N8N_WEBHOOK_URL && env.REELS_N8N_WEBHOOK_AUTH)),
    whatsapp: env.NEXT_PUBLIC_LEADS_ENABLED === '1',
    mailDelivery: env.MAIL_DELIVERY_ENABLED === '1'
      ? 'Enabled'
      : 'Disabled (Safe Mode)',
    autoPublish: env.PROJECT_AUTOMATION_AUTO_PUBLISH === '1'
  };
}

export async function getMasterSettings(owner, { run = query, env = process.env, token = null } = {}) {
  const [[row], sessions] = await Promise.all([
    run(dialectSql(
      'SELECT * FROM next_master_user_settings WHERE owner_id = ?',
      'SELECT * FROM next_master_user_settings WHERE owner_id = $1',
      env
    ), [owner.id]),
    listSessions(owner.id, token, run).catch(() => [])
  ]);

  const settings = {
    display_title: row?.display_title || '',
    bio_note: row?.bio_note || '',
    theme_mode: row?.theme_mode || 'system',
    density: row?.density || 'comfortable',
    reduced_motion: Boolean(row?.reduced_motion),
    timezone: row?.timezone || 'Asia/Kolkata',
    date_format: row?.date_format || 'DD MMM YYYY',
    currency: row?.currency || 'INR',
    language: row?.language || 'en-IN',
    hidden_modules: parseJson(row?.hidden_modules, []),
    widget_layout: normalizeWidgetLayout(parseJson(row?.widget_layout, null)),
    notification_categories: parseJson(row?.notification_categories, notificationCategoryKeys),
    min_severity: row?.min_severity || 'info',
    quiet_hours_start: row?.quiet_hours_start || '22:00',
    quiet_hours_end: row?.quiet_hours_end || '08:00',
    version: row ? Number(row.version) : 0
  };

  const pkg = readPackageMeta();

  return {
    profile: { id: String(owner.id), name: owner.name, email: owner.email },
    settings,
    available_widgets: overviewWidgets,
    available_modules: moduleKeys,
    integrations: buildIntegrationStatus(env),
    sessions,
    system_info: {
      app_name: pkg.name,
      app_version: pkg.version,
      node_version: process.version,
      revision: env.SOURCE_REVISION || env.COMMIT_SHA || 'local-branch',
      read_only: env.MIGRATION_READ_ONLY !== '0',
      mail_delivery_enabled: env.MAIL_DELIVERY_ENABLED === '1'
    }
  };
}

export async function saveMasterSettings(ownerId, input, run = query) {
  const pg = isPg();
  const data = settingsUpdateSchema.parse(input);
  const [existing] = await run(dialectSql(
    'SELECT * FROM next_master_user_settings WHERE owner_id = ?',
    'SELECT * FROM next_master_user_settings WHERE owner_id = $1'
  ), [ownerId]);

  if (existing && data.version && Number(existing.version) !== data.version) {
    throw new HttpError(409, 'Settings were updated on another device. Reload before saving.');
  }

  const reducedMotionBool = data.reduced_motion !== undefined ? Boolean(data.reduced_motion) : Boolean(existing?.reduced_motion);
  const merged = {
    display_title: data.display_title ?? existing?.display_title ?? '',
    bio_note: data.bio_note ?? existing?.bio_note ?? '',
    theme_mode: data.theme_mode ?? existing?.theme_mode ?? 'system',
    density: data.density ?? existing?.density ?? 'comfortable',
    reduced_motion: pg ? reducedMotionBool : (reducedMotionBool ? 1 : 0),
    timezone: data.timezone ?? existing?.timezone ?? 'Asia/Kolkata',
    date_format: data.date_format ?? existing?.date_format ?? 'DD MMM YYYY',
    currency: data.currency ?? existing?.currency ?? 'INR',
    language: data.language ?? existing?.language ?? 'en-IN',
    hidden_modules: JSON.stringify(data.hidden_modules ?? parseJson(existing?.hidden_modules, [])),
    widget_layout: JSON.stringify(normalizeWidgetLayout(data.widget_layout ?? parseJson(existing?.widget_layout, null))),
    notification_categories: JSON.stringify(data.notification_categories ?? parseJson(existing?.notification_categories, notificationCategoryKeys)),
    min_severity: data.min_severity ?? existing?.min_severity ?? 'info',
    quiet_hours_start: data.quiet_hours_start ?? existing?.quiet_hours_start ?? '22:00',
    quiet_hours_end: data.quiet_hours_end ?? existing?.quiet_hours_end ?? '08:00'
  };

  if (!existing) {
    await run(dialectSql(`
      INSERT INTO next_master_user_settings (
        owner_id, display_title, bio_note, theme_mode, density, reduced_motion,
        timezone, date_format, currency, language, hidden_modules, widget_layout,
        notification_categories, min_severity, quiet_hours_start, quiet_hours_end,
        version, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())
    `, `
      INSERT INTO next_master_user_settings (
        owner_id, display_title, bio_note, theme_mode, density, reduced_motion,
        timezone, date_format, currency, language, hidden_modules, widget_layout,
        notification_categories, min_severity, quiet_hours_start, quiet_hours_end,
        version, created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13::jsonb, $14, $15, $16, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `), [
      ownerId, merged.display_title, merged.bio_note, merged.theme_mode, merged.density,
      merged.reduced_motion, merged.timezone, merged.date_format, merged.currency, merged.language,
      merged.hidden_modules, merged.widget_layout, merged.notification_categories,
      merged.min_severity, merged.quiet_hours_start, merged.quiet_hours_end
    ]);
    return { ok: true, version: 1 };
  }

  const res = await run(dialectSql(`
    UPDATE next_master_user_settings
    SET display_title=?, bio_note=?, theme_mode=?, density=?, reduced_motion=?,
        timezone=?, date_format=?, currency=?, language=?, hidden_modules=?, widget_layout=?,
        notification_categories=?, min_severity=?, quiet_hours_start=?, quiet_hours_end=?,
        version=version+1, updated_at=UTC_TIMESTAMP()
    WHERE owner_id=? AND version=?
  `, `
    UPDATE next_master_user_settings
    SET display_title=$1, bio_note=$2, theme_mode=$3, density=$4, reduced_motion=$5,
        timezone=$6, date_format=$7, currency=$8, language=$9, hidden_modules=$10::jsonb, widget_layout=$11::jsonb,
        notification_categories=$12::jsonb, min_severity=$13, quiet_hours_start=$14, quiet_hours_end=$15,
        version=version+1, updated_at=CURRENT_TIMESTAMP
    WHERE owner_id=$16 AND version=$17
    RETURNING owner_id
  `), [
    merged.display_title, merged.bio_note, merged.theme_mode, merged.density,
    merged.reduced_motion, merged.timezone, merged.date_format, merged.currency, merged.language,
    merged.hidden_modules, merged.widget_layout, merged.notification_categories,
    merged.min_severity, merged.quiet_hours_start, merged.quiet_hours_end,
    ownerId, Number(existing.version)
  ]);

  if (!affectedCount(res, pg)) throw new HttpError(409, 'Settings changed concurrently.');
  return { ok: true, version: Number(existing.version) + 1 };
}

export async function exportSelectedWorkspaceData(ownerId, scopesParam = 'settings', run = query) {
  const requested = String(scopesParam || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!requested.length || requested.some(s => !exportScopes.includes(s))) {
    throw new HttpError(422, `Select valid export scopes: ${exportScopes.join(', ')}.`);
  }
  const uniqueScopes = [...new Set(requested)];
  const bundle = { exported_at: new Date().toISOString(), scopes: uniqueScopes, data: {} };

  for (const scope of uniqueScopes) {
    if (scope === 'settings') {
      const rows = await run(dialectSql(
        'SELECT * FROM next_master_user_settings WHERE owner_id = ?',
        'SELECT * FROM next_master_user_settings WHERE owner_id = $1'
      ), [ownerId]);
      bundle.data.settings = rows[0] || null;
    } else if (scope === 'tasks') {
      bundle.data.tasks = await run(dialectSql(
        'SELECT id, title, status, priority, category, due_date, estimated_minutes FROM next_workspace_tasks WHERE owner_id = ? LIMIT 500',
        'SELECT id, title, status, priority, category, due_date, estimated_minutes FROM next_workspace_tasks WHERE owner_id = $1 LIMIT 500'
      ), [ownerId]);
    } else if (scope === 'projects') {
      bundle.data.projects = await run(dialectSql(
        'SELECT id, project_id, title, category, priority, lifecycle_state, readiness_state FROM next_project_workspaces WHERE owner_id = ? LIMIT 200',
        'SELECT id, project_id, title, category, priority, lifecycle_state, readiness_state FROM next_project_workspaces WHERE owner_id = $1 LIMIT 200'
      ), [ownerId]);
    } else if (scope === 'experiences') {
      bundle.data.experiences = await run(dialectSql(
        'SELECT experience_id, employment_type, portfolio_visibility FROM next_experience_profiles WHERE owner_id = ? LIMIT 200',
        'SELECT experience_id, employment_type, portfolio_visibility FROM next_experience_profiles WHERE owner_id = $1 LIMIT 200'
      ), [ownerId]);
    } else if (scope === 'jobs') {
      bundle.data.jobs = await run(dialectSql(
        'SELECT id, company, role_title, stage, remote_type, location, follow_up_at FROM next_job_tracker_jobs WHERE owner_id = ? LIMIT 300',
        'SELECT id, company, role_title, stage, remote_type, location, follow_up_at FROM next_job_tracker_jobs WHERE owner_id = $1 LIMIT 300'
      ), [ownerId]);
    }
  }

  return bundle;
}

export async function revokeOtherSession(ownerId, sessionId, run = query) {
  const token = await currentSessionToken();
  return revokeSession(ownerId, sessionId, token, run);
}
