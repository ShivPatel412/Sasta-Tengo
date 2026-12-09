import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  HttpError,
  query,
  transaction
} from './db.mjs';

export const salesStages = [
  'new',
  'contacted',
  'qualified',
  'proposal_sent',
  'negotiation',
  'won',
  'lost',
  'on_hold'
];

export const salesPriorities = [
  'low',
  'normal',
  'high',
  'urgent'
];

const validCurrencies = new Set(
  typeof Intl.supportedValuesOf === 'function'
    ? Intl.supportedValuesOf('currency')
    : ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD']
);

const leadIdSchema = z.uuid();

const contactIdSchema = z.string()
  .regex(/^[1-9][0-9]{0,19}$/)
  .refine(value => BigInt(value) <= 18446744073709551615n);

function normalizeMoney(value) {
  if (value === null || value === undefined || value === '') return null;
  const trimmed = String(value).trim();
  if (!/^\d{1,13}(\.\d{1,2})?$/.test(trimmed)) return trimmed;
  const [whole, frac = ''] = trimmed.split('.');
  return `${whole}.${frac.padEnd(2, '0')}`;
}

const estimatedValueSchema = z.string()
  .trim()
  .regex(/^\d{1,13}(\.\d{1,2})?$/, 'Enter a non-negative amount with up to 2 decimal places.')
  .transform(normalizeMoney)
  .nullable()
  .optional();

const currencySchema = z.string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Use a 3-letter ISO currency code.')
  .refine(value => validCurrencies.has(value), 'Unsupported ISO currency code.');

const leadFields = {
  title: z.string().trim().min(1).max(255),

  contact_id: contactIdSchema
    .nullable().optional(),

  category: z.string().trim()
    .max(120).nullable().optional(),

  stage: z.enum(salesStages)
    .default('new'),

  priority: z.enum(salesPriorities)
    .default('normal'),

  estimated_value: estimatedValueSchema,

  currency: currencySchema
    .default('INR'),

  expected_close_date: z.iso.date()
    .nullable().optional(),

  confirmDuplicate: z.boolean()
    .default(false)
};

export const createSalesLeadSchema =
  z.object(leadFields).strict();

export const updateSalesLeadSchema =
  z.object({
    title: z.string().trim().min(1).max(255).optional(),
    contact_id: contactIdSchema.nullable().optional(),
    category: z.string().trim().max(120).nullable().optional(),
    stage: z.enum(salesStages).optional(),
    priority: z.enum(salesPriorities).optional(),
    estimated_value: estimatedValueSchema,
    currency: currencySchema.optional(),
    expected_close_date: z.iso.date().nullable().optional(),
    version: z.number()
      .int().positive().max(4294967294)
  }).strict();

function serializeLead(row) {
  if (!row) return row;
  return {
    ...row,
    contact_id: row.contact_id === null || row.contact_id === undefined
      ? null
      : String(row.contact_id),
    estimated_value: row.estimated_value === null || row.estimated_value === undefined
      ? null
      : String(row.estimated_value),
    expected_close_date: row.expected_close_date
      ? String(row.expected_close_date).slice(0, 10)
      : null,
    version: Number(row.version)
  };
}

async function validateContact(
  id, connection, run
) {
  if (!id) return;

  const rows = await run(
    'SELECT id FROM contacts WHERE id=? FOR UPDATE',
    [id], connection
  );

  if (!rows.length) {
    throw new HttpError(404, 'Contact not found.');
  }
}

async function addActivity(
  leadId,
  actorId,
  event,
  previous,
  next,
  connection,
  run
) {
  await run(`
    INSERT INTO next_crm_activity
      (lead_id,actor_id,event_type,
       previous_value,new_value,created_at)
    VALUES (?,?,?,?,?,UTC_TIMESTAMP())
  `, [
    leadId,
    actorId,
    event,
    previous === null
      ? null : JSON.stringify(previous),
    next === null
      ? null : JSON.stringify(next)
  ], connection);
}

