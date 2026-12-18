import { z } from 'zod';
import { HttpError, query, transaction } from './db.mjs';
import { affectedCount, dialectSql, insertedId, isPg } from './dialect-sql.mjs';
import { v7Source } from './v7-intake.mjs';
import { gamingWorkspace } from './gaming-v71.mjs';
import { gamingSnapshot } from './gaming-studio.mjs';
import { gamingV7 } from './gaming-v7.mjs';
import { listPortfolioMedia } from './local-media-storage.mjs';
import { portfolioThumbnailUrl } from './media-thumbnails.mjs';

export const studioReviewStates = ['PENDING_REVIEW', 'APPROVED', 'REJECTED', 'HOLD'];
export const studioSourceTypes = ['youtube_video', 'youtube_live', 'stream_vod'];
export const studioPlatforms = ['all', 'instagram', 'youtube', 'private'];
export const publicationStates = ['uploaded', 'scheduled', 'private', 'published', 'failed', 'unknown'];

export const stagedSourceSchema = z.object({
  request_id: z.uuid(),
  youtube_url: z.string().trim().min(1).max(500),
  source_type: z.enum(studioSourceTypes).default('youtube_video'),
  game_title: z.string().trim().max(120).default(''),
  notes: z.string().trim().max(500).default(''),
  rights_confirmed: z.literal(true)
}).strict();

export const reelReviewSchema = z.object({
  reel_key: z.string().trim().regex(/^[A-Za-z0-9._:-]{1,128}$/),
  job_id: z.string().trim().max(128).default(''),
  title: z.string().trim().max(255).default(''),
  game_title: z.string().trim().max(120).default(''),
  platform_target: z.enum(studioPlatforms).default('private'),
  review_status: z.enum(studioReviewStates),
  review_notes: z.string().trim().max(1000).default(''),
  version: z.number().int().min(0).max(1000000).default(0)
}).strict();

const finiteMetric = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);

export function classifyPlatformState(clip, platform) {
  const receipt = clip?.[platform];
  if (receipt?.url || String(receipt?.status || '').toUpperCase() === 'PUBLISHED') return 'published';
  const deliveryState = String(clip?.delivery?.platforms?.[platform] || '').toUpperCase();
  if (deliveryState.includes('FAIL') || deliveryState.includes('ERROR')) return 'failed';
  if (deliveryState.includes('UPLOAD')) return 'uploaded';
  const hasSchedule = (clip?.schedule || []).some(s => !s.platform || s.platform === platform);
  if (hasSchedule || deliveryState.includes('SCHEDUL')) return 'scheduled';
  if (clip?.render_status === 'PRIVATE_RENDERED' || clip?.approved === false) return 'private';
  if (receipt || deliveryState) return 'private';
  return 'unknown';
}

export async function createStagedSource(owner, input, run = query) {
  const pg = isPg();
  const parsed = stagedSourceSchema.parse(input);
  const verified = v7Source({
    request_id: parsed.request_id,
    youtube_url: parsed.youtube_url,
    rights_confirmed: parsed.rights_confirmed
  });
  const inferredType = parsed.youtube_url.includes('/live/') ? 'youtube_live' : parsed.source_type;

  const res = await run(dialectSql(`
    INSERT IGNORE INTO next_gaming_sources (
      owner_id, video_id, source_url, source_type, game_title, notes,
      rights_confirmed, dispatch_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 1, 'staged_only', UTC_TIMESTAMP(), UTC_TIMESTAMP())
  `, `
    INSERT INTO next_gaming_sources (
      owner_id, video_id, source_url, source_type, game_title, notes,
      rights_confirmed, dispatch_status, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, true, 'staged_only', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT (owner_id, video_id) DO NOTHING
    RETURNING id
  `), [owner, verified.video_id, verified.source_url, inferredType, parsed.game_title, parsed.notes]);

  if (!affectedCount(res, pg)) {
    const [existing] = await run(dialectSql('SELECT id, video_id, dispatch_status FROM next_gaming_sources WHERE owner_id = ? AND video_id = ?', 'SELECT id, video_id, dispatch_status FROM next_gaming_sources WHERE owner_id = $1 AND video_id = $2'), [owner, verified.video_id]);
    return {
      id: existing ? String(existing.id) : null,
      video_id: verified.video_id,
      source_url: verified.source_url,
      dispatch_status: existing?.dispatch_status || 'staged_only',
      duplicate: true,
      dispatch_enabled: false
    };
  }

  return {
    id: insertedId(res, pg),
    video_id: verified.video_id,
    source_url: verified.source_url,
    dispatch_status: 'staged_only',
    duplicate: false,
    dispatch_enabled: false
  };
}

