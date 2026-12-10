import { admin, rateLimit, sameOrigin } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import {
  addBusinessGoal,
  addBusinessLedgerEntry,
  addBusinessLink,
  addBusinessOffering,
  createBusiness,
  exportBusinessLedgerCsv,
  getBusinessDetail,
  getBusinessOverview,
  listBusinesses,
  updateBusiness,
  updateBusinessGoal
} from '../../../../../lib/md13-business.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'private, no-store' }
});

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'md13-business-read', String(owner.id));
    const { path = [] } = await context.params;
    const url = new URL(request.url);

    if (path.length === 0) return json(await listBusinesses(owner.id, url));
    if (path.length === 1 && path[0] === 'overview') return json(await getBusinessOverview(owner.id, url));
    if (path.length === 1 && path[0] === 'export') {
      const { csv } = await exportBusinessLedgerCsv(owner.id);
      if (url.searchParams.get('format') === 'csv') {
        return new Response(csv, {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="business-ledger-report.csv"',
            'Cache-Control': 'private, no-store'
          }
        });
      }
      return json(await exportBusinessLedgerCsv(owner.id));
    }
    if (path.length === 1) return json(await getBusinessDetail(owner.id, path[0]));
    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md13-business-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 0) return json(await createBusiness(owner.id, await body(request, 32000)), 201);
    if (path.length === 2 && path[1] === 'offerings') return json(await addBusinessOffering(owner.id, path[0], await body(request, 8000)), 201);
    if (path.length === 2 && path[1] === 'ledger') return json(await addBusinessLedgerEntry(owner.id, path[0], await body(request, 8000)), 201);
    if (path.length === 2 && path[1] === 'goals') return json(await addBusinessGoal(owner.id, path[0], await body(request, 8000)), 201);
    if (path.length === 2 && path[1] === 'links') return json(await addBusinessLink(owner.id, path[0], await body(request, 4000)), 201);
    throw new HttpError(404, 'Not found.');
  });
}

export async function PUT(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md13-business-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1) return json(await updateBusiness(owner.id, path[0], await body(request, 32000)));
    if (path.length === 3 && path[1] === 'goals') return json(await updateBusinessGoal(owner.id, path[0], path[2], await body(request, 4000)));
    throw new HttpError(404, 'Not found.');
  });
}