async function checkDuplicateManualLead(data, connection, run) {
  if (data.confirmDuplicate) return;
  const clauses = ['LOWER(title)=LOWER(?)'];
  const values = [data.title];
  if (data.contact_id && data.category) {
    clauses.push("(contact_id=? AND LOWER(COALESCE(category,''))=LOWER(?) AND stage NOT IN ('won','lost'))");
    values.push(data.contact_id, data.category);
  }
  const matches = await run(
    `SELECT id, title, stage FROM next_crm_leads WHERE ${clauses.join(' OR ')} LIMIT 1 FOR UPDATE`,
    values,
    connection
  );
  if (matches.length) {
    throw new HttpError(
      409,
      'A similar or active sales lead already exists for this title or contact. Review existing leads or confirm to create a duplicate.'
    );
  }
}

export async function createSalesLead(
  input,
  owner,
  {run=query, atomic=transaction}={}
) {
  const data = createSalesLeadSchema.parse(input);
  const id = randomUUID();

  return atomic(async connection => {
    await validateContact(
      data.contact_id, connection, run
    );

    await checkDuplicateManualLead(data, connection, run);

    await run(`
      INSERT INTO next_crm_leads (
        id, contact_id, title, category,
        stage, priority, estimated_value,
        currency, expected_close_date,
        version, created_at, updated_at
      )
      VALUES (
        ?,?,?,?,?,?,?,?,?,1,
        UTC_TIMESTAMP(),UTC_TIMESTAMP()
      )
    `, [
      id,
      data.contact_id ?? null,
      data.title,
      data.category || null,
      data.stage,
      data.priority,
      data.estimated_value ?? null,
      data.currency,
      data.expected_close_date ?? null
    ], connection);

    await addActivity(
      id, owner.id, 'lead_created',
      null, {stage:data.stage},
      connection, run
    );

    return {id, version:1};
  });
}

export async function getSalesLead(
  id, run=query
) {
  leadIdSchema.parse(id);

  const [lead] = await run(`
    SELECT
      l.*,
      c.name AS contact_name,
      c.email AS contact_email,
      c.phone AS contact_phone
    FROM next_crm_leads l
    LEFT JOIN contacts c ON c.id = l.contact_id
    WHERE l.id=?
  `, [id]);

  if (!lead) {
    throw new HttpError(404, 'Lead not found.');
  }

  return serializeLead(lead);
}

export async function updateSalesLead(
  id,
  input,
  owner,
  {run=query, atomic=transaction}={}
) {
  leadIdSchema.parse(id);

  const data = updateSalesLeadSchema.parse(input);

  return atomic(async connection => {
    const [existingRow] = await run(`
      SELECT * FROM next_crm_leads
      WHERE id=? FOR UPDATE
    `, [id], connection);

    if (!existingRow) {
      throw new HttpError(404, 'Lead not found.');
    }

    const existing = serializeLead(existingRow);

    if (existing.version !== data.version) {
      throw new HttpError(
        409,
        'Lead changed. Reload before saving.'
      );
    }

    const pick = (key, fallback) =>
      Object.hasOwn(data, key) && data[key] !== undefined ? data[key] : fallback;

    const next = {
      contact_id: pick('contact_id', existing.contact_id),
      title: pick('title', existing.title),
      category: pick('category', existing.category),
      stage: pick('stage', existing.stage),
      priority: pick('priority', existing.priority),
      estimated_value: pick('estimated_value', existing.estimated_value),
      currency: pick('currency', existing.currency),
      expected_close_date: pick('expected_close_date', existing.expected_close_date)
    };
    if (next.category === '') next.category = null;

    await validateContact(
      next.contact_id, connection, run
    );

    const result = await run(`
      UPDATE next_crm_leads
      SET contact_id=?, title=?, category=?,
          stage=?, priority=?, estimated_value=?,
          currency=?, expected_close_date=?,
          version=version+1,
          updated_at=UTC_TIMESTAMP()
      WHERE id=? AND version=?
    `, [
      next.contact_id ?? null,
      next.title,
      next.category ?? null,
      next.stage,
      next.priority,
      next.estimated_value ?? null,
      next.currency,
      next.expected_close_date ?? null,
      id,
      data.version
    ], connection);

    if (result.affectedRows !== 1) {
      throw new HttpError(409, 'Lead changed.');
    }

    if (existing.stage !== next.stage) {
      await addActivity(
        id, owner.id, 'stage_changed',
        {stage:existing.stage},
        {stage:next.stage},
        connection, run
      );
    }

    if (
      String(existing.contact_id ?? '') !==
      String(next.contact_id ?? '')
    ) {
      await addActivity(
        id, owner.id, 'contact_changed',
        {contact_id:existing.contact_id},
        {contact_id:next.contact_id ?? null},
        connection, run
      );
    }

    const prevChanged = {};
    const nextChanged = {};
    for (const key of ['title', 'category', 'priority', 'estimated_value', 'currency', 'expected_close_date']) {
      if ((existing[key] ?? null) !== (next[key] ?? null)) {
        prevChanged[key] = existing[key] ?? null;
        nextChanged[key] = next[key] ?? null;
      }
    }

    await addActivity(
      id, owner.id, 'lead_updated',
      Object.keys(prevChanged).length ? prevChanged : null,
      Object.keys(nextChanged).length ? nextChanged : null,
      connection, run
    );

    return {
      id,
      version:data.version + 1
    };
  });
}

