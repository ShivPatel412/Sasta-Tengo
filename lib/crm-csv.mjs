import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { HttpError, query, transaction } from './db.mjs';
import { dialectSql, insertedId, isPg, whereBuilder } from './dialect-sql.mjs';
import { createSalesLeadSchema, salesStages, salesPriorities } from './crm-sales-leads.mjs';

export const csvMaxBytes = 262144; // 256 KB
export const csvMaxRows = 500;
export const csvEntities = ['leads', 'contacts'];

const contactImportSchema = z.object({
  name: z.string().trim().min(1).max(255),
  email: z.string().trim().pipe(z.email().max(255)),
  phone: z.string().trim().max(20)
    .refine(v => !v || (/^[+0-9 ().-]+$/.test(v) && v.replace(/\D/g, '').length >= 7), 'Invalid phone number.')
    .transform(v => v || null)
    .nullable()
    .optional()
}).strict();

export function sanitizeCsvCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  // Neutralize spreadsheet formula injection (CWE-1236)
  if (/^[\s]*[=+\-@\t\r]/.test(str) || /^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsv(headers, rows) {
  const lines = [headers.map(sanitizeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(headers.map(h => sanitizeCsvCell(row[h])).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

export function parseCsvText(csvText) {
  if (typeof csvText !== 'string' || !csvText.trim()) {
    throw new HttpError(422, 'CSV content is empty.');
  }
  if (Buffer.byteLength(csvText, 'utf8') > csvMaxBytes) {
    throw new HttpError(413, `CSV exceeds maximum size of ${csvMaxBytes} bytes.`);
  }

  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;

  const text = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (inQuotes) throw new HttpError(422, 'Malformed CSV: unclosed quote.');
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  const nonEmpty = rows.filter(r => r.some(v => v.trim() !== ''));
  if (nonEmpty.length < 2) {
    throw new HttpError(422, 'CSV must contain a header row and at least one data row.');
  }
  const headers = nonEmpty[0].map(h => h.trim());
  if (headers.some(h => !h)) {
    throw new HttpError(422, 'CSV header columns cannot be empty.');
  }
  const dataRows = nonEmpty.slice(1);
  if (dataRows.length > csvMaxRows) {
    throw new HttpError(422, `CSV exceeds the limit of ${csvMaxRows} records per import.`);
  }
  return { headers, dataRows };
}

export async function exportCrmCsv(entity, url, run = query) {
  if (!csvEntities.includes(entity)) throw new HttpError(422, 'Unsupported export entity.');
  const pg = isPg();
  const limit = 2000;

  if (entity === 'leads') {
    const stage = url.searchParams.get('stage') || '';
    const w = whereBuilder(pg);
    if (stage) {
      if (!salesStages.includes(stage)) throw new HttpError(422, 'Invalid stage.');
      w.add('l.stage = ?', p => `l.stage = ${p}`, stage);
    }
    const rows = await run(`
      SELECT
        l.id, l.title, l.category, l.stage, l.priority,
        l.estimated_value, l.currency, l.expected_close_date,
        c.name AS contact_name, c.email AS contact_email,
        l.created_at, l.updated_at
      FROM next_crm_leads l
      LEFT JOIN contacts c ON c.id = l.contact_id
      ${w.where()}
      ORDER BY l.updated_at DESC, l.id DESC
      LIMIT ${limit}
    `, w.values);
    const headers = ['id', 'title', 'category', 'stage', 'priority', 'estimated_value', 'currency', 'expected_close_date', 'contact_name', 'contact_email', 'created_at', 'updated_at'];
    return { filename: 'crm-sales-leads.csv', csv: buildCsv(headers, rows) };
  }

  const rows = await run(
    dialectSql(
      `
    SELECT
      CAST(id AS CHAR) AS id,
      name, email, phone,
      IF(is_manual=1, 'manual', 'submission') AS origin,
      lead_status,
      created_at, updated_at
    FROM contacts
    ORDER BY id DESC
    LIMIT ${limit}
  `,
      `
    SELECT
      CAST(id AS TEXT) AS id,
      name, email, phone,
      CASE WHEN is_manual THEN 'manual' ELSE 'submission' END AS origin,
      lead_status,
      created_at, updated_at
    FROM contacts
    ORDER BY id DESC
    LIMIT ${limit}
  `
    )
  );
  const headers = ['id', 'name', 'email', 'phone', 'origin', 'lead_status', 'created_at', 'updated_at'];
  return { filename: 'crm-contacts.csv', csv: buildCsv(headers, rows) };
}

const importRequestSchema = z.object({
  entity: z.enum(csvEntities),
  csvText: z.string().min(1),
  mapping: z.record(z.string().max(64), z.string().max(120)).default({}),
  mode: z.enum(['preview', 'commit']).default('preview'),
  confirmImport: z.boolean().default(false),
  skipDuplicates: z.boolean().default(true),
  skipInvalid: z.boolean().default(false)
}).strict();

const digits = v => String(v ?? '').replace(/\D/g, '');

export async function processCrmCsvImport(input, owner, { run = query, atomic = transaction } = {}) {
  const req = importRequestSchema.parse(input);
  const { headers, dataRows } = parseCsvText(req.csvText);

  const headerIndex = new Map(headers.map((h, i) => [h, i]));
  const pickCell = (rawRow, targetField) => {
    const mappedCol = req.mapping[targetField] || targetField;
    const idx = headerIndex.get(mappedCol);
    if (idx === undefined) return '';
    return String(rawRow[idx] ?? '').trim();
  };

  const errors = [];
  const candidates = [];

  for (let i = 0; i < dataRows.length; i++) {
    const rowNumber = i + 2; // 1-based including header
    const rawRow = dataRows[i];

    if (req.entity === 'leads') {
      const stageRaw = pickCell(rawRow, 'stage').toLowerCase() || 'new';
      const priorityRaw = pickCell(rawRow, 'priority').toLowerCase() || 'normal';
      const estRaw = pickCell(rawRow, 'estimated_value');
      const curRaw = pickCell(rawRow, 'currency').toUpperCase() || 'INR';
      const closeRaw = pickCell(rawRow, 'expected_close_date');
      const payload = {
        title: pickCell(rawRow, 'title'),
        category: pickCell(rawRow, 'category') || null,
        stage: salesStages.includes(stageRaw) ? stageRaw : stageRaw,
        priority: salesPriorities.includes(priorityRaw) ? priorityRaw : priorityRaw,
        estimated_value: estRaw || null,
        currency: curRaw,
        expected_close_date: closeRaw || null,
        confirmDuplicate: true
      };
      const parsed = createSalesLeadSchema.safeParse(payload);
      if (!parsed.success) {
        errors.push({ row: rowNumber, message: parsed.error.issues.map(iss => `${iss.path.join('.') || 'row'}: ${iss.message}`).join('; ') });
      } else {
        candidates.push({ row: rowNumber, data: parsed.data });
      }
    } else {
      const payload = {
        name: pickCell(rawRow, 'name'),
        email: pickCell(rawRow, 'email'),
        phone: pickCell(rawRow, 'phone') || null
      };
      const parsed = contactImportSchema.safeParse(payload);
      if (!parsed.success) {
        errors.push({ row: rowNumber, message: parsed.error.issues.map(iss => `${iss.path.join('.') || 'row'}: ${iss.message}`).join('; ') });
      } else {
        candidates.push({ row: rowNumber, data: parsed.data });
      }
    }
  }

  // Detect duplicates against existing DB and within file
  const duplicates = [];
  const duplicateRowSet = new Set();

  if (req.entity === 'leads' && candidates.length) {
    const existingLeads = await run('SELECT LOWER(title) AS title_key FROM next_crm_leads');
    const existingSet = new Set(existingLeads.map(r => r.title_key));
    const seenInFile = new Set();
    for (const item of candidates) {
      const key = item.data.title.toLowerCase();
      if (existingSet.has(key) || seenInFile.has(key)) {
        duplicateRowSet.add(item.row);
        duplicates.push({
          row: item.row,
          value: item.data.title,
          reason: existingSet.has(key) ? 'Matches existing sales lead title' : 'Duplicate title in CSV file'
        });
      }
      seenInFile.add(key);
    }
  } else if (req.entity === 'contacts' && candidates.length) {
    const existingContacts = await run('SELECT LOWER(email) AS email_key, phone FROM contacts');
    const emailSet = new Set(existingContacts.map(r => r.email_key));
    const phoneSet = new Set(existingContacts.map(r => digits(r.phone)).filter(Boolean));
    const seenEmails = new Set();
    const seenPhones = new Set();
    for (const item of candidates) {
      const emailKey = item.data.email.toLowerCase();
      const phoneKey = digits(item.data.phone);
      const isDup = emailSet.has(emailKey) || seenEmails.has(emailKey) || (phoneKey && (phoneSet.has(phoneKey) || seenPhones.has(phoneKey)));
      if (isDup) {
        duplicateRowSet.add(item.row);
        duplicates.push({
          row: item.row,
          value: item.data.email,
          reason: 'Matches existing contact email/phone or duplicate in CSV'
        });
      }
      seenEmails.add(emailKey);
      if (phoneKey) seenPhones.add(phoneKey);
    }
  }

  if (req.mode === 'preview') {
    return {
      mode: 'preview',
      entity: req.entity,
      headers,
      totalRows: dataRows.length,
      validCount: candidates.length,
      invalidCount: errors.length,
      duplicateCount: duplicates.length,
      errors: errors.slice(0, 50),
      duplicates: duplicates.slice(0, 50),
      previewRows: candidates.slice(0, 15).map(c => ({
        row: c.row,
        duplicate: duplicateRowSet.has(c.row),
        ...c.data
      }))
    };
  }

  if (!req.confirmImport) {
    throw new HttpError(422, 'Explicit import confirmation is required before committing records.');
  }
  if (errors.length && !req.skipInvalid) {
    throw new HttpError(422, `Fix ${errors.length} invalid row(s) or enable skip invalid rows before importing.`);
  }

  const toInsert = candidates.filter(c => !(req.skipDuplicates && duplicateRowSet.has(c.row)));
  const skippedDuplicates = candidates.length - toInsert.length;

  const pg = isPg();
  const insertedIds = await atomic(async connection => {
    const ids = [];
    if (req.entity === 'leads') {
      for (const item of toInsert) {
        const id = randomUUID();
        const d = item.data;
        await run(
          dialectSql(
            `INSERT INTO next_crm_leads
              (id, contact_id, title, category, stage, priority, estimated_value, currency, expected_close_date, version, created_at, updated_at)
             VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
            `INSERT INTO next_crm_leads
              (id, contact_id, title, category, stage, priority, estimated_value, currency, expected_close_date, version, created_at, updated_at)
             VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`
          ),
          [id, d.title, d.category || null, d.stage, d.priority, d.estimated_value ?? null, d.currency, d.expected_close_date ?? null],
          connection
        );
        await run(
          dialectSql(
            `INSERT INTO next_crm_activity (lead_id, actor_id, event_type, previous_value, new_value, created_at)
             VALUES (?, ?, 'lead_created', NULL, ?, UTC_TIMESTAMP())`,
            `INSERT INTO next_crm_activity (lead_id, actor_id, event_type, previous_value, new_value, created_at)
             VALUES ($1, $2, 'lead_created', NULL, $3::jsonb, CURRENT_TIMESTAMP)`
          ),
          [id, owner.id, JSON.stringify({ stage: d.stage, source: 'csv_import' })],
          connection
        );
        ids.push(id);
      }
    } else {
      await run(
        dialectSql(
          'INSERT INTO next_booking_mutex (id) VALUES (2) ON DUPLICATE KEY UPDATE id=2',
          'INSERT INTO next_booking_mutex (id) VALUES (2) ON CONFLICT (id) DO UPDATE SET id=EXCLUDED.id'
        ),
        [],
        connection
      );
      for (const item of toInsert) {
        const d = item.data;
        const res = await run(
          dialectSql(
            `INSERT INTO contacts (name, email, phone, subject, message, is_read, is_manual, lead_status, created_at, updated_at)
             VALUES (?, ?, ?, '', '', 1, 1, 'new', UTC_TIMESTAMP(), UTC_TIMESTAMP())`,
            `INSERT INTO contacts (name, email, phone, subject, message, is_read, is_manual, lead_status, created_at, updated_at)
             VALUES ($1, $2, $3, '', '', true, true, 'new', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
             RETURNING id`
          ),
          [d.name, d.email, d.phone ?? null],
          connection
        );
        ids.push(insertedId(res, pg));
      }
    }
    return ids;
  });

  return {
    mode: 'commit',
    entity: req.entity,
    importedCount: insertedIds.length,
    skippedDuplicates,
    skippedInvalid: errors.length,
    insertedIds
  };
}
