
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { admin } from '../../../../../lib/auth.mjs';
import { handle } from '../../../../../lib/db.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    await admin();
    const artifact = await readFile(join(process.cwd(), 'app/api/admin/ideas/canvas/ideas-notebook.html.gz'));
    const html = gunzipSync(artifact).toString('utf8');
    return Response.json({ html }, { headers: { 'Cache-Control': 'private, no-store' } });
  });
}