export async function listSalesLeads(
  url, run=query
) {
  const params = url.searchParams;

  const stage = params.get('stage');
  const priority = params.get('priority');
  const currency = params.get('currency');
  const contactId = params.get('contact_id');

  const search = (params.get('search') || '')
    .trim().slice(0,120);

  const requestedPage = Number(
    params.get('page') || 1
  );

  const page = Number.isSafeInteger(requestedPage)
    ? Math.min(10000, Math.max(1,requestedPage))
    : 1;

  const requestedLimit = Number(params.get('limit') || 50);
  const limit = Number.isSafeInteger(requestedLimit)
    ? Math.min(200, Math.max(1, requestedLimit))
    : 50;
  const offset = (page - 1) * limit;

  const filters = [];
  const values = [];

  if (stage) {
    filters.push('l.stage=?');
    values.push(z.enum(salesStages).parse(stage));
  }

  if (priority) {
    filters.push('l.priority=?');
    values.push(
      z.enum(salesPriorities).parse(priority)
    );
  }

  if (currency) {
    filters.push('l.currency=?');
    values.push(currencySchema.parse(currency));
  }

  if (contactId) {
    filters.push('l.contact_id=?');
    values.push(contactIdSchema.parse(contactId));
  }

  if (search) {
    filters.push(`(
      LOCATE(?,l.title)>0 OR
      LOCATE(?,COALESCE(l.category,''))>0 OR
      LOCATE(?,COALESCE(c.name,''))>0 OR
      LOCATE(?,COALESCE(c.email,''))>0
    )`);
    values.push(search,search,search,search);
  }

  const where = filters.length
    ? 'WHERE ' + filters.join(' AND ')
    : '';

  const [count] = await run(`
    SELECT COUNT(*) AS total
    FROM next_crm_leads l
    LEFT JOIN contacts c ON c.id = l.contact_id
    ${where}
  `, values);

  const rows = await run(`
    SELECT
      l.*,
      c.name AS contact_name,
      c.email AS contact_email,
      c.phone AS contact_phone,
      ls.resource AS source_resource,
      CAST(ls.record_id AS CHAR) AS source_record_id
    FROM next_crm_leads l
    LEFT JOIN contacts c ON c.id = l.contact_id
    LEFT JOIN next_crm_lead_sources ls ON ls.lead_id = l.id
    ${where}
    ORDER BY l.updated_at DESC,l.id DESC
    LIMIT ${limit} OFFSET ${offset}
  `, values);

  return {
    data:rows.map(serializeLead),
    count:Number(count.total),
    page,
    limit
  };
}

export function sumCurrencyValues(rows) {
  const totals = new Map();
  for (const row of rows) {
    if (row.estimated_value === null || row.estimated_value === undefined || row.estimated_value === '') continue;
    const match = String(row.estimated_value).trim().match(/^(\d+)(?:\.(\d{1,2}))?$/);
    if (!match) continue;
    const cents = BigInt(match[1]) * 100n + BigInt((match[2] || '').padEnd(2, '0'));
    const currency = String(row.currency || 'INR').toUpperCase();
    totals.set(currency, (totals.get(currency) || 0n) + cents);
  }
  return [...totals.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([currency, cents]) => {
      const whole = cents / 100n;
      const frac = String(cents % 100n).padStart(2, '0');
      return { currency, estimated_value: `${whole}.${frac}` };
    });
}

