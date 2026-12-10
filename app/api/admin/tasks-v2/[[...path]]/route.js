import { admin, rateLimit, sameOrigin } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import {
  addManualTimeEntry,
  addSubtask,
  addTaskDependency,
  createTaskV2,
  deleteSavedFilter,
  deleteSubtask,
  deleteTaskV2,
  deleteTimeEntry,
  generateRecurrenceOccurrence,
  getTaskAnalytics,
  getTaskDetail,
  getTaskOverview,
  getTaskRemindersSummary,
  listSavedFilters,
  listTasksV2,
  recordTaskReminderNotice,
  removeTaskDependency,
  saveTaskFilter,
  searchLinkTargets,
  startTaskTimer,
  stopTaskTimer,
  updateSubtask,
  updateTaskV2
} from '../../../../../lib/md03-tasks.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'private, no-store' }
});

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'md03-tasks-read', String(owner.id));
    const { path = [] } = await context.params;
    const url = new URL(request.url);

    if (path.length === 0) return json(await listTasksV2(owner.id, url));
    if (path.length === 1 && path[0] === 'overview') return json(await getTaskOverview(owner.id));
    if (path.length === 1 && path[0] === 'analytics') return json(await getTaskAnalytics(owner.id, url.searchParams.get('days')));
    if (path.length === 1 && path[0] === 'link-targets') return json(await searchLinkTargets(owner.id, url.searchParams.get('search') || ''));
    if (path.length === 1 && path[0] === 'reminders') return json(await getTaskRemindersSummary(owner.id));
    if (path.length === 1 && path[0] === 'saved-filters') return json({ data: await listSavedFilters(owner.id) });
    if (path.length === 1) return json(await getTaskDetail(owner.id, path[0]));
    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md03-tasks-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 0) return json(await createTaskV2(owner.id, await body(request, 24000)), 201);
    if (path.length === 1 && path[0] === 'saved-filters') return json(await saveTaskFilter(owner.id, await body(request, 8000)), 201);
    if (path.length === 2 && path[1] === 'subtasks') return json(await addSubtask(owner.id, path[0], await body(request, 4000)), 201);
    if (path.length === 2 && path[1] === 'dependencies') return json(await addTaskDependency(owner.id, path[0], await body(request, 2000)), 201);
    if (path.length === 2 && path[1] === 'time-entries') return json(await addManualTimeEntry(owner.id, path[0], await body(request, 4000)), 201);
    if (path.length === 2 && path[1] === 'generate-occurrence') return json(await generateRecurrenceOccurrence(owner.id, path[0], await body(request, 2000).catch(() => ({}))));
    if (path.length === 2 && path[1] === 'reminder-notice') return json(await recordTaskReminderNotice(owner.id, path[0]));
    if (path.length === 3 && path[1] === 'timers' && path[2] === 'start') return json(await startTaskTimer(owner.id, path[0], await body(request, 4000)), 201);
    if (path.length === 4 && path[1] === 'timers' && path[3] === 'stop') return json(await stopTaskTimer(owner.id, path[0], path[2]));
    throw new HttpError(404, 'Not found.');
  });
}

export async function PUT(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md03-tasks-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1) return json(await updateTaskV2(owner.id, path[0], await body(request, 24000), false));
    throw new HttpError(404, 'Not found.');
  });
}

export async function PATCH(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md03-tasks-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1) {
      const payload = await body(request, 24000);
      const isStageMove = payload && typeof payload === 'object' && Object.keys(payload).every(k => k === 'status' || k === 'version') && 'status' in payload;
      return json(await updateTaskV2(owner.id, path[0], payload, isStageMove));
    }
    if (path.length === 3 && path[1] === 'subtasks') return json(await updateSubtask(owner.id, path[0], path[2], await body(request, 4000)));
    throw new HttpError(404, 'Not found.');
  });
}

export async function DELETE(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md03-tasks-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 2 && path[0] === 'saved-filters') return json(await deleteSavedFilter(owner.id, path[1]));
    if (path.length === 1) {
      const payload = await body(request, 2000).catch(() => ({}));
      const version = payload?.version ?? Number(new URL(request.url).searchParams.get('version'));
      return json(await deleteTaskV2(owner.id, path[0], version));
    }
    if (path.length === 3 && path[1] === 'subtasks') return json(await deleteSubtask(owner.id, path[0], path[2]));
    if (path.length === 3 && path[1] === 'dependencies') return json(await removeTaskDependency(owner.id, path[0], path[2]));
    if (path.length === 3 && path[1] === 'time-entries') return json(await deleteTimeEntry(owner.id, path[0], path[2]));
    throw new HttpError(404, 'Not found.');
  });
}
