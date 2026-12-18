import { z } from 'zod';
import { HttpError, query, transaction, validRecordId } from './db.mjs';
import { affectedCount, dialectSql, insertedId, isPg, parseUtcMs, whereBuilder } from './dialect-sql.mjs';

export const reminderEntityTypes = ['contact', 'lead', 'appointment'];
export const reminderStatuses = ['pending', 'completed', 'cancelled'];
export const reminderPriorities = ['low', 'normal', 'high'];

export const createReminderSchema = z.object({
  entity_type: z.enum(reminderEntityTypes),
  entity_id: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1).max(255),
  notes: z.string().trim().max(2000).nullable().optional(),
  priority: z.enum(reminderPriorities).default('normal'),
  due_at: z.iso.datetime({ offset: true }).max(40)
}).strict();

export const updateReminderSchema = z.object({
  title: z.string().trim().min(1).max(255).optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
  priority: z.enum(reminderPriorities).optional(),
  due_at: z.iso.datetime({ offset: true }).max(40).optional(),
  status: z.enum(reminderStatuses).optional(),
  version: z.number().int().positive().max(4294967294)
}).strict();

function toUtcMysql(iso, pg = isPg()) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) throw new HttpError(422, 'Invalid reminder due date.');
  const s = new Date(ms).toISOString();
  return pg ? `${s.slice(0, 19)}Z` : s.slice(0, 19).replace('T', ' ');
}

function validateTargetId(entityType, entityId) {
  if (entityType === 'lead') {
    if (!z.uuid().safeParse(entityId).success) throw new HttpError(404, 'Sales lead not found.');
    return;
  }
  if (!validRecordId(entityId)) {
    throw new HttpError(404, entityType === 'contact' ? 'Contact not found.' : 'Appointment not found.');
  }
}

async function verifyEntityExists(entityType, entityId, connection, run, pg = isPg()) {
  validateTargetId(entityType, entityId);
  const table = entityType === 'contact' ? 'contacts' : entityType === 'lead' ? 'next_crm_leads' : 'appointments';
  const rows = await run(
    dialectSql(`SELECT id FROM ${table} WHERE id=? FOR UPDATE`, `SELECT id FROM ${table} WHERE id=$1 FOR UPDATE`),
    [entityId],
    connection
  );
  if (!rows.length) {
    throw new HttpError(404, `${entityType[0].toUpperCase() + entityType.slice(1)} not found.`);
  }
}

function serializeReminder(row) {
  const dueMs = parseUtcMs(row.due_at);
  const overdue = row.status === 'pending' && Number.isFinite(dueMs) && dueMs < Date.now();
  return {
    ...row,
    id: String(row.id),
    owner_id: String(row.owner_id),
    version: Number(row.version),
    overdue
  };
}

export async function reminderSummary(ownerId, run = query) {
  const [counts] = await run(
    dialectSql(
      `
    SELECT
      SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status='pending' AND due_at < UTC_TIMESTAMP() THEN 1 ELSE 0 END) AS overdue,
      SUM(CASE WHEN status='pending' AND DATE(due_at) = UTC_DATE() THEN 1 ELSE 0 END) AS due_today,
      SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS completed
    FROM next_crm_reminders
    WHERE owner_id=?
  `,
      `
    SELECT
      SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status='pending' AND due_at < CURRENT_TIMESTAMP THEN 1 ELSE 0 END) AS overdue,
      SUM(CASE WHEN status='pending' AND (due_at AT TIME ZONE 'UTC')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date THEN 1 ELSE 0 END) AS due_today,
      SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS completed
    FROM next_crm_reminders
    WHERE owner_id=$1
  `
    ),
    [ownerId]
  );
  return {
    pending: Number(counts?.pending || 0),
    overdue: Number(counts?.overdue || 0),
    due_today: Number(counts?.due_today || 0),
    completed: Number(counts?.completed || 0)
  };
}

