import { admin, sameOrigin, rateLimit } from '../../../../lib/auth.mjs';
import { body, handle, HttpError } from '../../../../lib/db.mjs';
import { crmNotificationStatus, syntheticNotificationPreview } from '../../../../lib/crm-notifications.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'notifications', String(owner.id));
    return json(await crmNotificationStatus());
  });
}

export async function POST(request) {
  return handle(async () => {
    const owner = await admin();
    sameOrigin(request);
    await rateLimit(request, 'notifications', String(owner.id));
    const input = await body(request, 1024);
    if (input.action === 'preview') {
      return json(syntheticNotificationPreview(input.kind));
    }
    throw new HttpError(422, 'Only synthetic dry-run previews are allowed from CRM.');
  });
}
