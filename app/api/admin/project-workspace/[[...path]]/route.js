import { admin, rateLimit, sameOrigin } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import {
  addMilestone,
  addPhase,
  createProjectWorkspace,
  deletePhase,
  getProjectOverview,
  getProjectWorkspaceDetail,
  linkWorkspaceTask,
  listProjectWorkspaces,
  unlinkWorkspaceTask,
  updateMilestone,
  updatePhase,
  updateProjectWorkspace
} from '../../../../../lib/md04-projects.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'private, no-store' }
});

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'md04-projects-read', String(owner.id));
    const { path = [] } = await context.params;
    const url = new URL(request.url);

    if (path.length === 0) return json(await listProjectWorkspaces(owner.id, url));
    if (path.length === 1 && path[0] === 'overview') return json(await getProjectOverview(owner.id));
    if (path.length === 1) return json(await getProjectWorkspaceDetail(owner.id, path[0]));
    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md04-projects-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 0) return json(await createProjectWorkspace(owner.id, await body(request, 64000)), 201);
    if (path.length === 2 && path[1] === 'phases') return json(await addPhase(owner.id, path[0], await body(request, 8000)), 201);
    if (path.length === 2 && path[1] === 'milestones') return json(await addMilestone(owner.id, path[0], await body(request, 8000)), 201);
    if (path.length === 2 && path[1] === 'tasks') return json(await linkWorkspaceTask(owner.id, path[0], await body(request, 2000)));
    throw new HttpError(404, 'Not found.');
  });
}

export async function PUT(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md04-projects-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1) return json(await updateProjectWorkspace(owner.id, path[0], await body(request, 64000)));
    throw new HttpError(404, 'Not found.');
  });
}

export async function PATCH(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md04-projects-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1) return json(await updateProjectWorkspace(owner.id, path[0], await body(request, 64000)));
    if (path.length === 3 && path[1] === 'phases') return json(await updatePhase(owner.id, path[0], path[2], await body(request, 8000)));
    if (path.length === 3 && path[1] === 'milestones') return json(await updateMilestone(owner.id, path[0], path[2], await body(request, 8000)));
    throw new HttpError(404, 'Not found.');
  });
}

export async function DELETE(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md04-projects-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 3 && path[1] === 'phases') return json(await deletePhase(owner.id, path[0], path[2]));
    if (path.length === 3 && path[1] === 'tasks') return json(await unlinkWorkspaceTask(owner.id, path[0], path[2]));
    throw new HttpError(404, 'Not found.');
  });
}
