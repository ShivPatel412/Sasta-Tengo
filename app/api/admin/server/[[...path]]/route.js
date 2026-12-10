import { admin, rateLimit, sameOrigin } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import {
  captureServerSnapshotHealth,
  getRedactedLogs,
  getServerOverview,
  recordBackupMetadata,
  requestServiceOperation
} from '../../../../../lib/md16-server.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'private, no-store' }
});

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'md16-server-read', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 0 || (path.length === 1 && path[0] === 'overview')) {
      return json(await getServerOverview(owner.id));
    }
    if (path.length === 1 && path[0] === 'logs') {
      return json(await getRedactedLogs(owner.id));
    }
    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md16-server-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1 && path[0] === 'capture') return json(await captureServerSnapshotHealth());
    if (path.length === 1 && path[0] === 'backups') return json(await recordBackupMetadata(owner.id, await body(request, 8000)), 201);
    if (path.length === 1 && path[0] === 'operations') return json(await requestServiceOperation(owner.id, await body(request, 4000)), 201);
    throw new HttpError(404, 'Not found.');
  });
}