export async function listReminders(url, ownerId, run = query) {
  const pg = isPg();
  const params = url.searchParams;
  const status = params.get('status') || 'pending';
  if (!['all', 'pending', 'overdue', 'completed', 'cancelled'].includes(status)) {
    throw new HttpError(422, 'Invalid reminder filter.');
  }
  const entityType = params.get('entity_type') || '';
  if (entityType && !reminderEntityTypes.includes(entityType)) {
    throw new HttpError(422, 'Invalid entity type.');
  }
  const entityId = params.get('entity_id') || '';
  const search = (params.get('search') || '').trim().slice(0, 120);
  const page = Math.min(1000, Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1));
  const limit = 50;
  const offset = (page - 1) * limit;

  const w = whereBuilder(pg);
  w.add('r.owner_id=?', p => `r.owner_id=${p}`, ownerId);

  if (status === 'overdue') {
    w.addRaw("r.status='pending' AND r.due_at < UTC_TIMESTAMP()", "r.status='pending' AND r.due_at < CURRENT_TIMESTAMP");
  } else if (status !== 'all') {
    w.add('r.status=?', p => `r.status=${p}`, status);
  }
  if (entityType) {
    w.add('r.entity_type=?', p => `r.entity_type=${p}`, entityType);
  }
  if (entityId) {
    w.add('r.entity_id=?', p => `r.entity_id=${p}`, entityId);
  }
  if (search) {
    w.locateAny(['r.title', "COALESCE(r.notes, '')", "COALESCE(l.title, '')", "COALESCE(c.name, '')", "COALESCE(a.client_name, '')"], search);
  }

  const where = w.where();
  const castId = pg ? 'TEXT' : 'CHAR';
  const [countRows, rows] = await Promise.all([
    run(`
      SELECT COUNT(*) AS total
      FROM next_crm_reminders r
      LEFT JOIN next_crm_leads l ON r.entity_type='lead' AND l.id = r.entity_id
      LEFT JOIN contacts c ON r.entity_type='contact' AND CAST(c.id AS ${castId}) = r.entity_id
      LEFT JOIN appointments a ON r.entity_type='appointment' AND CAST(a.id AS ${castId}) = r.entity_id
      ${where}
    `, w.values),
    run(`
      SELECT
        r.*,
        COALESCE(l.title, c.name, a.client_name, CONCAT(r.entity_type, ' #', r.entity_id)) AS entity_label
      FROM next_crm_reminders r
      LEFT JOIN next_crm_leads l ON r.entity_type='lead' AND l.id = r.entity_id
      LEFT JOIN contacts c ON r.entity_type='contact' AND CAST(c.id AS ${castId}) = r.entity_id
      LEFT JOIN appointments a ON r.entity_type='appointment' AND CAST(a.id AS ${castId}) = r.entity_id
      ${where}
      ORDER BY (r.status='pending') DESC, r.due_at ASC, r.id DESC
      LIMIT ${limit} OFFSET ${offset}
    `, w.values)
  ]);

  return {
    data: rows.map(serializeReminder),
    count: Number(countRows[0].total),
    page,
    limit
  };
}

