import { z } from 'zod';
import { HttpError, query, transaction, validRecordId } from './db.mjs';
import { affectedCount, dialectSql, insertedId, isPg, parseUtcMs, whereBuilder } from './dialect-sql.mjs';
import { lockBooking, bookingConflict } from './booking.mjs';

export const defaultDashboardTimeZone = process.env.NEXT_PUBLIC_DASHBOARD_TIMEZONE || 'Asia/Kolkata';

export const appointmentStatuses = ['pending', 'confirmed', 'completed', 'cancelled'];
export const meetingTypes = ['video', 'phone', 'in_person', 'discovery', 'consultation', 'demo', 'follow_up', 'other'];

export function isValidTimeZone(tz) {
  if (typeof tz !== 'string' || !tz || tz.length > 80) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function resolveTimeZone(tz) {
  if (!tz) return defaultDashboardTimeZone;
  if (!isValidTimeZone(tz)) throw new HttpError(422, 'Invalid time zone.');
  return tz;
}

export function toUtcMysqlDatetime(iso, pg = isPg()) {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) throw new HttpError(422, 'Invalid appointment date.');
  const s = new Date(ms).toISOString();
  return pg ? `${s.slice(0, 19)}Z` : s.slice(0, 19).replace('T', ' ');
}

const idString = z.string().regex(/^[1-9][0-9]{0,19}$/).refine(v => BigInt(v) <= 18446744073709551615n);
const leadUuid = z.uuid();
const meetingUrlSchema = z.union([
  z.literal(''),
  z.url().max(2048).refine(v => /^https?:\/\//i.test(v), 'Use an HTTP or HTTPS meeting URL.')
]).transform(v => (v === '' ? null : v)).nullable().optional();

const baseFields = {
  client_name: z.string().trim().min(1).max(255),
  client_email: z.string().trim().pipe(z.email().max(255)),
  client_phone: z.string().trim().min(1).max(20),
  service_id: idString.nullable().optional(),
  contact_id: idString.nullable().optional(),
  lead_id: leadUuid.nullable().optional(),
  appointment_date: z.iso.datetime({ offset: true }).max(40).nullable().optional(),
  duration_minutes: z.coerce.number().int().min(5).max(480).nullable().optional(),
  meeting_type: z.enum(meetingTypes).nullable().optional(),
  meeting_location: z.string().trim().max(255).nullable().optional(),
  meeting_url: meetingUrlSchema,
  status: z.enum(appointmentStatuses).default('confirmed'),
  lead_status: z.enum(['new', 'contacted', 'qualified', 'closed']).default('new'),
  notes: z.string().trim().max(5000).nullable().optional(),
  admin_notes: z.string().trim().max(5000).nullable().optional()
};

export const createAppointmentSchema = z.object({
  ...baseFields,
  appointment_date: z.iso.datetime({ offset: true }).max(40)
}).strict();

export const updateAppointmentSchema = z.object({
  client_name: baseFields.client_name.optional(),
  client_email: baseFields.client_email.optional(),
  client_phone: baseFields.client_phone.optional(),
  service_id: baseFields.service_id,
  contact_id: baseFields.contact_id,
  lead_id: baseFields.lead_id,
  appointment_date: baseFields.appointment_date,
  duration_minutes: baseFields.duration_minutes,
  meeting_type: baseFields.meeting_type,
  meeting_location: baseFields.meeting_location,
  meeting_url: meetingUrlSchema,
  status: z.enum(appointmentStatuses).optional(),
  lead_status: z.enum(['new', 'contacted', 'qualified', 'closed']).optional(),
  notes: baseFields.notes,
  admin_notes: baseFields.admin_notes,
  version: z.number().int().positive().max(4294967294)
}).strict();

export const rescheduleAppointmentSchema = z.object({
  appointment_date: z.iso.datetime({ offset: true }).max(40),
  duration_minutes: z.coerce.number().int().min(5).max(480).nullable().optional(),
  meeting_type: z.enum(meetingTypes).nullable().optional(),
  meeting_location: z.string().trim().max(255).nullable().optional(),
  meeting_url: meetingUrlSchema,
  reason: z.string().trim().max(500).nullable().optional(),
  version: z.number().int().positive().max(4294967294)
}).strict();

export const cancelAppointmentSchema = z.object({
  reason: z.string().trim().max(500).nullable().optional(),
  admin_notes: z.string().trim().max(5000).nullable().optional(),
  version: z.number().int().positive().max(4294967294)
}).strict();

function serializeAppointment(row) {
  if (!row) return row;
  let requestData = row.request_data ?? null;
  if (typeof requestData === 'string') {
    try { requestData = JSON.parse(requestData); } catch {}
  }
  return {
    ...row,
    id: String(row.id),
    service_id: row.service_id == null ? null : String(row.service_id),
    contact_id: row.contact_id == null ? null : String(row.contact_id),
    lead_id: row.lead_id ?? null,
    duration_minutes: row.duration_minutes == null ? null : Number(row.duration_minutes),
    version: Number(row.version || 1),
    request_data: requestData
  };
}

async function addAppointmentEvent(appointmentId, actorId, eventType, previousValue, newValue, connection, run) {
  await run(
    dialectSql(
      `INSERT INTO next_crm_appointment_events
        (appointment_id, actor_id, event_type, previous_value, new_value, created_at)
       VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
      `INSERT INTO next_crm_appointment_events
        (appointment_id, actor_id, event_type, previous_value, new_value, created_at)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, CURRENT_TIMESTAMP)`
    ),
    [
      appointmentId,
      actorId ?? null,
      eventType,
      previousValue === null ? null : JSON.stringify(previousValue),
      newValue === null ? null : JSON.stringify(newValue)
    ],
    connection
  );
}

async function validateAssociations({ contact_id, lead_id, service_id }, connection, run) {
  if (contact_id) {
    const rows = await run(dialectSql('SELECT id FROM contacts WHERE id=? FOR UPDATE', 'SELECT id FROM contacts WHERE id=$1 FOR UPDATE'), [contact_id], connection);
    if (!rows.length) throw new HttpError(404, 'Contact not found.');
  }
  if (lead_id) {
    const rows = await run(dialectSql('SELECT id FROM next_crm_leads WHERE id=? FOR UPDATE', 'SELECT id FROM next_crm_leads WHERE id=$1 FOR UPDATE'), [lead_id], connection);
    if (!rows.length) throw new HttpError(404, 'Sales lead not found.');
  }
  if (service_id) {
    const rows = await run(dialectSql('SELECT id FROM services WHERE id=? FOR UPDATE', 'SELECT id FROM services WHERE id=$1 FOR UPDATE'), [service_id], connection);
    if (!rows.length) throw new HttpError(404, 'Service not found.');
  }
}

export async function checkAppointmentConflict(instant, durationMinutes, connection, run, excludeId = 0) {
  await lockBooking(connection);
  if (await bookingConflict(instant, connection, excludeId)) {
    throw new HttpError(409, 'This time slot conflicts with an existing appointment.');
  }
  const duration = Number(durationMinutes || 30);
  const overlapping = await run(
    dialectSql(
      `SELECT id FROM appointments
       WHERE appointment_date IS NOT NULL
         AND status IN ('pending','confirmed')
         AND id <> ?
         AND appointment_date < DATE_ADD(?, INTERVAL ? MINUTE)
         AND DATE_ADD(appointment_date, INTERVAL COALESCE(duration_minutes, 30) MINUTE) > ?
       LIMIT 1 FOR UPDATE`,
      `SELECT id FROM appointments
       WHERE appointment_date IS NOT NULL
         AND status IN ('pending','confirmed')
         AND id <> $1
         AND appointment_date < ($2::timestamptz + make_interval(mins => $3::int))
         AND (appointment_date + make_interval(mins => COALESCE(duration_minutes, 30))) > $4::timestamptz
       LIMIT 1 FOR UPDATE`
    ),
    [excludeId, instant, duration, instant],
    connection
  );
  if (overlapping.length) {
    throw new HttpError(409, 'This time slot overlaps with an existing appointment.');
  }
}

export async function appointmentOverview(urlOrOptions, run = query) {
  const pg = isPg();
  const tzParam = urlOrOptions instanceof URL
    ? urlOrOptions.searchParams.get('tz')
    : urlOrOptions?.tz;
  const timeZone = resolveTimeZone(tzParam);

  // Compute today's UTC bounds for the configured dashboard timezone.
  const now = new Date();
  const localDate = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone
  }).format(now);
  const offsetParts = new Intl.DateTimeFormat('en-US', {
    timeZone, timeZoneName: 'shortOffset'
  }).formatToParts(now);
  const gmt = offsetParts.find(p => p.type === 'timeZoneName')?.value || 'GMT+0';
  const match = gmt.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/);
  const offsetIso = match
    ? `${match[1]}${match[2].padStart(2, '0')}:${(match[3] || '00').padStart(2, '0')}`
    : '+00:00';
  const dayStartIso = new Date(`${localDate}T00:00:00${offsetIso}`).toISOString();
  const dayEndIso = new Date(`${localDate}T23:59:59${offsetIso}`).toISOString();
  const dayStartUtc = pg ? `${dayStartIso.slice(0, 19)}Z` : dayStartIso.slice(0, 19).replace('T', ' ');
  const dayEndUtc = pg ? `${dayEndIso.slice(0, 19)}Z` : dayEndIso.slice(0, 19).replace('T', ' ');

  const [counts] = await run(
    dialectSql(
      `
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN appointment_date >= UTC_TIMESTAMP() AND status IN ('pending','confirmed') THEN 1 ELSE 0 END) AS upcoming,
      SUM(CASE WHEN appointment_date BETWEEN ? AND ? AND status IN ('pending','confirmed') THEN 1 ELSE 0 END) AS today,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END) AS confirmed,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
      SUM(CASE WHEN request_data IS NOT NULL THEN 1 ELSE 0 END) AS requests
    FROM appointments
  `,
      `
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN appointment_date >= CURRENT_TIMESTAMP AND status IN ('pending','confirmed') THEN 1 ELSE 0 END) AS upcoming,
      SUM(CASE WHEN appointment_date BETWEEN $1::timestamptz AND $2::timestamptz AND status IN ('pending','confirmed') THEN 1 ELSE 0 END) AS today,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN status = 'confirmed' THEN 1 ELSE 0 END) AS confirmed,
      SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
      SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
      SUM(CASE WHEN request_data IS NOT NULL THEN 1 ELSE 0 END) AS requests
    FROM appointments
  `
    ),
    [dayStartUtc, dayEndUtc]
  );

  return {
    timeZone,
    localDate,
    total: Number(counts.total || 0),
    upcoming: Number(counts.upcoming || 0),
    today: Number(counts.today || 0),
    pending: Number(counts.pending || 0),
    confirmed: Number(counts.confirmed || 0),
    completed: Number(counts.completed || 0),
    cancelled: Number(counts.cancelled || 0),
    requests: Number(counts.requests || 0)
  };
}

export async function listAppointments(url, run = query) {
  const pg = isPg();
  const params = url.searchParams;
  const scope = params.get('scope') || 'all';
  if (!['all', 'upcoming', 'history'].includes(scope)) {
    throw new HttpError(422, 'Invalid appointment scope.');
  }

  const status = params.get('status') || '';
  if (status && !appointmentStatuses.includes(status)) {
    throw new HttpError(422, 'Invalid appointment status.');
  }

  const kind = params.get('kind') || '';
  if (kind && !['bookings', 'requests'].includes(kind)) {
    throw new HttpError(422, 'Invalid appointment kind.');
  }

  const meetingType = params.get('meeting_type') || '';
  if (meetingType && !meetingTypes.includes(meetingType)) {
    throw new HttpError(422, 'Invalid meeting type.');
  }

  const contactId = params.get('contact_id') || '';
  if (contactId && !validRecordId(contactId)) {
    throw new HttpError(422, 'Invalid contact ID.');
  }

  const leadId = params.get('lead_id') || '';
  if (leadId) leadUuid.parse(leadId);

  const from = params.get('from') || '';
  const to = params.get('to') || '';
  if ([from, to].some(d => d && !z.iso.date().safeParse(d).success) || (from && to && from > to)) {
    throw new HttpError(422, 'Choose a valid date range.');
  }

  const search = (params.get('search') || '').trim().slice(0, 120);
  const requestedPage = Number(params.get('page') || 1);
  const page = Number.isSafeInteger(requestedPage) ? Math.min(10000, Math.max(1, requestedPage)) : 1;
  const requestedLimit = Number(params.get('limit') || 50);
  const limit = Number.isSafeInteger(requestedLimit) ? Math.min(200, Math.max(1, requestedLimit)) : 50;
  const offset = (page - 1) * limit;

  const w = whereBuilder(pg);

  if (scope === 'upcoming') {
    w.addRaw("a.appointment_date IS NOT NULL AND a.appointment_date >= UTC_TIMESTAMP() AND a.status IN ('pending','confirmed')", "a.appointment_date IS NOT NULL AND a.appointment_date >= CURRENT_TIMESTAMP AND a.status IN ('pending','confirmed')");
  } else if (scope === 'history') {
    w.addRaw("(a.appointment_date < UTC_TIMESTAMP() OR a.status IN ('completed','cancelled'))", "(a.appointment_date < CURRENT_TIMESTAMP OR a.status IN ('completed','cancelled'))");
  }

  if (status) w.add('a.status = ?', p => `a.status = ${p}`, status);
  if (kind === 'bookings') w.addRaw('a.request_data IS NULL');
  else if (kind === 'requests') w.addRaw('a.request_data IS NOT NULL');
  if (meetingType) w.add('a.meeting_type = ?', p => `a.meeting_type = ${p}`, meetingType);
  if (contactId) w.add('a.contact_id = ?', p => `a.contact_id = ${p}`, contactId);
  if (leadId) w.add('a.lead_id = ?', p => `a.lead_id = ${p}`, leadId);
  const dateClause = w.range('COALESCE(a.appointment_date, a.created_at)', 'COALESCE(a.appointment_date, a.created_at)', from, to);
  if (search) {
    w.locateAny(['a.client_name', 'a.client_email', "COALESCE(a.client_phone, '')", "COALESCE(a.notes, '')", "COALESCE(a.meeting_location, '')", "COALESCE(c.name, '')", "COALESCE(l.title, '')"], search);
  }

  const allClauses = [...w.clauses];
  if (dateClause.where) allClauses.push(dateClause.where.replace(/^WHERE /, ''));
  const where = allClauses.length ? 'WHERE ' + allClauses.join(' AND ') : '';
  const order = scope === 'upcoming'
    ? 'ORDER BY a.appointment_date ASC, a.id ASC'
    : 'ORDER BY COALESCE(a.appointment_date, a.created_at) DESC, a.id DESC';

  const [countRows, rows] = await Promise.all([
    run(`
      SELECT COUNT(*) AS total
      FROM appointments a
      LEFT JOIN contacts c ON c.id = a.contact_id
      LEFT JOIN next_crm_leads l ON l.id = a.lead_id
      ${where}
    `, w.values),
    run(`
      SELECT
        a.*,
        s.title AS service_title,
        c.name AS contact_name,
        c.email AS contact_email,
        l.title AS lead_title,
        l.stage AS lead_stage
      FROM appointments a
      LEFT JOIN services s ON s.id = a.service_id
      LEFT JOIN contacts c ON c.id = a.contact_id
      LEFT JOIN next_crm_leads l ON l.id = a.lead_id
      ${where}
      ${order}
      LIMIT ${limit} OFFSET ${offset}
    `, w.values)
  ]);

  return {
    data: rows.map(serializeAppointment),
    count: Number(countRows[0].total),
    page,
    limit
  };
}

export async function getAppointment(id, run = query) {
  if (!validRecordId(id)) throw new HttpError(404, 'Appointment not found.');
  const [row] = await run(
    dialectSql(
      `
    SELECT
      a.*,
      s.title AS service_title,
      c.name AS contact_name,
      c.email AS contact_email,
      c.phone AS contact_phone,
      l.title AS lead_title,
      l.stage AS lead_stage
    FROM appointments a
    LEFT JOIN services s ON s.id = a.service_id
    LEFT JOIN contacts c ON c.id = a.contact_id
    LEFT JOIN next_crm_leads l ON l.id = a.lead_id
    WHERE a.id = ?
  `,
      `
    SELECT
      a.*,
      s.title AS service_title,
      c.name AS contact_name,
      c.email AS contact_email,
      c.phone AS contact_phone,
      l.title AS lead_title,
      l.stage AS lead_stage
    FROM appointments a
    LEFT JOIN services s ON s.id = a.service_id
    LEFT JOIN contacts c ON c.id = a.contact_id
    LEFT JOIN next_crm_leads l ON l.id = a.lead_id
    WHERE a.id = $1
  `
    ),
    [id]
  );
  if (!row) throw new HttpError(404, 'Appointment not found.');
  const history = await run(
    dialectSql(
      `SELECT id, actor_id, event_type, previous_value, new_value, created_at
       FROM next_crm_appointment_events
       WHERE appointment_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 100`,
      `SELECT id, actor_id, event_type, previous_value, new_value, created_at
       FROM next_crm_appointment_events
       WHERE appointment_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 100`
    ),
    [id]
  );
  return {
    ...serializeAppointment(row),
    history
  };
}

export async function createAppointment(input, owner, { run = query, atomic = transaction } = {}) {
  const pg = isPg();
  const data = createAppointmentSchema.parse(input);
  const instant = toUtcMysqlDatetime(data.appointment_date, pg);
  const duration = data.duration_minutes ?? 30;

  return atomic(async connection => {
    await validateAssociations(data, connection, run);
    if (['pending', 'confirmed'].includes(data.status)) {
      await checkAppointmentConflict(instant, duration, connection, run, 0);
    }

    const result = await run(
      dialectSql(
        `INSERT INTO appointments (
          service_id, contact_id, lead_id,
          client_name, client_email, client_phone,
          appointment_date, duration_minutes,
          meeting_type, meeting_location, meeting_url,
          notes, status, lead_status, admin_notes,
          version, created_at, updated_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,UTC_TIMESTAMP(),UTC_TIMESTAMP())`,
        `INSERT INTO appointments (
          service_id, contact_id, lead_id,
          client_name, client_email, client_phone,
          appointment_date, duration_minutes,
          meeting_type, meeting_location, meeting_url,
          notes, status, lead_status, admin_notes,
          version, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
        RETURNING id`
      ),
      [
        data.service_id ?? null,
        data.contact_id ?? null,
        data.lead_id ?? null,
        data.client_name,
        data.client_email,
        data.client_phone,
        instant,
        duration,
        data.meeting_type ?? 'video',
        data.meeting_location || null,
        data.meeting_url || null,
        data.notes || null,
        data.status,
        data.lead_status,
        data.admin_notes || null
      ],
      connection
    );

    const id = insertedId(result, pg);
    await addAppointmentEvent(
      id,
      owner.id,
      'appointment_created',
      null,
      {
        appointment_date: instant,
        duration_minutes: duration,
        status: data.status,
        meeting_type: data.meeting_type ?? 'video',
        contact_id: data.contact_id ?? null,
        lead_id: data.lead_id ?? null
      },
      connection,
      run
    );

    return { id, version: 1, appointment_date: instant };
  });
}

export async function updateAppointment(id, input, owner, { run = query, atomic = transaction } = {}) {
  const pg = isPg();
  if (!validRecordId(id)) throw new HttpError(404, 'Appointment not found.');
  const data = updateAppointmentSchema.parse(input);

  return atomic(async connection => {
    const [existingRow] = await run(
      dialectSql('SELECT * FROM appointments WHERE id=? FOR UPDATE', 'SELECT * FROM appointments WHERE id=$1 FOR UPDATE'),
      [id],
      connection
    );
    if (!existingRow) throw new HttpError(404, 'Appointment not found.');
    const existing = serializeAppointment(existingRow);

    if (existing.version !== data.version) {
      throw new HttpError(409, 'Appointment changed. Reload before saving.');
    }

    const pick = (key, fallback) =>
      Object.hasOwn(data, key) && data[key] !== undefined ? data[key] : fallback;

    const nextDate = Object.hasOwn(data, 'appointment_date') && data.appointment_date !== undefined
      ? (data.appointment_date ? toUtcMysqlDatetime(data.appointment_date, pg) : null)
      : existing.appointment_date;

    const next = {
      service_id: pick('service_id', existing.service_id),
      contact_id: pick('contact_id', existing.contact_id),
      lead_id: pick('lead_id', existing.lead_id),
      client_name: pick('client_name', existing.client_name),
      client_email: pick('client_email', existing.client_email),
      client_phone: pick('client_phone', existing.client_phone),
      appointment_date: nextDate,
      duration_minutes: pick('duration_minutes', existing.duration_minutes ?? 30),
      meeting_type: pick('meeting_type', existing.meeting_type),
      meeting_location: pick('meeting_location', existing.meeting_location),
      meeting_url: pick('meeting_url', existing.meeting_url),
      status: pick('status', existing.status),
      lead_status: pick('lead_status', existing.lead_status),
      notes: pick('notes', existing.notes),
      admin_notes: pick('admin_notes', existing.admin_notes)
    };
    for (const nullableKey of ['meeting_location', 'meeting_url', 'notes', 'admin_notes']) {
      if (next[nullableKey] === '') next[nullableKey] = null;
    }

    await validateAssociations(next, connection, run);

    if (next.appointment_date && ['pending', 'confirmed'].includes(next.status)) {
      await checkAppointmentConflict(next.appointment_date, next.duration_minutes, connection, run, id);
    }

    const result = await run(
      dialectSql(
        `UPDATE appointments
         SET service_id=?, contact_id=?, lead_id=?,
             client_name=?, client_email=?, client_phone=?,
             appointment_date=?, duration_minutes=?,
             meeting_type=?, meeting_location=?, meeting_url=?,
             notes=?, status=?, lead_status=?, admin_notes=?,
             version=version+1, updated_at=UTC_TIMESTAMP()
         WHERE id=? AND version=?`,
        `UPDATE appointments
         SET service_id=$1, contact_id=$2, lead_id=$3,
             client_name=$4, client_email=$5, client_phone=$6,
             appointment_date=$7, duration_minutes=$8,
             meeting_type=$9, meeting_location=$10, meeting_url=$11,
             notes=$12, status=$13, lead_status=$14, admin_notes=$15,
             version=version+1, updated_at=CURRENT_TIMESTAMP
         WHERE id=$16 AND version=$17
         RETURNING id`
      ),
      [
        next.service_id ?? null,
        next.contact_id ?? null,
        next.lead_id ?? null,
        next.client_name,
        next.client_email,
        next.client_phone,
        next.appointment_date ?? null,
        next.duration_minutes ?? null,
        next.meeting_type ?? null,
        next.meeting_location ?? null,
        next.meeting_url ?? null,
        next.notes ?? null,
        next.status,
        next.lead_status,
        next.admin_notes ?? null,
        id,
        data.version
      ],
      connection
    );

    if (affectedCount(result, pg) !== 1) throw new HttpError(409, 'Appointment changed.');

    if ((existing.appointment_date ? parseUtcMs(existing.appointment_date) : null) !== (next.appointment_date ? parseUtcMs(next.appointment_date) : null)) {
      await addAppointmentEvent(
        id, owner.id, 'appointment_rescheduled',
        { appointment_date: existing.appointment_date, duration_minutes: existing.duration_minutes },
        { appointment_date: next.appointment_date, duration_minutes: next.duration_minutes },
        connection, run
      );
    }
    if (existing.status !== next.status) {
      await addAppointmentEvent(
        id, owner.id, next.status === 'cancelled' ? 'appointment_cancelled' : 'status_changed',
        { status: existing.status },
        { status: next.status },
        connection, run
      );
    }
    if (String(existing.contact_id ?? '') !== String(next.contact_id ?? '')) {
      await addAppointmentEvent(
        id, owner.id, 'contact_changed',
        { contact_id: existing.contact_id },
        { contact_id: next.contact_id ?? null },
        connection, run
      );
    }
    if (String(existing.lead_id ?? '') !== String(next.lead_id ?? '')) {
      await addAppointmentEvent(
        id, owner.id, 'lead_changed',
        { lead_id: existing.lead_id },
        { lead_id: next.lead_id ?? null },
        connection, run
      );
    }

    const prevChanged = {};
    const nextChanged = {};
    for (const key of ['client_name', 'client_email', 'client_phone', 'meeting_type', 'meeting_location', 'meeting_url', 'notes', 'lead_status']) {
      if ((existing[key] ?? null) !== (next[key] ?? null)) {
        prevChanged[key] = existing[key] ?? null;
        nextChanged[key] = next[key] ?? null;
      }
    }
    if (Object.keys(nextChanged).length) {
      await addAppointmentEvent(id, owner.id, 'appointment_updated', prevChanged, nextChanged, connection, run);
    }

    return { id, version: data.version + 1 };
  });
}

export async function rescheduleAppointment(id, input, owner, { run = query, atomic = transaction } = {}) {
  const pg = isPg();
  if (!validRecordId(id)) throw new HttpError(404, 'Appointment not found.');
  const data = rescheduleAppointmentSchema.parse(input);
  const instant = toUtcMysqlDatetime(data.appointment_date, pg);

  return atomic(async connection => {
    const [existingRow] = await run(
      dialectSql('SELECT * FROM appointments WHERE id=? FOR UPDATE', 'SELECT * FROM appointments WHERE id=$1 FOR UPDATE'),
      [id],
      connection
    );
    if (!existingRow) throw new HttpError(404, 'Appointment not found.');
    const existing = serializeAppointment(existingRow);

    if (existing.version !== data.version) {
      throw new HttpError(409, 'Appointment changed. Reload before rescheduling.');
    }
    if (existing.status === 'completed') {
      throw new HttpError(409, 'Completed appointments cannot be rescheduled.');
    }

    const nextDuration = data.duration_minutes !== undefined ? (data.duration_minutes ?? 30) : (existing.duration_minutes ?? 30);
    const nextStatus = existing.status === 'cancelled' ? 'confirmed' : existing.status;

    await checkAppointmentConflict(instant, nextDuration, connection, run, id);

    const nextType = data.meeting_type !== undefined ? data.meeting_type : existing.meeting_type;
    const nextLocation = data.meeting_location !== undefined ? (data.meeting_location || null) : existing.meeting_location;
    const nextUrl = data.meeting_url !== undefined ? (data.meeting_url || null) : existing.meeting_url;

    const result = await run(
      dialectSql(
        `UPDATE appointments
         SET appointment_date=?, duration_minutes=?, status=?,
             meeting_type=?, meeting_location=?, meeting_url=?,
             version=version+1, updated_at=UTC_TIMESTAMP()
         WHERE id=? AND version=?`,
        `UPDATE appointments
         SET appointment_date=$1, duration_minutes=$2, status=$3,
             meeting_type=$4, meeting_location=$5, meeting_url=$6,
             version=version+1, updated_at=CURRENT_TIMESTAMP
         WHERE id=$7 AND version=$8
         RETURNING id`
      ),
      [instant, nextDuration, nextStatus, nextType ?? null, nextLocation ?? null, nextUrl ?? null, id, data.version],
      connection
    );
    if (affectedCount(result, pg) !== 1) throw new HttpError(409, 'Appointment changed.');

    await addAppointmentEvent(
      id,
      owner.id,
      'appointment_rescheduled',
      { appointment_date: existing.appointment_date, duration_minutes: existing.duration_minutes, status: existing.status },
      { appointment_date: instant, duration_minutes: nextDuration, status: nextStatus, ...(data.reason ? { reason: data.reason } : {}) },
      connection,
      run
    );

    return { id, appointment_date: instant, duration_minutes: nextDuration, status: nextStatus, version: data.version + 1 };
  });
}

export async function cancelAppointment(id, input, owner, { run = query, atomic = transaction } = {}) {
  const pg = isPg();
  if (!validRecordId(id)) throw new HttpError(404, 'Appointment not found.');
  const data = cancelAppointmentSchema.parse(input);

  return atomic(async connection => {
    const [existingRow] = await run(
      dialectSql('SELECT * FROM appointments WHERE id=? FOR UPDATE', 'SELECT * FROM appointments WHERE id=$1 FOR UPDATE'),
      [id],
      connection
    );
    if (!existingRow) throw new HttpError(404, 'Appointment not found.');
    const existing = serializeAppointment(existingRow);

    if (existing.version !== data.version) {
      throw new HttpError(409, 'Appointment changed. Reload before cancelling.');
    }
    if (existing.status === 'cancelled') {
      return { id, status: 'cancelled', version: existing.version, unchanged: true };
    }
    if (existing.status === 'completed') {
      throw new HttpError(409, 'Completed appointments cannot be cancelled.');
    }

    const nextAdminNotes = data.admin_notes !== undefined ? (data.admin_notes || null) : existing.admin_notes;

    const result = await run(
      dialectSql(
        `UPDATE appointments
         SET status='cancelled', admin_notes=?, version=version+1, updated_at=UTC_TIMESTAMP()
         WHERE id=? AND version=?`,
        `UPDATE appointments
         SET status='cancelled', admin_notes=$1, version=version+1, updated_at=CURRENT_TIMESTAMP
         WHERE id=$2 AND version=$3
         RETURNING id`
      ),
      [nextAdminNotes ?? null, id, data.version],
      connection
    );
    if (affectedCount(result, pg) !== 1) throw new HttpError(409, 'Appointment changed.');

    await addAppointmentEvent(
      id,
      owner.id,
      'appointment_cancelled',
      { status: existing.status, appointment_date: existing.appointment_date },
      { status: 'cancelled', ...(data.reason ? { reason: data.reason } : {}) },
      connection,
      run
    );

    return { id, status: 'cancelled', version: data.version + 1 };
  });
}
