import { admin, sameOrigin, rateLimit } from '../../../../lib/auth.mjs';
import { assertWritable, body, handle } from '../../../../lib/db.mjs';
import { listCrmWhatsappOverview, applyCrmWhatsappControl } from '../../../../lib/crm-whatsapp.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'crm-sales-read', String(owner.id));
    return json(await listCrmWhatsappOverview(new URL(request.url)));
  });
}

export async function PATCH(request) {
  return handle(async () => {
    const owner = await admin();
    sameOrigin(request);
    assertWritable();
    await rateLimit(request, 'crm-sales-write', String(owner.id));
    return json(await applyCrmWhatsappControl(await body(request, 2048)));
  });
}