export async function createReminder(input, owner, { run = query, atomic = transaction } = {}) {
  const pg = isPg();
  const data = createReminderSchema.parse(input);
  const dueInstant = toUtcMysql(data.due_at, pg);

  return atomic(async connection => {
    await verifyEntityExists(data.entity_type, data.entity_id, connection, run, pg);

    const result = await run(
      dialectSql(
        `INSERT INTO next_crm_reminders
          (owner_id, entity_type, entity_id, title, notes, priority, due_at, status, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
        `INSERT INTO next_crm_reminders
          (owner_id, entity_type, entity_id, title, notes, priority, due_at, status, version, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         RETURNING id`
      ),
      [owner.id, data.entity_type, data.entity_id, data.title, data.notes || null, data.priority, dueInstant],
      connection
    );

    if (data.entity_type === 'lead') {
      await run(
        dialectSql(
          `INSERT INTO next_crm_activity (lead_id, actor_id, event_type, previous_value, new_value, created_at)
           VALUES (?, ?, 'reminder_created', NULL, ?, UTC_TIMESTAMP())`,
          `INSERT INTO next_crm_activity (lead_id, actor_id, event_type, previous_value, new_value, created_at)
           VALUES ($1, $2, 'reminder_created', NULL, $3::jsonb, CURRENT_TIMESTAMP)`
        ),
        [data.entity_id, owner.id, JSON.stringify({ title: data.title, due_at: dueInstant })],
        connection
      );
    } else if (data.entity_type === 'appointment') {
      await run(
        dialectSql(
          `INSERT INTO next_crm_appointment_events (appointment_id, actor_id, event_type, previous_value, new_value, created_at)
           VALUES (?, ?, 'reminder_created', NULL, ?, UTC_TIMESTAMP())`,
          `INSERT INTO next_crm_appointment_events (appointment_id, actor_id, event_type, previous_value, new_value, created_at)
           VALUES ($1, $2, 'reminder_created', NULL, $3::jsonb, CURRENT_TIMESTAMP)`
        ),
        [data.entity_id, owner.id, JSON.stringify({ title: data.title, due_at: dueInstant })],
        connection
      );
    }

    return { id: insertedId(result, pg), due_at: dueInstant, status: 'pending', version: 1 };
  });
}

export async function updateReminder(id, input, owner, { run = query, atomic = transaction } = {}) {
  const pg = isPg();
  if (!validRecordId(id)) throw new HttpError(404, 'Reminder not found.');
  const data = updateReminderSchema.parse(input);

  return atomic(async connection => {
    const [existing] = await run(
      dialectSql(
        'SELECT * FROM next_crm_reminders WHERE id=? AND owner_id=? FOR UPDATE',
        'SELECT * FROM next_crm_reminders WHERE id=$1 AND owner_id=$2 FOR UPDATE'
      ),
      [id, owner.id],
      connection
    );
    if (!existing) throw new HttpError(404, 'Reminder not found.');
    if (Number(existing.version) !== data.version) {
      throw new HttpError(409, 'Reminder changed. Reload before saving.');
    }

    const pick = (k, fb) => (Object.hasOwn(data, k) && data[k] !== undefined ? data[k] : fb);
    const nextStatus = pick('status', existing.status);
    const nextDue = Object.hasOwn(data, 'due_at') && data.due_at !== undefined ? toUtcMysql(data.due_at, pg) : existing.due_at;
    const nextTitle = pick('title', existing.title);
    const nextNotes = pick('notes', existing.notes);
    const nextPriority = pick('priority', existing.priority);
    const completedAt = nextStatus === 'completed'
      ? (existing.status === 'completed' ? existing.completed_at : toUtcMysql(new Date().toISOString(), pg))
      : null;

    const res = await run(
      dialectSql(
        `UPDATE next_crm_reminders
         SET title=?, notes=?, priority=?, due_at=?, status=?, completed_at=?, version=version+1, updated_at=UTC_TIMESTAMP()
         WHERE id=? AND owner_id=? AND version=?`,
        `UPDATE next_crm_reminders
         SET title=$1, notes=$2, priority=$3, due_at=$4, status=$5, completed_at=$6, version=version+1, updated_at=CURRENT_TIMESTAMP
         WHERE id=$7 AND owner_id=$8 AND version=$9
         RETURNING id`
      ),
      [nextTitle, nextNotes || null, nextPriority, nextDue, nextStatus, completedAt, id, owner.id, data.version],
      connection
    );
    if (affectedCount(res, pg) !== 1) throw new HttpError(409, 'Reminder changed.');

    return { id: String(id), status: nextStatus, due_at: nextDue, version: data.version + 1 };
  });
}