export async function listKanbanLeads(url, run = query) {
  const params = url.searchParams;
  const priority = params.get('priority');
  const currency = params.get('currency');
  const search = (params.get('search') || '').trim().slice(0, 120);
  const requestedPage = Number(params.get('page') || 1);
  const page = Number.isSafeInteger(requestedPage) ? Math.min(1000, Math.max(1, requestedPage)) : 1;
  const limit = 500;
  const offset = (page - 1) * limit;

  const filters = [];
  const values = [];

  if (priority) {
    filters.push('l.priority=?');
    values.push(z.enum(salesPriorities).parse(priority));
  }
  if (currency) {
    filters.push('l.currency=?');
    values.push(currencySchema.parse(currency));
  }
  if (search) {
    filters.push(`(
      LOCATE(?,l.title)>0 OR
      LOCATE(?,COALESCE(l.category,''))>0 OR
      LOCATE(?,COALESCE(c.name,''))>0 OR
      LOCATE(?,COALESCE(c.email,''))>0
    )`);
    values.push(search, search, search, search);
  }

  const where = filters.length ? 'WHERE ' + filters.join(' AND ') : '';

  const [countRows, rows] = await Promise.all([
    run(`
      SELECT COUNT(*) AS total
      FROM next_crm_leads l
      LEFT JOIN contacts c ON c.id = l.contact_id
      ${where}
    `, values),
    run(`
      SELECT
        l.*,
        c.name AS contact_name,
        c.email AS contact_email,
        c.phone AS contact_phone,
        ls.resource AS source_resource,
        CAST(ls.record_id AS CHAR) AS source_record_id
      FROM next_crm_leads l
      LEFT JOIN contacts c ON c.id = l.contact_id
      LEFT JOIN next_crm_lead_sources ls ON ls.lead_id = l.id
      ${where}
      ORDER BY l.updated_at DESC, l.id DESC
      LIMIT ${limit} OFFSET ${offset}
    `, values)
  ]);

  const serialized = rows.map(serializeLead);
  const total = Number(countRows[0].total);
  return {
    data: serialized,
    count: total,
    page,
    limit,
    hasMore: offset + serialized.length < total
  };
}

export async function salesPipelineStats(
  run=query
) {
  const stages = await run(`
    SELECT stage,COUNT(*) AS total
    FROM next_crm_leads
    GROUP BY stage
  `);

  const values = await run(`
    SELECT currency,stage,
           SUM(estimated_value) AS estimated_value,
           COUNT(estimated_value) AS valued_leads
    FROM next_crm_leads
    GROUP BY currency,stage
  `);

  const counts = Object.fromEntries(
    salesStages.map(stage => [stage,0])
  );

  for (const row of stages) {
    counts[row.stage] = Number(row.total);
  }

  const total = Object.values(counts)
    .reduce((a,b)=>a+b,0);

  return {
    total,
    active:total-counts.won-counts.lost-counts.on_hold,
    won:counts.won,
    lost:counts.lost,
    on_hold:counts.on_hold,
    stages:counts,
    values
  };
}

export const convertSalesLeadSchema =
  createSalesLeadSchema.extend({
    resource: z.enum([
      'contacts',
      'appointments'
    ]),
    record_id: contactIdSchema
  }).strict();

