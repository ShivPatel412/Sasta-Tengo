import { admin, sameOrigin, rateLimit } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import {
  appointmentOverview,
  listAppointments,
  getAppointment,
  createAppointment,
  updateAppointment,
  rescheduleAppointment,
  cancelAppointment
} from '../../../../../lib/crm-appointments.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'private, no-store' } });

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'crm-appointments-read', String(owner.id));
    const { path = [] } = await context.params;
    const url = new URL(request.url);

    if (path.length === 0) return json(await listAppointments(url));
    if (path.length === 1 && path[0] === 'overview') return json(await appointmentOverview(url));
    if (path.length === 1) return json(await getAppointment(path[0]));

    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    const owner = await admin();
    sameOrigin(request);
    assertWritable();
    await rateLimit(request, 'crm-appointments-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 0) {
      return json(await createAppointment(await body(request, 8192), owner), 201);
    }

    throw new HttpError(404, 'Not found.');
  });
}

export async function PUT(request, context) {
  return handle(async () => {
    const owner = await admin();
    sameOrigin(request);
    assertWritable();
    await rateLimit(request, 'crm-appointments-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1) {
      return json(await updateAppointment(path[0], await body(request, 8192), owner));
    }

    throw new HttpError(404, 'Not found.');
  });
}

export async function PATCH(request, context) {
  return handle(async () => {
    const owner = await admin();
    sameOrigin(request);
    assertWritable();
    await rateLimit(request, 'crm-appointments-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 2 && path[1] === 'reschedule') {
      return json(await rescheduleAppointment(path[0], await body(request, 4096), owner));
    }
    if (path.length === 2 && path[1] === 'cancel') {
      return json(await cancelAppointment(path[0], await body(request, 4096), owner));
    }

    throw new HttpError(404, 'Not found.');
  });
}
