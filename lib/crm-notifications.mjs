import { query } from './db.mjs';
import { defaultPolicy, notificationPolicy, emailTemplate } from './notification-settings.mjs';
import { deliver } from './mail.mjs';

export async function crmNotificationStatus(run = query, env = process.env) {
  let policy = defaultPolicy;
  let policyAvailable = true;
  try {
    const rows = await run('SELECT policy FROM next_notification_preferences WHERE id=1');
    const raw = rows?.[0]?.policy;
    if (raw) policy = notificationPolicy.parse(typeof raw === 'string' ? JSON.parse(raw) : raw);
  } catch {
    policyAvailable = false;
  }

  let outbox = [];
  let outboxAvailable = true;
  try {
    outbox = await run(`
      SELECT
        o.id, o.kind, o.record_id, o.attempts, o.created_at, o.admin_sent_at, o.sent_at,
        COALESCE(s.status, CASE WHEN o.sent_at IS NOT NULL THEN 'sent' WHEN o.attempts > 0 THEN 'review_required' ELSE 'pending' END) AS status,
        s.error_code
      FROM next_mail_outbox o
      LEFT JOIN next_mail_delivery_state s ON s.outbox_id = o.id
      ORDER BY o.id DESC
      LIMIT 20
    `);
  } catch {
    try {
      outbox = await run(`
        SELECT id, kind, record_id, attempts, created_at, admin_sent_at, sent_at,
          CASE WHEN sent_at IS NOT NULL THEN 'sent' ELSE 'pending' END AS status, NULL AS error_code
        FROM next_mail_outbox
        ORDER BY id DESC
        LIMIT 20
      `);
    } catch {
      outboxAvailable = false;
    }
  }

  return {
    delivery_enabled: env.MAIL_DELIVERY_ENABLED === '1',
    policy,
    policyAvailable,
    outbox,
    outboxAvailable
  };
}

export function syntheticNotificationPreview(kind = 'contact') {
  const validKind = ['contact', 'request', 'rsvp', 'system'].includes(kind) ? kind : 'contact';
  const sample = {
    id: 'synthetic-preview',
    code: 'CRM_REMINDER_CHECK',
    request_data: validKind === 'request' ? { service: 'CRM Preview' } : null,
    payload: { name: 'Synthetic Preview' }
  };
  return {
    ...emailTemplate(validKind, sample),
    kind: validKind,
    sent: false,
    dry_run: true,
    delivery_enabled: process.env.MAIL_DELIVERY_ENABLED === '1'
  };
}

export async function runSyntheticDeliveryTest({ run = query, env = process.env } = {}) {
  // Never deliver real mail; force MAIL_DELIVERY_ENABLED=0 or inspect dry-run only.
  const sentMessages = [];
  const fakeTransport = () => ({
    sendMail: async msg => {
      sentMessages.push({ to: msg.to, subject: msg.subject, messageId: msg.messageId });
      return { messageId: msg.messageId };
    },
    close: () => {}
  });
  const count = await deliver({ run, env, createTransport: fakeTransport });
  return { delivered: count, simulated: sentMessages, real_delivery_enabled: env.MAIL_DELIVERY_ENABLED === '1' };
}