export async function convertSalesLead(
  input,
  owner,
  {run=query, atomic=transaction}={}
) {
  const data =
    convertSalesLeadSchema.parse(input);

  const id = randomUUID();

  return atomic(async connection => {

    const sourceQuery =
      data.resource === 'contacts'
        ? 'SELECT id,is_manual FROM contacts WHERE id=? FOR UPDATE'
        : 'SELECT id FROM appointments WHERE id=? FOR UPDATE';

    const [source] = await run(
      sourceQuery,
      [data.record_id],
      connection
    );

    if (!source) {
      throw new HttpError(
        404,
        'Original submission not found.'
      );
    }

    if (
      data.resource === 'contacts' &&
      Number(source.is_manual) === 1
    ) {
      throw new HttpError(
        422,
        'Manual contacts are not form submissions.'
      );
    }

    const [existing] = await run(`
      SELECT lead_id
      FROM next_crm_lead_sources
      WHERE resource=? AND record_id=?
      FOR UPDATE
    `, [
      data.resource,
      data.record_id
    ], connection);

    if (existing) {
      throw new HttpError(
        409,
        'This submission is already linked to a sales lead.'
      );
    }

    if (
      data.resource === 'contacts' &&
      data.contact_id &&
      data.contact_id !== data.record_id
    ) {
      throw new HttpError(
        422,
        'Contact association does not match the source.'
      );
    }

    const contactId =
      data.resource === 'contacts'
        ? data.record_id
        : data.contact_id ?? null;

    await validateContact(
      contactId,
      connection,
      run
    );

    await run(`
      INSERT INTO next_crm_leads (
        id,contact_id,title,category,
        stage,priority,estimated_value,
        currency,expected_close_date,
        version,created_at,updated_at
      )
      VALUES (
        ?,?,?,?,?,?,?,?,?,1,
        UTC_TIMESTAMP(),UTC_TIMESTAMP()
      )
    `, [
      id,
      contactId,
      data.title,
      data.category || null,
      data.stage,
      data.priority,
      data.estimated_value ?? null,
      data.currency,
      data.expected_close_date ?? null
    ], connection);

    try {
      await run(`
        INSERT INTO next_crm_lead_sources (
          lead_id,resource,record_id,created_at
        )
        VALUES (?,?,?,UTC_TIMESTAMP())
      `, [
        id,
        data.resource,
        data.record_id
      ], connection);
    } catch (error) {
      if (error?.code === 'ER_DUP_ENTRY') {
        throw new HttpError(
          409,
          'This submission is already linked to a sales lead.'
        );
      }
      throw error;
    }

    await addActivity(
      id,
      owner.id,
      'submission_converted',
      null,
      {
        resource:data.resource,
        record_id:data.record_id,
        stage:data.stage
      },
      connection,
      run
    );

    return {
      id,
      version:1,
      resource:data.resource,
      record_id:data.record_id
    };
  });
}

export async function getSalesLeadSources(
  id,
  run=query
) {
  leadIdSchema.parse(id);

  return run(`
    SELECT
      ls.resource,
      CAST(ls.record_id AS CHAR) AS record_id,
      ls.created_at,
      COALESCE(c.name, a.client_name) AS sender_name,
      COALESCE(c.email, a.client_email) AS sender_email,
      COALESCE(c.phone, a.client_phone) AS sender_phone,
      COALESCE(c.subject, LEFT(a.notes, 255)) AS summary,
      COALESCE(c.created_at, a.created_at) AS submitted_at
    FROM next_crm_lead_sources ls
    LEFT JOIN contacts c
      ON ls.resource = 'contacts' AND c.id = ls.record_id
    LEFT JOIN appointments a
      ON ls.resource = 'appointments' AND a.id = ls.record_id
    WHERE ls.lead_id=?
    ORDER BY ls.created_at DESC,ls.id DESC
  `, [id]);
}

export async function getSalesLeadActivity(
  id,
  run=query
) {
  leadIdSchema.parse(id);

  return run(`
    SELECT
      id,
      actor_id,
      event_type,
      previous_value,
      new_value,
      created_at
    FROM next_crm_activity
    WHERE lead_id=?
    ORDER BY created_at DESC,id DESC
    LIMIT 100
  `, [id]);
}

export async function searchSalesContacts(
  url,
  run=query
) {
  const search = (url.searchParams.get('search') || '').trim().slice(0, 120);
  const filters = [];
  const values = [];

  if (search) {
    filters.push(`(
      LOCATE(?, name) > 0 OR
      LOCATE(?, email) > 0 OR
      LOCATE(?, COALESCE(phone, '')) > 0 OR
      CAST(id AS CHAR) = ?
    )`);
    values.push(search, search, search, search);
  }

  const where = filters.length ? 'WHERE ' + filters.join(' AND ') : '';
  const rows = await run(`
    SELECT
      CAST(id AS CHAR) AS id,
      name,
      email,
      phone,
      is_manual,
      lead_status,
      created_at
    FROM contacts
    ${where}
    ORDER BY updated_at DESC, id DESC
    LIMIT 20
  `, values);

  return { data: rows };
}

