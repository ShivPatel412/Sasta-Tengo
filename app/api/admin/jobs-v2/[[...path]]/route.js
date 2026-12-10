import { admin, rateLimit, sameOrigin } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import {
  createInterviewV2,
  createJobDraftV2,
  createJobV2,
  createResumeV2,
  getJobDetailV2,
  getJobsWorkspaceData,
  recordJobFollowUpNotice,
  updateInterviewV2,
  updateJobV2
} from '../../../../../lib/md08-jobs.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'private, no-store' }
});

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'md08-jobs-read', String(owner.id));
    const { path = [] } = await context.params;
    const url = new URL(request.url);

    if (path.length === 0) return json(await getJobsWorkspaceData(owner.id, url));
    if (path.length === 1) return json(await getJobDetailV2(owner.id, path[0]));
    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md08-jobs-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 0) return json(await createJobV2(owner.id, await body(request, 64000)), 201);
    if (path.length === 1 && path[0] === 'resumes') return json(await createResumeV2(owner.id, await body(request, 24000)), 201);
    if (path.length === 2 && path[1] === 'drafts') return json(await createJobDraftV2(owner.id, path[0], await body(request, 32000)), 201);
    if (path.length === 2 && path[1] === 'interviews') return json(await createInterviewV2(owner.id, path[0], await body(request, 24000)), 201);
    if (path.length === 2 && path[1] === 'follow-up-notice') return json(await recordJobFollowUpNotice(owner.id, path[0]));
    throw new HttpError(404, 'Not found.');
  });
}

export async function PUT(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md08-jobs-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1) return json(await updateJobV2(owner.id, path[0], await body(request, 64000), false));
    throw new HttpError(404, 'Not found.');
  });
}

export async function PATCH(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md08-jobs-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1) {
      const payload = await body(request, 64000);
      const isMove = payload && typeof payload === 'object' && Object.keys(payload).every(k => k === 'stage' || k === 'version') && 'stage' in payload;
      return json(await updateJobV2(owner.id, path[0], payload, isMove));
    }
    if (path.length === 3 && path[1] === 'interviews') {
      return json(await updateInterviewV2(owner.id, path[0], path[2], await body(request, 24000)));
    }
    throw new HttpError(404, 'Not found.');
  });
}
