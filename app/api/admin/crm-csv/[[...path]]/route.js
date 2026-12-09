import { admin, sameOrigin, rateLimit } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import { csvMaxBytes, exportCrmCsv, processCrmCsvImport } from '../../../../../lib/crm-csv.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'crm-csv', String(owner.id));
    const { path = [] } = await context.params;
    const url = new URL(request.url);
    if (path.length === 1 && path[0] === 'export') {
      const entity = url.searchParams.get('entity') || 'leads';
      const { filename, csv } = await exportCrmCsv(entity, url);
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'private, no-store',
          'X-Content-Type-Options': 'nosniff'
        }
      });
    }
    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    const owner = await admin();
    sameOrigin(request);
    await rateLimit(request, 'crm-csv', String(owner.id));
    const { path = [] } = await context.params;
    if (path.length === 1 && path[0] === 'import') {
      const payload = await body(request, csvMaxBytes + 16384);
      if (payload?.mode === 'commit') assertWritable();
      return Response.json(await processCrmCsvImport(payload, owner), {
        status: payload?.mode === 'commit' ? 201 : 200,
        headers: { 'Cache-Control': 'private, no-store' }
      });
    }
    throw new HttpError(404, 'Not found.');
  });
}