export async function upsertReelReview(owner, input, runTx = transaction) {
  const pg = isPg();
  const data = reelReviewSchema.parse(input);
  return runTx(async connection => {
    const [existing] = await query(
      dialectSql('SELECT * FROM next_gaming_reel_reviews WHERE owner_id = ? AND reel_key = ? FOR UPDATE', 'SELECT * FROM next_gaming_reel_reviews WHERE owner_id = $1 AND reel_key = $2 FOR UPDATE'),
      [owner, data.reel_key],
      connection
    );
    if (!existing) {
      if (data.version > 0) throw new HttpError(409, 'Review state mismatch. Refresh queue first.');
      const res = await query(dialectSql(`
        INSERT INTO next_gaming_reel_reviews (
          owner_id, reel_key, job_id, title, game_title, platform_target,
          review_status, review_notes, publication_blocked, version, reviewed_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1, UTC_TIMESTAMP(), UTC_TIMESTAMP(), UTC_TIMESTAMP())
      `, `
        INSERT INTO next_gaming_reel_reviews (
          owner_id, reel_key, job_id, title, game_title, platform_target,
          review_status, review_notes, publication_blocked, version, reviewed_at, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        RETURNING id
      `), [owner, data.reel_key, data.job_id, data.title, data.game_title, data.platform_target, data.review_status, data.review_notes], connection);
      return {
        id: insertedId(res, pg),
        reel_key: data.reel_key,
        review_status: data.review_status,
        version: 1,
        publication_enabled: false
      };
    }

    const expectedVersion = data.version || Number(existing.version);
    if (Number(existing.version) !== expectedVersion) {
      throw new HttpError(409, 'This reel review changed on another device. Reload before saving.');
    }

    await query(dialectSql(`
      UPDATE next_gaming_reel_reviews
      SET review_status = ?, review_notes = ?, game_title = COALESCE(NULLIF(?, ''), game_title),
          platform_target = ?, publication_blocked = 1, reviewed_at = UTC_TIMESTAMP(),
          version = version + 1, updated_at = UTC_TIMESTAMP()
      WHERE id = ? AND owner_id = ? AND version = ?
    `, `
      UPDATE next_gaming_reel_reviews
      SET review_status = $1, review_notes = $2, game_title = COALESCE(NULLIF($3::text, ''), game_title),
          platform_target = $4, publication_blocked = true, reviewed_at = CURRENT_TIMESTAMP,
          version = version + 1, updated_at = CURRENT_TIMESTAMP
      WHERE id = $5 AND owner_id = $6 AND version = $7
    `), [data.review_status, data.review_notes, data.game_title, data.platform_target, existing.id, owner, expectedVersion], connection);

    return {
      id: String(existing.id),
      reel_key: data.reel_key,
      review_status: data.review_status,
      version: expectedVersion + 1,
      publication_enabled: false
    };
  });
}

export async function safeMediaInventory(env = process.env) {
  if (!env.MEDIA_STORAGE_ROOT) {
    return { configured: false, total: 0, items: [] };
  }
  try {
    const res = await listPortfolioMedia({ limit: 40, page: 1 });
    return {
      configured: true,
      total: Number(res.count || res.data?.length || 0),
      items: (res.data || []).map(item => ({
        filename: item.filename,
        mime: item.mime || null,
        size_bytes: finiteMetric(item.size),
        width: finiteMetric(item.width),
        height: finiteMetric(item.height),
        created_at: item.created_at || null,
        thumbnail_url: portfolioThumbnailUrl(item.filename)
      }))
    };
  } catch {
    return { configured: false, total: 0, items: [] };
  }
}

