import { admin, rateLimit, sameOrigin } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError } from '../../../../../lib/db.mjs';
import {
  addKnowledgeLink,
  createCollection,
  createKnowledgeDocument,
  deleteKnowledgeLink,
  exportKnowledgeBundle,
  getKnowledgeDocumentDetail,
  getKnowledgeGraph,
  getKnowledgeOverview,
  importKnowledgeBundle,
  listCollections,
  listKnowledgeDocuments,
  queryKnowledgeRag,
  updateKnowledgeDocument
} from '../../../../../lib/md11-knowledge.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'private, no-store' }
});

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'md11-kb-read', String(owner.id));
    const { path = [] } = await context.params;
    const url = new URL(request.url);

    if (path.length === 0) return json(await listKnowledgeDocuments(owner.id, url));
    if (path.length === 1 && path[0] === 'overview') return json(await getKnowledgeOverview(owner.id));
    if (path.length === 1 && path[0] === 'collections') return json(await listCollections(owner.id));
    if (path.length === 1 && path[0] === 'graph') return json(await getKnowledgeGraph(owner.id));
    if (path.length === 1 && path[0] === 'export') return json(await exportKnowledgeBundle(owner.id));
    if (path.length === 1) return json(await getKnowledgeDocumentDetail(owner.id, path[0]));
    throw new HttpError(404, 'Not found.');
  });
}

export async function POST(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md11-kb-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 0) return json(await createKnowledgeDocument(owner.id, await body(request, 1600000)), 201);
    if (path.length === 1 && path[0] === 'collections') return json(await createCollection(owner.id, await body(request, 16000)), 201);
    if (path.length === 1 && path[0] === 'rag') return json(await queryKnowledgeRag(owner.id, await body(request, 4000)));
    if (path.length === 1 && path[0] === 'import') return json(await importKnowledgeBundle(owner.id, await body(request, 1600000)), 201);
    if (path.length === 2 && path[1] === 'links') return json(await addKnowledgeLink(owner.id, path[0], await body(request, 8000)), 201);
    throw new HttpError(404, 'Not found.');
  });
}

export async function PUT(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md11-kb-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1) return json(await updateKnowledgeDocument(owner.id, path[0], await body(request, 600000)));
    throw new HttpError(404, 'Not found.');
  });
}

export async function DELETE(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md11-kb-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 3 && path[1] === 'links') return json(await deleteKnowledgeLink(owner.id, path[0], path[2]));
    throw new HttpError(404, 'Not found.');
  });
}
