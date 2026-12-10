import { admin, rateLimit } from '../../../../lib/auth.mjs';
import { handle, query } from '../../../../lib/db.mjs';
import { isPg } from '../../../../lib/dialect-sql.mjs';
import { controlSnapshot } from '../../../../lib/control-room.mjs';
import { gamingSubmissions } from '../../../../lib/gaming-intake.mjs';
import { buildV7Dashboard } from '../../../../lib/md07-v7-dashboard.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'md07-v7-read', String(owner.id));

    const [snapshot, submissions, dossiers, framingEvents] = await Promise.all([
      controlSnapshot().catch(() => null),
      gamingSubmissions(owner.id),
      query(`
        SELECT d.*, h.status AS head_status
        FROM next_v7_framing_dossiers d
        LEFT JOIN next_v7_framing_heads h ON h.source_sha256 = d.source_sha256 AND h.revision_id = d.revision_id
        ORDER BY d.created_at DESC
        LIMIT 100
      `).catch(() => []),
      query('SELECT sequence, candidate_id, revision_id, payload, created_at FROM next_v7_framing_events ORDER BY sequence DESC LIMIT 50').catch(() => [])
    ]);

    return Response.json(buildV7Dashboard({ snapshot, submissions, dossiers, framingEvents }), {
      headers: { 'Cache-Control': 'private, no-store' }
    });
  });
}
