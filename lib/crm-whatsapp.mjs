import { z } from 'zod';
import { HttpError, query, transaction } from './db.mjs';
import { updateConversation } from './lead-conversations.mjs';
import { updateWhatsappLead } from './shiv-whatsapp-leads.mjs';

export async function listCrmWhatsappOverview(url, run = query, env = process.env) {
  const search = (url.searchParams.get('search') || '').trim().slice(0, 100);
  const status = url.searchParams.get('status') || '';

  let inbound = [];
  let inboundAvailable = true;
  try {
    const filters = [];
    const args = [];
    if (status) {
      if (!['new', 'contacted', 'qualified', 'human_takeover', 'booking_requested', 'closed', 'opted_out'].includes(status)) {
        throw new HttpError(422, 'Invalid WhatsApp status.');
      }
      filters.push('status=?');
      args.push(status);
    }
    if (search) {
      filters.push('(LOCATE(?, sender)>0 OR LOCATE(?, name)>0 OR LOCATE(?, service)>0)');
      args.push(search, search, search);
    }
    const where = filters.length ? 'WHERE ' + filters.join(' AND ') : '';
    inbound = await run(
      `SELECT sender, name, service, budget, timeline, status, source, summary, booking_request, handoff_requested, follow_up_at, created_at, updated_at
       FROM shiv_whatsapp_leads ${where}
       ORDER BY updated_at DESC
       LIMIT 50`,
      args
    );
  } catch (err) {
    if (err instanceof HttpError) throw err;
    inboundAvailable = false;
  }

  let conversations = [];
  let conversationsAvailable = true;
  try {
    conversations = await run(
      `SELECT id, resource, CAST(record_id AS CHAR) AS record_id, phone, consent_version, consented_at, state, version, preferred_call_at, timezone, created_at, updated_at
       FROM next_lead_conversations
       ORDER BY updated_at DESC
       LIMIT 50`
    );
  } catch {
    conversationsAvailable = false;
  }

  return {
    automation_enabled: env.NEXT_PUBLIC_LEADS_ENABLED === '1',
    outbound_messaging_disabled: true,
    inbound_available: inboundAvailable,
    inbound,
    conversations_available: conversationsAvailable,
    conversations
  };
}

const whatsappActionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('conversation'),
    id: z.uuid(),
    version: z.number().int().positive(),
    state: z.enum(['human_takeover', 'opted_out'])
  }).strict(),
  z.object({
    kind: z.literal('inbound'),
    sender: z.string().regex(/^[1-9][0-9]{6,14}$/),
    status: z.enum(['new', 'contacted', 'qualified', 'human_takeover', 'booking_requested', 'closed', 'opted_out']),
    follow_up_at: z.iso.datetime().nullable().optional()
  }).strict()
]);

export async function applyCrmWhatsappControl(input, deps = { run: query, atomic: transaction }) {
  const data = whatsappActionSchema.parse(input);
  if (data.kind === 'conversation') {
    return updateConversation(data.id, { version: data.version, state: data.state }, deps);
  }
  const run = deps.run || query;
  const rows = await run('SELECT status FROM shiv_whatsapp_leads WHERE sender=?', [data.sender]);
  if (!rows.length) throw new HttpError(404, 'WhatsApp lead not found.');
  if (rows[0].status === 'opted_out' && data.status !== 'opted_out') {
    throw new HttpError(409, 'Opted-out WhatsApp leads cannot be moved back to active follow-up.');
  }
  return updateWhatsappLead({ sender: data.sender, status: data.status, follow_up_at: data.follow_up_at }, deps);
}
