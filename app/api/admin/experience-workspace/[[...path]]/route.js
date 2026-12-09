import { admin, rateLimit, sameOrigin } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import {
  createExtendedExperience,
  exportExperienceData,
  getExperienceOverview,
  listExperienceWorkspace,
  updateExtendedExperience
} from '../../../../../lib/md05-experience.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'private, no-store' }
});

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'md05-experience-read', String(owner.id));
    const { path = [] } = await context.params;
    const url = new URL(request.url);

    if (path.length === 0) return json(await listExperienceWorkspace(owner.id, url));
    if (path.length === 1 && path[0] === 'overview') return json(await getExperienceOverview(owner.id));
    if (path.length === 1 && path[0] === 'export') {
      const format = url.searchParams.get('format') || 'json';
      const exported = await exportExperienceData(owner.id, format);
      return new Response(exported.body, {
        status: 200,
        headers: {
          'Content-Type': exported.contentType,
          'Content-Disposition': `attachment; filename="${exported.filename}"`,
          'Cache-Control': 'private, no-store'
        }
      });
    }
    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md05-experience-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 0) return json(await createExtendedExperience(owner.id, await body(request, 32000)), 201);
    throw new HttpError(404, 'Not found.');
  });
}

export async function PUT(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md05-experience-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1) return json(await updateExtendedExperience(owner.id, path[0], await body(request, 32000)));
    throw new HttpError(404, 'Not found.');
  });
}
