import { admin, currentSessionToken, rateLimit, sameOrigin } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import {
  exportSelectedWorkspaceData,
  getMasterSettings,
  revokeOtherSession,
  saveMasterSettings
} from '../../../../../lib/md09-settings.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'private, no-store' }
});

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'md09-settings-read', String(owner.id));
    const { path = [] } = await context.params;
    const url = new URL(request.url);

    if (path.length === 0) {
      const token = await currentSessionToken();
      return json(await getMasterSettings(owner, { token }));
    }
    if (path.length === 1 && path[0] === 'export') {
      const data = await exportSelectedWorkspaceData(owner.id, url.searchParams.get('scopes') || 'settings');
      return new Response(JSON.stringify(data, null, 2), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': 'attachment; filename="shivos-settings-export.json"',
          'Cache-Control': 'private, no-store'
        }
      });
    }
    throw new HttpError(404, 'Not found.');
  });
}

export async function PUT(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md09-settings-write', String(owner.id));
    const { path = [] } = await context.params;
    if (path.length === 0) return json(await saveMasterSettings(owner.id, await body(request, 24000)));
    throw new HttpError(404, 'Not found.');
  });
}

export async function DELETE(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md09-settings-write', String(owner.id));
    const { path = [] } = await context.params;
    if (path.length === 2 && path[0] === 'sessions') {
      await revokeOtherSession(owner.id, path[1]);
      return json({ ok: true });
    }
    throw new HttpError(404, 'Not found.');
  });
}
