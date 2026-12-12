import { z } from 'zod';
import { ideaChat, ideaChatAvailable } from '../../../../../lib/idea-chat.mjs';
import { admin, rateLimit, sameOrigin } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import {
  addIdeaConversation,
  addIdeaDocument,
  addIdeaReminder,
  addIdeaResource,
  addIdeaRoadmapItem,
  convertIdeaToProjectWorkspace,
  createIdea,
  createIdeaFromConversation,
  deleteIdeaConversation,
  deleteIdeaDocument,
  deleteIdeaResource,
  deleteIdeaRoadmapItem,
  getIdeaDetail,
  getIdeaOverview,
  listIdeas,
  updateIdea,
  updateIdeaReminder,
  updateIdeaRoadmapItem
} from '../../../../../lib/md10-ideas.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'private, no-store' }
});

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'md10-ideas-read', String(owner.id));
    const { path = [] } = await context.params;
    const url = new URL(request.url);

    if (path.length === 0) return json(await listIdeas(owner.id, url));
    if (path.length === 1 && path[0] === 'chat') return json({available:ideaChatAvailable()});
    if (path.length === 1 && path[0] === 'overview') return json(await getIdeaOverview(owner.id));
    if (path.length === 1) return json(await getIdeaDetail(owner.id, path[0]));
    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md10-ideas-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 0) return json(await createIdea(owner.id, await body(request, 64000)), 201);
    if (path.length === 1 && path[0] === 'chat') {
      const data = await body(request, 520000);
      if (data.action === 'reply') return json({reply:await ideaChat(data.messages, false)});
      if (data.action === 'save') {
        const notes = await ideaChat(data.messages, true);
        const content = data.messages.map(({role,content}) => `${role === 'user' ? 'You' : 'Assistant'}\n${content}`).join('\n\n');
        return json(await createIdeaFromConversation(owner.id, {...notes,content}), 201);
      }
      if (data.action === 'import') {
        const input = z.object({title:z.string().trim().min(1).max(255),notes:z.string().trim().max(20000).default(''),
          content:z.string().trim().min(1).max(85000)}).parse(data);
        return json(await createIdeaFromConversation(owner.id, input), 201);
      }
      throw new HttpError(422, 'Invalid chat action.');
    }
    if (path.length === 2 && path[1] === 'conversations') return json(await addIdeaConversation(owner.id, path[0], await body(request, 260000)), 201);
    if (path.length === 2 && path[1] === 'documents') return json(await addIdeaDocument(owner.id, path[0], await body(request, 1600000)), 201);
    if (path.length === 2 && path[1] === 'resources') return json(await addIdeaResource(owner.id, path[0], await body(request, 16000)), 201);
    if (path.length === 2 && path[1] === 'roadmap') return json(await addIdeaRoadmapItem(owner.id, path[0], await body(request, 24000)), 201);
    if (path.length === 2 && path[1] === 'reminders') return json(await addIdeaReminder(owner.id, path[0], await body(request, 8000)), 201);
    if (path.length === 2 && path[1] === 'convert') return json(await convertIdeaToProjectWorkspace(owner.id, path[0], await body(request, 16000)), 201);
    throw new HttpError(404, 'Not found.');
  });
}

export async function PUT(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md10-ideas-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1) return json(await updateIdea(owner.id, path[0], await body(request, 128000)));
    if (path.length === 3 && path[1] === 'roadmap') return json(await updateIdeaRoadmapItem(owner.id, path[0], path[2], await body(request, 24000)));
    if (path.length === 3 && path[1] === 'reminders') return json(await updateIdeaReminder(owner.id, path[0], path[2], await body(request, 8000)));
    throw new HttpError(404, 'Not found.');
  });
}

export async function DELETE(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md10-ideas-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 3 && path[1] === 'conversations') return json(await deleteIdeaConversation(owner.id, path[0], path[2]));
    if (path.length === 3 && path[1] === 'documents') return json(await deleteIdeaDocument(owner.id, path[0], path[2]));
    if (path.length === 3 && path[1] === 'resources') return json(await deleteIdeaResource(owner.id, path[0], path[2]));
    if (path.length === 3 && path[1] === 'roadmap') return json(await deleteIdeaRoadmapItem(owner.id, path[0], path[2]));
    throw new HttpError(404, 'Not found.');
  });
}
