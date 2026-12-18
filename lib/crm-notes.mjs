import { z } from 'zod';
import { HttpError, query, transaction, validRecordId } from './db.mjs';
import { affectedCount, dialectSql, insertedId, isPg } from './dialect-sql.mjs';

export const noteEntityTypes = ['contact', 'lead', 'appointment'];
export const timelineFilters = ['all', 'notes', 'system', 'stage', 'reschedule', 'contact'];

const entitySchema = z.object({
  entity_type: z.enum(noteEntityTypes),
  entity_id: z.string().trim().min(1).max(64)
});

export const createNoteSchema = entitySchema.extend({
  body: z.string().trim().min(1, 'Enter a note.').max(5000)
}).strict();

export const updateNoteSchema = z.object({
  body: z.string().trim().min(1, 'Enter a note.').max(5000),
  version: z.number().int().positive().max(4294967294)
}).strict();

function validateEntityId(entityType, entityId) {
  if (entityType === 'lead') {
    if (!z.uuid().safeParse(entityId).success) throw new HttpError(404, 'Lead not found.');
    return;
  }
  if (!validRecordId(entityId)) {
    throw new HttpError(404, entityType === 'contact' ? 'Contact not found.' : 'Appointment not found.');
  }
}

async function verifyEntityExists(entityType, entityId, connection, run) {
  validateEntityId(entityType, entityId);
  const table = entityType === 'contact' ? 'contacts' : entityType === 'lead' ? 'next_crm_leads' : 'appointments';
  const suffix = connection ? ' FOR UPDATE' : '';
  const rows = await run(
    dialectSql(`SELECT id FROM ${table} WHERE id=?${suffix}`, `SELECT id FROM ${table} WHERE id=$1${suffix}`),
    [entityId],
    connection
  );
  if (!rows.length) {
    throw new HttpError(404, `${entityType[0].toUpperCase() + entityType.slice(1)} not found.`);
  }
}

