import { admin, sameOrigin, rateLimit } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import { createCrmNote, updateCrmNote, getEntityTimeline } from '../../../../../lib/crm-notes.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'crm-notes-read', String(owner.id));
    const { path = [] } = await context.params;
    if (path.length === 1 && path[0] === 'timeline') {
      return json(await getEntityTimeline(new URL(request.url)));
    }
    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    const owner = await admin();
    sameOrigin(request);
    assertWritable();
    await rateLimit(request, 'crm-notes-write', String(owner.id));
    const { path = [] } = await context.params;
    if (path.length === 0) {
      return json(await createCrmNote(await body(request, 8192), owner), 201);
    }
    throw new HttpError(404, 'Not found.');
  });
}

export async function PUT(request, context) {
  return handle(async () => {
    const owner = await admin();
    sameOrigin(request);
    assertWritable();
    await rateLimit(request, 'crm-notes-write', String(owner.id));
    const { path = [] } = await context.params;
    if (path.length === 1) {
      return json(await updateCrmNote(path[0], await body(request, 8192), owner));
    }
    throw new HttpError(404, 'Not found.');
  });
}
