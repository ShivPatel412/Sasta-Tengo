import { admin, rateLimit } from '../../../../lib/auth.mjs';
import { handle } from '../../../../lib/db.mjs';
import { searchCrmRecords } from '../../../../lib/crm-search.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'crm-search', String(owner.id));
    return Response.json(await searchCrmRecords(new URL(request.url)), {
      headers: { 'Cache-Control': 'private, no-store' }
    });
  });
}
