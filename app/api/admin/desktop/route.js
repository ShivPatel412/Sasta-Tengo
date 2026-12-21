import { admin, sameOrigin } from '../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../lib/db.mjs';
import {
  cancelDesktopTask,
  emergencyStopDesktop,
  getDesktopOverview,
  submitDesktopTask,
} from '../../../../lib/freefall-desktop.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    await admin();
    return Response.json(await getDesktopOverview(), { headers: { 'Cache-Control': 'no-store' } });
  });
}

export async function POST(request) {
  return handle(async () => {
    await admin();
    sameOrigin(request);
    assertWritable();
    const data = await body(request, 16000);
    const action = String(data?.action || '').trim();
    if (action === 'submit') {
      const task = await submitDesktopTask(data);
      return Response.json({ ok: true, task }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (action === 'cancel') {
      const task = await cancelDesktopTask(data.task_id);
      return Response.json({ ok: true, task }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (action === 'emergency_stop') {
      const result = await emergencyStopDesktop();
      return Response.json({ ok: true, ...result }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (action === 'approve' || action === 'reject') {
      throw new HttpError(403, 'Remote dashboard cannot bypass local human approval. Approve locally in AutoPilot Control Room (http://127.0.0.1:8769/).');
    }
    throw new HttpError(422, 'Unsupported desktop action.');
  });
}
