import { aiStreamType } from '../../../../../lib/ai-stream.mjs';
import { generationResponse } from '../../../../../lib/ai-stream-response.mjs';
import { admin, rateLimit, sameOrigin } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import {
  addPromptLink,
  createPrompt,
  createPromptCollection,
  exportPromptBundle,
  getPromptDetail,
  getPromptOverview,
  importPromptBundle,
  listPromptCollections,
  listPrompts,
  restorePromptRevision,
  savePromptEvaluation,
  testPromptTemplate,
  updatePrompt
} from '../../../../../lib/md15-prompts.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'private, no-store' }
});

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'md15-prompts-read', String(owner.id));
    const { path = [] } = await context.params;
    const url = new URL(request.url);

    if (path.length === 0) return json(await listPrompts(owner.id, url));
    if (path.length === 1 && path[0] === 'overview') return json(await getPromptOverview(owner.id));
    if (path.length === 1 && path[0] === 'collections') return json(await listPromptCollections(owner.id));
    if (path.length === 1 && path[0] === 'export') return json(await exportPromptBundle(owner.id));
    if (path.length === 1) return json(await getPromptDetail(owner.id, path[0]));
    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md15-prompts-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 0) return json(await createPrompt(owner.id, await body(request, 128000)), 201);
    if (path.length === 1 && path[0] === 'collections') return json(await createPromptCollection(owner.id, await body(request, 8000)), 201);
    if (path.length === 1 && path[0] === 'import') return json(await importPromptBundle(owner.id, await body(request, 1024000)), 201);
    if (path.length === 2 && path[1] === 'restore') return json(await restorePromptRevision(owner.id, path[0], await body(request, 4000)));
    if (path.length === 2 && path[1] === 'evaluations') return json(await savePromptEvaluation(owner.id, path[0], await body(request, 64000)), 201);
    if (path.length === 2 && path[1] === 'links') return json(await addPromptLink(owner.id, path[0], await body(request, 8000)), 201);
    if (path.length === 2 && path[1] === 'test') {
      const input = await body(request, 32000);
      if (input?.execute_runtime === true && request.headers.get('accept') === aiStreamType) {
        return generationResponse(request, deps => testPromptTemplate(owner.id, path[0], input, deps));
      }
      return json(await testPromptTemplate(owner.id, path[0], input, { signal: request.signal }));
    }
    throw new HttpError(404, 'Not found.');
  });
}

export async function PUT(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md15-prompts-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1) return json(await updatePrompt(owner.id, path[0], await body(request, 128000)));
    throw new HttpError(404, 'Not found.');
  });
}
