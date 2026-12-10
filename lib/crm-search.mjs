import { z } from 'zod';
import { HttpError, query } from './db.mjs';
import { salesStages, salesPriorities } from './crm-sales-leads.mjs';
import { appointmentStatuses } from './crm-appointments.mjs';
import { landingSubjectPrefix } from './form-sources.mjs';

export const crmSearchScopes = ['all', 'leads', 'contacts', 'appointments', 'submissions'];
export const crmSortFields = ['updated_at', 'created_at', 'title', 'value', 'close_date'];

export async function searchCrmRecords(url, run = query) {
  const params = url.searchParams;
  const scope = params.get('scope') || 'all';
  if (!crmSearchScopes.includes(scope)) throw new HttpError(422, 'Invalid search scope.');

  const sortBy = params.get('sortBy') || 'updated_at';
  if (!crmSortFields.includes(sortBy)) throw new HttpError(422, 'Invalid sort field.');

  const sortDir = (params.get('sortDir') || 'desc').toLowerCase();
  if (!['asc', 'desc'].includes(sortDir)) throw new HttpError(422, 'Invalid sort direction.');

  const search = (params.get('search') || '').trim().slice(0, 120);
  const stage = params.get('stage') || '';
  if (stage && !salesStages.includes(stage)) throw new HttpError(422, 'Invalid stage filter.');

  const priority = params.get('priority') || '';
  if (priority && !salesPriorities.includes(priority)) throw new HttpError(422, 'Invalid priority filter.');

  const status = params.get('status') || '';
  if (status && !appointmentStatuses.includes(status)) throw new HttpError(422, 'Invalid status filter.');

  const from = params.get('from') || '';
  const to = params.get('to') || '';
  if ([from, to].some(d => d && !z.iso.date().safeParse(d).success) || (from && to && from > to)) {
    throw new HttpError(422, 'Choose a valid date range.');
  }

  const page = Math.min(1000, Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1));
  const limit = Math.min(100, Math.max(1, Number.parseInt(params.get('limit') || '30', 10) || 30));
  const offset = (page - 1) * limit;

  const unionSql = `
    SELECT
      'lead' AS entity_type,
      l.id AS entity_id,
      l.title COLLATE utf8mb4_unicode_ci AS title,
      COALESCE(c.name, '') COLLATE utf8mb4_unicode_ci AS contact_name,
      COALESCE(c.email, '') COLLATE utf8mb4_unicode_ci AS contact_email,
      COALESCE(c.phone, '') COLLATE utf8mb4_unicode_ci AS contact_phone,
      l.stage COLLATE utf8mb4_unicode_ci AS stage_or_status,
      l.priority COLLATE utf8mb4_unicode_ci AS priority,
      l.estimated_value AS numeric_value,
      l.currency COLLATE utf8mb4_unicode_ci AS currency,
      l.expected_close_date AS close_or_event_date,
      COALESCE(l.category, '') COLLATE utf8mb4_unicode_ci AS subtitle,
      l.created_at,
      l.updated_at
    FROM next_crm_leads l
    LEFT JOIN contacts c ON c.id = l.contact_id
    UNION ALL
    SELECT
      'contact' AS entity_type,
      CAST(c.id AS CHAR) COLLATE utf8mb4_unicode_ci AS entity_id,
      c.name COLLATE utf8mb4_unicode_ci AS title,
      c.name COLLATE utf8mb4_unicode_ci AS contact_name,
      c.email COLLATE utf8mb4_unicode_ci AS contact_email,
      COALESCE(c.phone, '') COLLATE utf8mb4_unicode_ci AS contact_phone,
      c.lead_status COLLATE utf8mb4_unicode_ci AS stage_or_status,
      NULL AS priority,
      NULL AS numeric_value,
      NULL AS currency,
      NULL AS close_or_event_date,
      IF(c.is_manual = 1, 'Manual contact', c.subject) COLLATE utf8mb4_unicode_ci AS subtitle,
      c.created_at,
      c.updated_at
    FROM contacts c
    UNION ALL
    SELECT
      'appointment' AS entity_type,
      CAST(a.id AS CHAR) COLLATE utf8mb4_unicode_ci AS entity_id,
      a.client_name COLLATE utf8mb4_unicode_ci AS title,
      a.client_name COLLATE utf8mb4_unicode_ci AS contact_name,
      a.client_email COLLATE utf8mb4_unicode_ci AS contact_email,
      a.client_phone COLLATE utf8mb4_unicode_ci AS contact_phone,
      a.status COLLATE utf8mb4_unicode_ci AS stage_or_status,
      NULL AS priority,
      NULL AS numeric_value,
      NULL AS currency,
      DATE(a.appointment_date) AS close_or_event_date,
      COALESCE(a.meeting_type, LEFT(a.notes, 120), 'Appointment') COLLATE utf8mb4_unicode_ci AS subtitle,
      a.created_at,
      a.updated_at
    FROM appointments a
    UNION ALL
    SELECT
      'submission' AS entity_type,
      CONCAT('contacts:', c.id) COLLATE utf8mb4_unicode_ci AS entity_id,
      c.name COLLATE utf8mb4_unicode_ci AS title,
      c.name COLLATE utf8mb4_unicode_ci AS contact_name,
      c.email COLLATE utf8mb4_unicode_ci AS contact_email,
      COALESCE(c.phone, '') COLLATE utf8mb4_unicode_ci AS contact_phone,
      c.lead_status COLLATE utf8mb4_unicode_ci AS stage_or_status,
      NULL AS priority,
      NULL AS numeric_value,
      NULL AS currency,
      NULL AS close_or_event_date,
      CASE WHEN c.subject LIKE '${landingSubjectPrefix}%' THEN 'Landing page submission' ELSE c.subject END COLLATE utf8mb4_unicode_ci AS subtitle,
      c.created_at,
      c.updated_at
    FROM contacts c
    WHERE c.is_manual = 0
  `;

  const clauses = [];
  const values = [];

  if (scope !== 'all') {
    const map = { leads: 'lead', contacts: 'contact', appointments: 'appointment', submissions: 'submission' };
    clauses.push('u.entity_type = ?');
    values.push(map[scope]);
  }
  if (stage) {
    clauses.push('u.stage_or_status = ?');
    values.push(stage);
  }
  if (priority) {
    clauses.push('u.priority = ?');
    values.push(priority);
  }
  if (status) {
    clauses.push("u.entity_type = 'appointment' AND u.stage_or_status = ?");
    values.push(status);
  }
  if (from) {
    clauses.push('u.created_at >= ?');
    values.push(`${from} 00:00:00`);
  }
  if (to) {
    clauses.push('u.created_at < DATE_ADD(?, INTERVAL 1 DAY)');
    values.push(to);
  }
  if (search) {
    clauses.push(`(
      LOCATE(?, u.title) > 0 OR
      LOCATE(?, u.contact_name) > 0 OR
      LOCATE(?, u.contact_email) > 0 OR
      LOCATE(?, u.contact_phone) > 0 OR
      LOCATE(?, u.subtitle) > 0 OR
      LOCATE(?, u.entity_id) > 0
    )`);
    values.push(search, search, search, search, search, search);
  }

  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';
  const sortColumns = {
    updated_at: 'u.updated_at',
    created_at: 'u.created_at',
    title: 'u.title',
    value: 'COALESCE(u.numeric_value, -1)',
    close_date: 'COALESCE(u.close_or_event_date, "9999-12-31")'
  };
  const orderCol = sortColumns[sortBy];
  const dir = sortDir === 'asc' ? 'ASC' : 'DESC';

  const [countRows, rows] = await Promise.all([
    run(`SELECT COUNT(*) AS total FROM (${unionSql}) u ${where}`, values),
    run(`SELECT * FROM (${unionSql}) u ${where} ORDER BY ${orderCol} ${dir}, u.entity_id DESC LIMIT ${limit} OFFSET ${offset}`, values)
  ]);

  return {
    data: rows,
    count: Number(countRows[0].total),
    page,
    limit,
    scope,
    sortBy,
    sortDir
  };
}
