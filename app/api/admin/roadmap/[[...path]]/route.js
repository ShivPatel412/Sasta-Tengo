import { admin, rateLimit, sameOrigin } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import {
  addMilestone,
  checkinHabit,
  createGoal,
  createHabit,
  createJournalEntry,
  createLearningItem,
  createSkillItem,
  getRoadmapOverview,
  listRoadmapWorkspace,
  syncDueGoalReminders,
  toggleMilestone,
  updateGoal
} from '../../../../../lib/md14-roadmap.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'private, no-store' }
});

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'md14-roadmap-read', String(owner.id));
    const { path = [] } = await context.params;
    const url = new URL(request.url);

    if (path.length === 0) return json(await listRoadmapWorkspace(owner.id, url));
    if (path.length === 1 && path[0] === 'overview') return json(await getRoadmapOverview(owner.id));
    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md14-roadmap-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 0) return json(await createGoal(owner.id, await body(request, 16000)), 201);
    if (path.length === 1 && path[0] === 'learning') return json(await createLearningItem(owner.id, await body(request, 8000)), 201);
    if (path.length === 1 && path[0] === 'skills') return json(await createSkillItem(owner.id, await body(request, 8000)), 201);
    if (path.length === 1 && path[0] === 'habits') return json(await createHabit(owner.id, await body(request, 4000)), 201);
    if (path.length === 1 && path[0] === 'journal') return json(await createJournalEntry(owner.id, await body(request, 24000)), 201);
    if (path.length === 1 && path[0] === 'reminders-sync') return json(await syncDueGoalReminders(owner.id));
    if (path.length === 2 && path[1] === 'milestones') return json(await addMilestone(owner.id, path[0], await body(request, 4000)), 201);
    if (path.length === 3 && path[0] === 'habits' && path[2] === 'checkin') return json(await checkinHabit(owner.id, path[1], await body(request, 2000)), 201);
    throw new HttpError(404, 'Not found.');
  });
}

export async function PUT(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md14-roadmap-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1) return json(await updateGoal(owner.id, path[0], await body(request, 16000)));
    if (path.length === 3 && path[1] === 'milestones') return json(await toggleMilestone(owner.id, path[0], path[2], await body(request, 2000)));
    throw new HttpError(404, 'Not found.');
  });
}
