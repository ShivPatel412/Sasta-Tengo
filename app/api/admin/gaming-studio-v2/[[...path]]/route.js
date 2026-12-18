import { admin, rateLimit, sameOrigin } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError, query } from '../../../../../lib/db.mjs';
import { dialectSql } from '../../../../../lib/dialect-sql.mjs';
import { controlSnapshot } from '../../../../../lib/control-room.mjs';
import { gamingSubmissions } from '../../../../../lib/gaming-intake.mjs';
import {
  buildStudioDashboard,
  createStagedSource,
  safeMediaInventory,
  upsertReelReview
} from '../../../../../lib/md06-gaming.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (value, status = 200) => Response.json(value, {
  status,
  headers: { 'Cache-Control': 'private, no-store' }
});

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    await rateLimit(request, 'md06-gaming-read', String(owner.id));
    const { path = [] } = await context.params;
    if (path.length > 0) throw new HttpError(404, 'Not found.');

    const sp = new URL(request.url).searchParams;
    const [snapshot, submissions, stagedSources, reviews, mediaInventory] = await Promise.all([
      controlSnapshot().catch(() => null),
      gamingSubmissions(owner.id),
      query(dialectSql('SELECT id, video_id, source_url, source_type, game_title, notes, dispatch_status, created_at FROM next_gaming_sources WHERE owner_id = ? ORDER BY id DESC LIMIT 100', 'SELECT id, video_id, source_url, source_type, game_title, notes, dispatch_status, created_at FROM next_gaming_sources WHERE owner_id = $1 ORDER BY id DESC LIMIT 100'), [owner.id]),
      query(dialectSql('SELECT * FROM next_gaming_reel_reviews WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 200', 'SELECT * FROM next_gaming_reel_reviews WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT 200'), [owner.id]),
      safeMediaInventory()
    ]);

    return json(buildStudioDashboard({
      snapshot,
      submissions,
      stagedSources,
      reviews,
      mediaInventory,
      filters: {
        game: sp.get('game') || '',
        source: sp.get('source') || '',
        date_from: sp.get('date_from') || '',
        date_to: sp.get('date_to') || '',
        status: sp.get('status') || '',
        platform: sp.get('platform') || 'all'
      }
    }));
  });
}

export async function POST(request, context) {
  return handle(async () => {
    sameOrigin(request);
    assertWritable();
    const owner = await admin();
    await rateLimit(request, 'md06-gaming-write', String(owner.id));
    const { path = [] } = await context.params;

    if (path.length === 1 && path[0] === 'sources') {
      const result = await createStagedSource(owner.id, await body(request, 8000));
      return json(result, result.duplicate ? 200 : 201);
    }
    if (path.length === 1 && path[0] === 'reviews') {
      const result = await upsertReelReview(owner.id, await body(request, 8000));
      return json(result, 200);
    }
    throw new HttpError(404, 'Not found.');
  });
}
