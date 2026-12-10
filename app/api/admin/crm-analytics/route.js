import { admin, rateLimit } from '../../../../lib/auth.mjs';
import { handle } from '../../../../lib/db.mjs';
import { crmAnalytics } from '../../../../lib/crm-analytics.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'crm-analytics', String(owner.id));
    return Response.json(await crmAnalytics(new URL(request.url)), {
      headers: { 'Cache-Control': 'private, no-store' }
    });
  });
}
