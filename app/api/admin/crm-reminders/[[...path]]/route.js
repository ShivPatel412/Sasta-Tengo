import { admin, sameOrigin, rateLimit } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import { listReminders, reminderSummary, createReminder, updateReminder } from '../../../../../lib/crm-reminders.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'crm-reminders-read', String(owner.id));
    const { path = [] } = await context.params;
    const url = new URL(request.url);
    if (path.length === 0) return json(await listReminders(url, owner.id));
    if (path.length === 1 && path[0] === 'summary') return json(await reminderSummary(owner.id));
    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    const owner = await admin();
    sameOrigin(request);
    assertWritable();
    await rateLimit(request, 'crm-reminders-write', String(owner.id));
    const { path = [] } = await context.params;
    if (path.length === 0) return json(await createReminder(await body(request, 4096), owner), 201);
    throw new HttpError(404, 'Not found.');
  });
}

export async function PATCH(request, context) {
  return handle(async () => {
    const owner = await admin();
    sameOrigin(request);
    assertWritable();
    await rateLimit(request, 'crm-reminders-write', String(owner.id));
    const { path = [] } = await context.params;
    if (path.length === 1) return json(await updateReminder(path[0], await body(request, 4096), owner));
    throw new HttpError(404, 'Not found.');
  });
}