export async function createCrmNote(input, owner, { run = query, atomic = transaction } = {}) {
  const pg = isPg();
  const data = createNoteSchema.parse(input);
  return atomic(async connection => {
    await verifyEntityExists(data.entity_type, data.entity_id, connection, run);
    const result = await run(
      dialectSql(
        `INSERT INTO next_crm_notes (entity_type, entity_id, author_id, body, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
        `INSERT INTO next_crm_notes (entity_type, entity_id, author_id, body, version, created_at, updated_at)
         VALUES ($1, $2, $3, $4, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         RETURNING id`
      ),
      [data.entity_type, data.entity_id, owner.id, data.body],
      connection
    );
    return {
      id: insertedId(result, pg),
      entity_type: data.entity_type,
      entity_id: data.entity_id,
      author_id: String(owner.id),
      author_name: owner.name || owner.email || 'Owner',
      body: data.body,
      version: 1
    };
  });
}

export async function updateCrmNote(id, input, owner, { run = query, atomic = transaction } = {}) {
  const pg = isPg();
  if (!validRecordId(id)) throw new HttpError(404, 'Note not found.');
  const data = updateNoteSchema.parse(input);
  return atomic(async connection => {
    const [existing] = await run(
      dialectSql('SELECT * FROM next_crm_notes WHERE id=? FOR UPDATE', 'SELECT * FROM next_crm_notes WHERE id=$1 FOR UPDATE'),
      [id],
      connection
    );
    if (!existing) throw new HttpError(404, 'Note not found.');
    if (Number(existing.version) !== data.version) {
      throw new HttpError(409, 'Note changed. Reload before saving.');
    }
    const result = await run(
      dialectSql(
        `UPDATE next_crm_notes
         SET body=?, version=version+1, updated_at=UTC_TIMESTAMP()
         WHERE id=? AND version=?`,
        `UPDATE next_crm_notes
         SET body=$1, version=version+1, updated_at=CURRENT_TIMESTAMP
         WHERE id=$2 AND version=$3
         RETURNING id`
      ),
      [data.body, id, data.version],
      connection
    );
    if (affectedCount(result, pg) !== 1) throw new HttpError(409, 'Note changed.');
    return {
      id: String(existing.id),
      entity_type: existing.entity_type,
      entity_id: existing.entity_id,
      author_id: String(existing.author_id),
      edited_by: String(owner.id),
      body: data.body,
      version: data.version + 1
    };
  });
}

function parseJson(val) {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string') {
    try { return JSON.parse(val); } catch { return val; }
  }
  return val;
}

export async function getEntityTimeline(url, run = query) {
  const params = url.searchParams;
  const { entity_type, entity_id } = entitySchema.parse({
    entity_type: params.get('entity_type'),
    entity_id: params.get('entity_id')
  });
  const filter = params.get('filter') || 'all';
  if (!timelineFilters.includes(filter)) {
    throw new HttpError(422, 'Invalid activity filter.');
  }

  await verifyEntityExists(entity_type, entity_id, undefined, run);

  const notes = await run(
    dialectSql(
      `SELECT
         n.id,
         n.entity_type,
         n.entity_id,
         n.author_id,
         COALESCE(u.name, u.email, CONCAT('Admin #', n.author_id)) AS author_name,
         n.body,
         n.version,
         n.created_at,
         n.updated_at
       FROM next_crm_notes n
       LEFT JOIN users u ON u.id = n.author_id
       WHERE n.entity_type=? AND n.entity_id=?
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT 200`,
      `SELECT
         n.id,
         n.entity_type,
         n.entity_id,
         n.author_id,
         COALESCE(u.name, u.email, CONCAT('Admin #', n.author_id)) AS author_name,
         n.body,
         n.version,
         n.created_at,
         n.updated_at
       FROM next_crm_notes n
       LEFT JOIN users u ON u.id = n.author_id
       WHERE n.entity_type=$1 AND n.entity_id=$2
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT 200`
    ),
    [entity_type, entity_id]
  );

  let events = [];
  if (entity_type === 'lead') {
    const rows = await run(
      dialectSql(
        `SELECT
           a.id,
           a.actor_id,
           COALESCE(u.name, u.email, IF(a.actor_id IS NULL, 'System', CONCAT('Admin #', a.actor_id))) AS actor_name,
           a.event_type,
           a.previous_value,
           a.new_value,
           a.created_at
         FROM next_crm_activity a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE a.lead_id=?
         ORDER BY a.created_at DESC, a.id DESC
         LIMIT 200`,
        `SELECT
           a.id,
           a.actor_id,
           COALESCE(u.name, u.email, CASE WHEN a.actor_id IS NULL THEN 'System' ELSE CONCAT('Admin #', a.actor_id) END) AS actor_name,
           a.event_type,
           a.previous_value,
           a.new_value,
           a.created_at
         FROM next_crm_activity a
         LEFT JOIN users u ON u.id = a.actor_id
         WHERE a.lead_id=$1
         ORDER BY a.created_at DESC, a.id DESC
         LIMIT 200`
      ),
      [entity_id]
    );
    events = rows.map(r => ({
      key: `lead-event-${r.id}`,
      id: String(r.id),
      kind: 'system',
      editable: false,
      source: 'lead_activity',
      event_type: r.event_type,
      actor_id: r.actor_id == null ? null : String(r.actor_id),
      actor_name: r.actor_name,
      previous_value: parseJson(r.previous_value),
      new_value: parseJson(r.new_value),
      created_at: r.created_at
    }));
  } else if (entity_type === 'appointment') {
    const rows = await run(
      dialectSql(
        `SELECT
           e.id,
           e.actor_id,
           COALESCE(u.name, u.email, IF(e.actor_id IS NULL, 'System', CONCAT('Admin #', e.actor_id))) AS actor_name,
           e.event_type,
           e.previous_value,
           e.new_value,
           e.created_at
         FROM next_crm_appointment_events e
         LEFT JOIN users u ON u.id = e.actor_id
         WHERE e.appointment_id=?
         ORDER BY e.created_at DESC, e.id DESC
         LIMIT 200`,
        `SELECT
           e.id,
           e.actor_id,
           COALESCE(u.name, u.email, CASE WHEN e.actor_id IS NULL THEN 'System' ELSE CONCAT('Admin #', e.actor_id) END) AS actor_name,
           e.event_type,
           e.previous_value,
           e.new_value,
           e.created_at
         FROM next_crm_appointment_events e
         LEFT JOIN users u ON u.id = e.actor_id
         WHERE e.appointment_id=$1
         ORDER BY e.created_at DESC, e.id DESC
         LIMIT 200`
      ),
      [entity_id]
    );
    events = rows.map(r => ({
      key: `appt-event-${r.id}`,
      id: String(r.id),
      kind: 'system',
      editable: false,
      source: 'appointment_events',
      event_type: r.event_type,
      actor_id: r.actor_id == null ? null : String(r.actor_id),
      actor_name: r.actor_name,
      previous_value: parseJson(r.previous_value),
      new_value: parseJson(r.new_value),
      created_at: r.created_at
    }));
  } else {
    // Contact timeline: real lead & appointment association events for this contact
    const [leadEvents, apptEvents] = await Promise.all([
      run(
        dialectSql(
          `SELECT
             a.id,
             a.lead_id,
             l.title AS lead_title,
             a.actor_id,
             COALESCE(u.name, u.email, IF(a.actor_id IS NULL, 'System', CONCAT('Admin #', a.actor_id))) AS actor_name,
             a.event_type,
             a.previous_value,
             a.new_value,
             a.created_at
           FROM next_crm_activity a
           JOIN next_crm_leads l ON l.id = a.lead_id
           LEFT JOIN users u ON u.id = a.actor_id
           WHERE l.contact_id = ?
              OR (a.event_type = 'contact_changed' AND (JSON_UNQUOTE(JSON_EXTRACT(a.new_value, '$.contact_id')) = ? OR JSON_UNQUOTE(JSON_EXTRACT(a.previous_value, '$.contact_id')) = ?))
           ORDER BY a.created_at DESC, a.id DESC
           LIMIT 100`,
          `SELECT
             a.id,
             a.lead_id,
             l.title AS lead_title,
             a.actor_id,
             COALESCE(u.name, u.email, CASE WHEN a.actor_id IS NULL THEN 'System' ELSE CONCAT('Admin #', a.actor_id) END) AS actor_name,
             a.event_type,
             a.previous_value,
             a.new_value,
             a.created_at
           FROM next_crm_activity a
           JOIN next_crm_leads l ON l.id = a.lead_id
           LEFT JOIN users u ON u.id = a.actor_id
           WHERE l.contact_id = $1
              OR (a.event_type = 'contact_changed' AND ((a.new_value ->> 'contact_id') = $2 OR (a.previous_value ->> 'contact_id') = $3))
           ORDER BY a.created_at DESC, a.id DESC
           LIMIT 100`
        ),
        [entity_id, String(entity_id), String(entity_id)]
      ),
      run(
        dialectSql(
          `SELECT
             e.id,
             e.appointment_id,
             e.actor_id,
             COALESCE(u.name, u.email, IF(e.actor_id IS NULL, 'System', CONCAT('Admin #', e.actor_id))) AS actor_name,
             e.event_type,
             e.previous_value,
             e.new_value,
             e.created_at
           FROM next_crm_appointment_events e
           JOIN appointments ap ON ap.id = e.appointment_id
           LEFT JOIN users u ON u.id = e.actor_id
           WHERE ap.contact_id = ?
              OR (e.event_type = 'contact_changed' AND (JSON_UNQUOTE(JSON_EXTRACT(e.new_value, '$.contact_id')) = ? OR JSON_UNQUOTE(JSON_EXTRACT(e.previous_value, '$.contact_id')) = ?))
           ORDER BY e.created_at DESC, e.id DESC
           LIMIT 100`,
          `SELECT
             e.id,
             e.appointment_id,
             e.actor_id,
             COALESCE(u.name, u.email, CASE WHEN e.actor_id IS NULL THEN 'System' ELSE CONCAT('Admin #', e.actor_id) END) AS actor_name,
             e.event_type,
             e.previous_value,
             e.new_value,
             e.created_at
           FROM next_crm_appointment_events e
           JOIN appointments ap ON ap.id = e.appointment_id
           LEFT JOIN users u ON u.id = e.actor_id
           WHERE ap.contact_id = $1
              OR (e.event_type = 'contact_changed' AND ((e.new_value ->> 'contact_id') = $2 OR (e.previous_value ->> 'contact_id') = $3))
           ORDER BY e.created_at DESC, e.id DESC
           LIMIT 100`
        ),
        [entity_id, String(entity_id), String(entity_id)]
      )
    ]);

    events = [
      ...leadEvents.map(r => ({
        key: `contact-lead-event-${r.id}`,
        id: String(r.id),
        kind: 'system',
        editable: false,
        source: 'lead_activity',
        event_type: r.event_type,
        context_label: r.lead_title,
        actor_id: r.actor_id == null ? null : String(r.actor_id),
        actor_name: r.actor_name,
        previous_value: parseJson(r.previous_value),
        new_value: parseJson(r.new_value),
        created_at: r.created_at
      })),
      ...apptEvents.map(r => ({
        key: `contact-appt-event-${r.id}`,
        id: String(r.id),
        kind: 'system',
        editable: false,
        source: 'appointment_events',
        event_type: r.event_type,
        context_label: `Appointment #${r.appointment_id}`,
        actor_id: r.actor_id == null ? null : String(r.actor_id),
        actor_name: r.actor_name,
        previous_value: parseJson(r.previous_value),
        new_value: parseJson(r.new_value),
        created_at: r.created_at
      }))
    ];
  }

  const noteItems = notes.map(n => ({
    key: `note-${n.id}`,
    id: String(n.id),
    kind: 'note',
    editable: true,
    entity_type: n.entity_type,
    entity_id: n.entity_id,
    author_id: String(n.author_id),
    author_name: n.author_name,
    body: n.body,
    version: Number(n.version),
    created_at: n.created_at,
    updated_at: n.updated_at,
    edited: Number(n.version) > 1 || (n.updated_at && n.created_at && String(n.updated_at) !== String(n.created_at))
  }));

  const combined = [...noteItems, ...events].filter(item => {
    if (filter === 'all') return true;
    if (filter === 'notes') return item.kind === 'note';
    if (filter === 'system') return item.kind === 'system';
    if (filter === 'stage') return item.kind === 'system' && ['stage_changed', 'lead_created', 'submission_converted'].includes(item.event_type);
    if (filter === 'reschedule') return item.kind === 'system' && ['appointment_rescheduled', 'appointment_cancelled', 'status_changed', 'appointment_created'].includes(item.event_type);
    if (filter === 'contact') return item.kind === 'system' && ['contact_changed', 'lead_changed'].includes(item.event_type);
    return true;
  });

  combined.sort((a, b) => {
    const da = String(a.created_at || '');
    const db = String(b.created_at || '');
    if (da !== db) return db.localeCompare(da);
    return b.key.localeCompare(a.key);
  });

  return {
    entity_type,
    entity_id,
    filter,
    items: combined,
    counts: {
      total: noteItems.length + events.length,
      notes: noteItems.length,
      system: events.length
    }
  };
}