export async function searchConvertibleSubmissions(
  url,
  run=query
) {
  const resource = url.searchParams.get('resource') || '';
  if (resource && !['contacts', 'appointments'].includes(resource)) {
    throw new HttpError(422, 'Invalid submission resource.');
  }
  const search = (url.searchParams.get('search') || '').trim().slice(0, 120);

  const clauses = [];
  const values = [];
  if (resource) {
    clauses.push('sub.resource=?');
    values.push(resource);
  }
  if (search) {
    clauses.push(`(
      LOCATE(?, sub.name) > 0 OR
      LOCATE(?, sub.email) > 0 OR
      LOCATE(?, COALESCE(sub.phone, '')) > 0 OR
      LOCATE(?, COALESCE(sub.summary, '')) > 0 OR
      CAST(sub.record_id AS CHAR) = ?
    )`);
    values.push(search, search, search, search, search);
  }
  const where = clauses.length ? 'WHERE ' + clauses.join(' AND ') : '';

  const rows = await run(`
    SELECT
      sub.resource,
      CAST(sub.record_id AS CHAR) AS record_id,
      sub.name,
      sub.email,
      sub.phone,
      sub.summary,
      sub.submission_kind,
      sub.created_at,
      ls.lead_id AS converted_lead_id
    FROM (
      SELECT
        'contacts' AS resource,
        id AS record_id,
        name,
        email,
        phone,
        subject AS summary,
        CASE WHEN subject LIKE 'Freelance landing page: %' THEN 'landing' ELSE 'contact' END AS submission_kind,
        created_at
      FROM contacts
      WHERE is_manual=0
      UNION ALL
      SELECT
        'appointments' AS resource,
        id AS record_id,
        client_name AS name,
        client_email AS email,
        client_phone AS phone,
        LEFT(notes, 255) AS summary,
        CASE WHEN request_data IS NOT NULL THEN 'project' WHEN appointment_date IS NOT NULL THEN 'booking' ELSE 'service' END AS submission_kind,
        created_at
      FROM appointments
    ) sub
    LEFT JOIN next_crm_lead_sources ls
      ON ls.resource = sub.resource AND ls.record_id = sub.record_id
    ${where}
    ORDER BY sub.created_at DESC, sub.record_id DESC
    LIMIT 25
  `, values);

  return { data: rows };
}

export const salesStageUpdateSchema = z.object({
  stage: z.enum(salesStages),
  version: z.number().int().positive()
    .max(4294967294)
}).strict();

export async function moveSalesLead(
  id,
  input,
  owner,
  {run=query, atomic=transaction}={}
) {
  leadIdSchema.parse(id);

  const data =
    salesStageUpdateSchema.parse(input);

  return atomic(async connection => {

    const [existing] = await run(`
      SELECT stage,version
      FROM next_crm_leads
      WHERE id=? FOR UPDATE
    `, [id], connection);

    if (!existing) {
      throw new HttpError(
        404, 'Lead not found.'
      );
    }

    if (Number(existing.version) !== data.version) {
      throw new HttpError(
        409,
        'Lead changed. Reload before moving.'
      );
    }

    if (existing.stage === data.stage) {
      return {
        id,
        stage:existing.stage,
        version:data.version,
        unchanged:true
      };
    }

    const result = await run(`
      UPDATE next_crm_leads
      SET stage=?,
          version=version+1,
          updated_at=UTC_TIMESTAMP()
      WHERE id=? AND version=?
    `, [
      data.stage,
      id,
      data.version
    ], connection);

    if (result.affectedRows !== 1) {
      throw new HttpError(
        409, 'Lead changed.'
      );
    }

    await addActivity(
      id,
      owner.id,
      'stage_changed',
      {stage:existing.stage},
      {stage:data.stage},
      connection,
      run
    );

    return {
      id,
      stage:data.stage,
      version:data.version+1
    };
  });
}