export function buildStudioDashboard({
  snapshot = null,
  submissions = [],
  stagedSources = [],
  reviews = [],
  mediaInventory = { configured: false, total: 0, items: [] },
  filters = {},
  now = Date.now()
}) {
  const ws = gamingWorkspace(snapshot, submissions, now);
  const legacy = gamingSnapshot(snapshot, now);
  const v7 = gamingV7(snapshot?.automations?.gaming_v7, now);
  const reviewMap = new Map(reviews.map(r => [r.reel_key, r]));

  const combinedRawReels = [];
  for (const job of ws.jobs) {
    for (const r of job.private_reels || []) {
      combinedRawReels.push({
        reel_key: r.id,
        job_id: r.job_id,
        source_video_id: job.video_id || '',
        title: r.title,
        game_title: '',
        preview_url: r.preview,
        download_url: r.download,
        thumbnail_url: r.cover,
        duration_seconds: finiteMetric(r.duration_seconds),
        width: finiteMetric(r.width),
        height: finiteMetric(r.height),
        fps: finiteMetric(r.fps),
        file_size_bytes: null,
        caption_preview: null,
        caption_mode: r.caption_mode || null,
        caption_fallback_reason: job.caption_fallback_reason || null,
        quality_score: null,
        qa_status: r.qa_status || 'NOT_REPORTED',
        render_status: r.render_status,
        created_at: job.updated || job.started || null,
        instagram: null,
        youtube: null,
        schedule: [],
        delivery: null,
        views: null,
        likes: null,
        comments: null
      });
    }
  }

  for (const clip of legacy.clips || []) {
    if (combinedRawReels.some(x => x.reel_key === clip.id)) continue;
    combinedRawReels.push({
      reel_key: String(clip.id),
      job_id: String(clip.job_id || ''),
      source_video_id: '',
      title: clip.title || 'Generated reel',
      game_title: clip.category || '',
      preview_url: clip.preview || null,
      download_url: null,
      thumbnail_url: clip.cover || null,
      duration_seconds: finiteMetric(clip.duration_seconds),
      width: null,
      height: null,
      fps: null,
      file_size_bytes: null,
      caption_preview: clip.caption || null,
      caption_mode: clip.caption_mode || null,
      caption_fallback_reason: clip.caption_fallback_reason || null,
      quality_score: finiteMetric(clip.quality_score),
      qa_status: clip.delivery?.review || 'Not reported',
      render_status: clip.render_status || 'UNKNOWN',
      created_at: clip.created_at || null,
      instagram: clip.instagram || null,
      youtube: clip.youtube || null,
      schedule: clip.schedule || [],
      delivery: clip.delivery || null,
      views: finiteMetric(clip.views ?? clip.instagram?.views ?? clip.youtube?.views),
      likes: finiteMetric(clip.likes ?? clip.instagram?.likes ?? clip.youtube?.likes),
      comments: finiteMetric(clip.comments ?? clip.instagram?.comments ?? clip.youtube?.comments)
    });
  }

  const enrichedReels = combinedRawReels.map(r => {
    const rev = reviewMap.get(r.reel_key);
    const igState = classifyPlatformState(r, 'instagram');
    const ytState = classifyPlatformState(r, 'youtube');
    const reviewStatus = rev?.review_status || (r.render_status === 'FAILED' ? 'HOLD' : 'PENDING_REVIEW');
    return {
      ...r,
      game_title: rev?.game_title || r.game_title || '',
      platform_target: rev?.platform_target || 'private',
      review_status: reviewStatus,
      review_notes: rev?.review_notes || '',
      review_version: rev ? Number(rev.version) : 0,
      reviewed_at: rev?.reviewed_at || null,
      instagram_state: igState,
      youtube_state: ytState,
      instagram_url: r.instagram?.url || null,
      youtube_url: r.youtube?.url || null
    };
  });

  // Include persisted review records whose feed items may be offline so review queue never disappears
  for (const rev of reviews) {
    if (!enrichedReels.some(r => r.reel_key === rev.reel_key)) {
      enrichedReels.push({
        reel_key: rev.reel_key,
        job_id: rev.job_id || '',
        source_video_id: '',
        title: rev.title || `Reel ${rev.reel_key.slice(0, 12)}`,
        game_title: rev.game_title || '',
        preview_url: null,
        download_url: null,
        thumbnail_url: null,
        duration_seconds: null,
        width: null,
        height: null,
        fps: null,
        file_size_bytes: null,
        caption_preview: null,
        caption_mode: null,
        caption_fallback_reason: null,
        quality_score: null,
        qa_status: 'NOT_REPORTED',
        render_status: 'FEED_UNAVAILABLE',
        created_at: rev.updated_at || rev.created_at || null,
        instagram: null,
        youtube: null,
        schedule: [],
        delivery: null,
        views: null,
        likes: null,
        comments: null,
        platform_target: rev.platform_target || 'private',
        review_status: rev.review_status,
        review_notes: rev.review_notes || '',
        review_version: Number(rev.version),
        reviewed_at: rev.reviewed_at || null,
        instagram_state: 'unknown',
        youtube_state: 'unknown',
        instagram_url: null,
        youtube_url: null
      });
    }
  }

  // Filtering (MD-06-07)
  const gameFilter = (filters.game || '').trim().toLowerCase();
  const sourceFilter = (filters.source || '').trim().toLowerCase();
  const statusFilter = (filters.status || '').trim().toUpperCase();
  const platformFilter = (filters.platform || 'all').trim().toLowerCase();
  const dateFrom = filters.date_from || '';
  const dateTo = filters.date_to || '';

  const filteredReels = enrichedReels.filter(r => {
    if (gameFilter && !r.game_title.toLowerCase().includes(gameFilter)) return false;
    if (sourceFilter && !`${r.title} ${r.source_video_id} ${r.job_id} ${r.reel_key}`.toLowerCase().includes(sourceFilter)) return false;
    if (statusFilter && statusFilter !== 'ALL') {
      if (statusFilter === 'FAILED') {
        if (r.render_status !== 'FAILED' && r.instagram_state !== 'failed' && r.youtube_state !== 'failed') return false;
      } else if (r.review_status !== statusFilter) {
        return false;
      }
    }
    if (platformFilter === 'instagram' && r.instagram_state === 'unknown' && r.platform_target !== 'instagram') return false;
    if (platformFilter === 'youtube' && r.youtube_state === 'unknown' && r.platform_target !== 'youtube') return false;
    if (platformFilter === 'private' && r.render_status !== 'PRIVATE_RENDERED' && r.platform_target !== 'private') return false;
    if (dateFrom && r.created_at && String(r.created_at).slice(0, 10) < dateFrom) return false;
    if (dateTo && r.created_at && String(r.created_at).slice(0, 10) > dateTo) return false;
    return true;
  });

  // Publishing overview counts per state for Instagram and YouTube (MD-06-08)
  const pubBreakdown = {
    instagram: Object.fromEntries(publicationStates.map(s => [s, 0])),
    youtube: Object.fromEntries(publicationStates.map(s => [s, 0]))
  };
  for (const r of enrichedReels) {
    pubBreakdown.instagram[r.instagram_state] = (pubBreakdown.instagram[r.instagram_state] || 0) + 1;
    pubBreakdown.youtube[r.youtube_state] = (pubBreakdown.youtube[r.youtube_state] || 0) + 1;
  }

  const numericQuality = enrichedReels.map(r => r.quality_score).filter(v => v !== null);
  const numericViews = enrichedReels.map(r => r.views).filter(v => v !== null);

  return {
    online: ws.online,
    feed_updated_at: ws.updated,
    dispatch_enabled: false,
    publication_enabled: false,
    overview: {
      sources_total: submissions.length + stagedSources.length,
      worker_submissions: submissions.length,
      staged_sources: stagedSources.length,
      generated_reels: enrichedReels.length,
      pending_reviews: enrichedReels.filter(r => r.review_status === 'PENDING_REVIEW').length,
      approved_reels: enrichedReels.filter(r => r.review_status === 'APPROVED').length,
      rejected_reels: enrichedReels.filter(r => r.review_status === 'REJECTED').length,
      hold_reels: enrichedReels.filter(r => r.review_status === 'HOLD').length,
      failed_jobs: ws.counts.held,
      published_total: snapshot ? (pubBreakdown.instagram.published + pubBreakdown.youtube.published) : null,
      v7_real_jobs: v7?.counts?.real?.total ?? null
    },
    sources: {
      worker_intake: submissions.map(s => ({
        request_id: s.request_id,
        video_id: s.video_id,
        source_url: `https://www.youtube.com/watch?v=${s.video_id}`,
        state: s.state,
        created_at: s.created_at
      })),
      staged_drafts: stagedSources.map(s => ({
        id: String(s.id),
        video_id: s.video_id,
        source_url: s.source_url,
        source_type: s.source_type,
        game_title: s.game_title || '',
        notes: s.notes || '',
        dispatch_status: s.dispatch_status,
        created_at: s.created_at
      }))
    },
    media_library: {
      storage_configured: mediaInventory.configured,
      portfolio_assets_total: mediaInventory.total,
      portfolio_assets: mediaInventory.items,
      reel_assets: enrichedReels.map(r => ({
        reel_key: r.reel_key,
        title: r.title,
        thumbnail_url: r.thumbnail_url,
        preview_url: r.preview_url,
        duration_seconds: r.duration_seconds,
        resolution: r.width && r.height ? `${r.width}x${r.height}` : null,
        fps: r.fps,
        file_size_bytes: r.file_size_bytes
      }))
    },
    reels: filteredReels,
    publishing_overview: {
      delivery_disabled: true,
      snapshot_available: Boolean(snapshot),
      platforms: pubBreakdown
    },
    analytics: {
      published_instagram: snapshot ? pubBreakdown.instagram.published : null,
      published_youtube: snapshot ? pubBreakdown.youtube.published : null,
      total_views: numericViews.length ? numericViews.reduce((a, b) => a + b, 0) : null,
      avg_quality_score: numericQuality.length ? Math.round((numericQuality.reduce((a, b) => a + b, 0) / numericQuality.length) * 10) / 10 : null
    }
  };
}
