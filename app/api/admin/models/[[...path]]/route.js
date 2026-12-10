import { aiStreamType } from '../../../../../lib/ai-stream.mjs';
import { generationResponse } from '../../../../../lib/ai-stream-response.mjs';
import { admin, rateLimit, sameOrigin } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import {
  createBenchmarkRecord,
  createEvaluationRecord,
  createModelRecord,
  createRuntime,
  executePlaygroundRun,
  getModelLabOverview,
  listModelsAndRuntimes,
  probeRuntime,
  updateModelRecord
} from '../../../../../lib/md12-models.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'private, no-store' }
});

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'md12-models-read', String(owner.id));
    const { path = [] } = await context.params;
    const url = new URL(request.url);

    if (path.length === 0) return json(await listModelsAndRuntimes(owner.id, url));
    if (path.length === 1 && path[0] === 'overview') return json(await getModelLabOverview(owner.id));
    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md12-models-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 0) return json(await createModelRecord(owner.id, await body(request, 32000)), 201);
    if (path.length === 1 && path[0] === 'runtimes') return json(await createRuntime(owner.id, await body(request, 8000)), 201);
    if (path.length === 3 && path[0] === 'runtimes' && path[2] === 'probe') return json(await probeRuntime(owner.id, path[1]));
    if (path.length === 1 && path[0] === 'playground') {
      const input = await body(request, 24000);
      if (input?.stream === true && request.headers.get('accept') === aiStreamType) {
        return generationResponse(request, deps => executePlaygroundRun(owner.id, input, deps));
      }
      return json(await executePlaygroundRun(owner.id, input, { signal: request.signal }));
    }
    if (path.length === 1 && path[0] === 'benchmarks') return json(await createBenchmarkRecord(owner.id, await body(request, 16000)), 201);
    if (path.length === 1 && path[0] === 'evaluations') return json(await createEvaluationRecord(owner.id, await body(request, 32000)), 201);
    throw new HttpError(404, 'Not found.');
  });
}

export async function PUT(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md12-models-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1) return json(await updateModelRecord(owner.id, path[0], await body(request, 32000)));
    throw new HttpError(404, 'Not found.');
  });
}
