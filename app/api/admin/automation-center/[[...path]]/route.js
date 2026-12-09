import { admin, rateLimit, sameOrigin } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import {
  getAutomationCenterData,
  getExecutionDetail,
  saveWorkflowMetadata,
  syncAutomationAlerts,
  triggerSafeRetry,
  triggerSyntheticManualRun
} from '../../../../../lib/md17-automation.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'private, no-store' }
});

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'md17-automation-read', String(owner.id));
    const { path = [] } = await context.params;
    const url = new URL(request.url);

    if (path.length === 0) return json(await getAutomationCenterData(owner.id, url));
    if (path.length === 2 && path[0] === 'executions') return json(await getExecutionDetail(path[1]));
    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md17-automation-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1 && path[0] === 'metadata') return json(await saveWorkflowMetadata(owner.id, await body(request, 16000)));
    if (path.length === 1 && path[0] === 'manual-run') return json(await triggerSyntheticManualRun(owner.id, await body(request, 8000)), 201);
    if (path.length === 1 && path[0] === 'alerts-sync') return json(await syncAutomationAlerts(owner.id));
    if (path.length === 3 && path[0] === 'executions' && path[2] === 'retry') return json(await triggerSafeRetry(owner.id, path[1]));
    throw new HttpError(404, 'Not found.');
  });
}
