import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import sharp from 'sharp';
import { query, closePostgresDatabase } from '../lib/db.mjs';
import {
  listExperienceWorkspace, getExperienceOverview,
  createExtendedExperience, updateExtendedExperience, exportExperienceData
} from '../lib/md05-experience.mjs';
import {
  createStagedSource, upsertReelReview, buildStudioDashboard
} from '../lib/md06-gaming.mjs';
import { buildV7Dashboard } from '../lib/md07-v7-dashboard.mjs';
import { saveV7Intake, v7Requests } from '../lib/v7-intake.mjs';
import { submitGamingVideo, gamingSubmissions } from '../lib/gaming-intake.mjs';
import { submitReelJob } from '../lib/reel-dispatch.mjs';
import { ingestFraming, listFraming, recordDecision, previewAsset, approvalExport, canonical } from '../lib/v7-framing.mjs';

const RUN_LIVE = process.env.PG06B_EXP_GAMING === '1';
const sha = v => createHash('sha256').update(v).digest('hex');

test('PG-06B.07 Experience & Gaming Studio Live Acceptance (sasta_pg05_val)', {
  skip: !RUN_LIVE,
  timeout: 120000
}, async () => {
  assert.equal(process.env.DB_DIALECT, 'postgres');
  assert.equal(process.env.PG_MIGRATION_STAGING, '1');
  assert.equal(process.env.PGAPP_SCHEMA, 'sasta_pg05_val');

  const suffix = randomBytes(6).toString('hex');
  const created = {
    ownerId: null,
    expIds: [],
    sourceIds: [],
    reviewIds: [],
    v7ReqIds: [],
    wfReqIds: [],
    framingSource: null,
    assetIds: [],
    dossierDigests: []
  };

  try {
    const [owner] = await query(
      "INSERT INTO users(name,email,password,created_at,updated_at) VALUES($1,$2,$3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP) RETURNING id,name,email",
      [`EG Owner ${suffix}`, `eg-owner-${suffix}@example.invalid`, await bcrypt.hash('synthetic', 4)]
    );
    created.ownerId = owner.id;

    // 1. Experience Workspace CRUD + Search + Export
    const exp = await createExtendedExperience(owner.id, {
      title: `Staff Engineer ${suffix}`,
      company: `Studio ${suffix}`,
      location: 'Remote',
      start_date: '2024-01-01',
      is_current: true,
      description: 'Architecture & distributed systems',
      highlights: ['PG Migration'],
      technologies: ['PostgreSQL', 'Next.js'],
      order: 1,
      employment_type: 'full_time',
      responsibilities: ['Lead architecture'],
      measurable_achievements: [{ metric: '99.9%', outcome: 'Uptime', impact_area: 'Reliability' }],
      certifications: [],
      supporting_references: [{ name: 'Ref', role: 'CTO', relationship: 'Manager', contact_note: 'Private' }],
      portfolio_visibility: 'draft_private',
      preview_notes: 'Private note'
    });
    created.expIds.push(exp.id);

    const expUpd = await updateExtendedExperience(owner.id, exp.id, {
      title: `Principal Engineer ${suffix}`,
      company: `Studio ${suffix}`,
      start_date: '2024-01-01',
      is_current: true,
      description: 'Updated systems',
      highlights: ['PG Migration'],
      technologies: ['PostgreSQL', 'Node.js'],
      order: 2,
      employment_type: 'contract',
      responsibilities: ['Scale infra'],
      measurable_achievements: [],
      certifications: [],
      supporting_references: [],
      portfolio_visibility: 'preview_ready',
      preview_notes: 'Edited note',
      version: 1
    });
    assert.equal(expUpd.version, 2);

    const expList = await listExperienceWorkspace(owner.id, new URL(`https://example.invalid/?search=${suffix}&employment_type=contract&skill=Node.js`));
    assert.equal(expList.total, 1);
    assert.equal(expList.data[0].profile_version, 2);
    const expOv = await getExperienceOverview(owner.id);
    assert.equal(expOv.summary.total_entries, 1);
    const csvExp = await exportExperienceData(owner.id, 'csv');
    assert.match(csvExp.body, new RegExp(suffix));

    // 2. Gaming Studio Sources + Reel Reviews
    const srcReq1 = randomUUID();
    const s1 = await createStagedSource(owner.id, {
      request_id: srcReq1,
      youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      source_type: 'youtube_video',
      game_title: `Game ${suffix}`,
      notes: 'Synthetic staged source',
      rights_confirmed: true
    });
    assert.equal(s1.duplicate, false);
    assert.equal(s1.dispatch_enabled, false);
    created.sourceIds.push(s1.id);

    const s1Dup = await createStagedSource(owner.id, {
      request_id: randomUUID(),
      youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      rights_confirmed: true
    });
    assert.equal(s1Dup.duplicate, true);
    assert.equal(s1Dup.id, s1.id);

    const rev1 = await upsertReelReview(owner.id, {
      reel_key: `reel-${suffix}-1`,
      job_id: `job-${suffix}`,
      title: `Clip ${suffix}`,
      game_title: `Game ${suffix}`,
      platform_target: 'private',
      review_status: 'HOLD',
      review_notes: 'Hold for QA',
      version: 0
    });
    assert.equal(rev1.version, 1);
    created.reviewIds.push(rev1.id);

    const rev2 = await upsertReelReview(owner.id, {
      reel_key: `reel-${suffix}-1`,
      review_status: 'APPROVED',
      review_notes: 'Approved safely',
      platform_target: 'instagram',
      version: 1
    });
    assert.equal(rev2.version, 2);
    assert.equal(rev2.publication_enabled, false);

    // 3. V7 Intake, Gaming V7.1 Submission (mock webhook), Reel Dispatch (mock webhook)
    const v7Id = randomUUID();
    const v7Saved = await saveV7Intake(owner.id, {
      request_id: v7Id,
      youtube_url: 'https://youtu.be/abcdefghijk',
      rights_confirmed: true
    });
    assert.equal(v7Saved.duplicate, false);
    created.v7ReqIds.push(v7Id);
    const v7Dup = await saveV7Intake(owner.id, {
      request_id: randomUUID(),
      youtube_url: 'https://youtu.be/abcdefghijk',
      rights_confirmed: true
    });
    assert.equal(v7Dup.duplicate, true);
    assert.equal((await v7Requests(owner.id)).length, 1);

    const v71Id = randomUUID();
    created.v7ReqIds.push(v71Id);
    const mockSub = await submitGamingVideo(owner.id, {
      request_id: v71Id,
      youtube_url: 'https://youtu.be/1234567890a',
      rights_confirmed: true
    }, {
      env: { ...process.env, STUDIO_N8N_WEBHOOK_KEY: 'k'.repeat(32) },
      workerState: async () => ({ state: 'UNKNOWN' }),
      send: async () => new Response(JSON.stringify({
        request_id: v71Id,
        video_id: '1234567890a',
        execution_id: '12345',
        status: 'ACCEPTED'
      }), { status: 200 })
    });
    assert.equal(mockSub.execution_id, '12345');
    assert.ok((await gamingSubmissions(owner.id)).some(r => r.request_id === v71Id));

    const reelReqId = randomUUID();
    created.wfReqIds.push(reelReqId);
    const reelRes = await submitReelJob(owner.id, {
      request_id: reelReqId,
      youtube_url: 'https://youtu.be/1234567890a',
      max_clips: 3,
      rights_confirmed: true
    }, {
      env: { ...process.env, REELS_N8N_WEBHOOK_URL: 'https://n8n.shivpatel.in/webhook/shiv-os-media-jobs-v1', REELS_N8N_WEBHOOK_AUTH: 'k'.repeat(32) },
      send: async () => new Response(JSON.stringify({ accepted: true, job_id: reelReqId }), { status: 200 })
    });
    assert.equal(reelRes.state, 'accepted');

    // 4. V7 Framing Assets + Revision + Dossier + List + Decision (bytea & RETURNING sequence)
    const imgBytes = await sharp({ create: { width: 10, height: 10, channels: 3, background: 'blue' } }).png().toBuffer();
    const assetId = sha(imgBytes);
    created.assetIds.push(assetId);
    await ingestFraming({
      kind: 'gaming_v7_framing',
      operation: 'asset',
      asset_id: assetId,
      mime: 'image/png',
      data_base64: imgBytes.toString('base64')
    });
    const fetchedAsset = await previewAsset(assetId);
    assert.equal(fetchedAsset.mime, 'image/png');
    assert.equal(sha(fetchedAsset.bytes), assetId);

    const sourceSha = sha(`source-${suffix}`);
    created.framingSource = sourceSha;
    const revDigest = sha(`rev-${suffix}`);
    await ingestFraming({
      kind: 'gaming_v7_framing',
      operation: 'revision',
      revision: { source_sha256: sourceSha, revision_id: 'rev-1', revision_digest: revDigest, status: 'APPROVED_FOR_PRODUCTION' }
    });

    const framingObj = {
      source_sha256: sourceSha,
      gameplay_crop: [0, 0, 1080, 1344],
      facecam_required: true,
      facecam_regions: [{ side: 'left', source_box: [0, 0, 200, 200], search_boxes: [] }]
    };
    const framingSha = sha(canonical(framingObj));
    const sampleObj = { asset_id: assetId, sha256: assetId };
    const samples = [
      { label: 'opening', at_ms: 1000, source_asset: sampleObj, preview_assets: { 'alt-1': sampleObj } },
      { label: 'setup', at_ms: 10000, source_asset: sampleObj, preview_assets: { 'alt-1': sampleObj } },
      { label: 'payoff', at_ms: 30000, source_asset: sampleObj, preview_assets: { 'alt-1': sampleObj } },
      { label: 'ending', at_ms: 48000, source_asset: sampleObj, preview_assets: { 'alt-1': sampleObj } }
    ];
    const dossier = {
      schema: 'v7-candidate-framing-draft-v1',
      mode: 'real',
      source_sha256: sourceSha,
      revision_id: 'rev-1',
      revision_digest: revDigest,
      timeline_sha256: sha(`timeline-${suffix}`),
      preview_evidence_sha256: sha(canonical(samples)),
      candidate_id: `cand-${suffix}`,
      interval: { start_ms: 0, end_ms: 50000 },
      source_dimensions: [1920, 1344],
      alternatives: [{
        id: 'alt-1',
        framing_sha256: framingSha,
        framing: framingObj,
        render_supported: true,
        warnings: []
      }],
      samples,
      quality_score: 92,
      confidence: 0.91,
      status: 'PENDING_REVIEW',
      production_allowed: false,
      continuous_visibility_proven: false,
      mandatory_checks: {
        source_verified: true,
        timeline_verified: true,
        previews_complete: true,
        preview_hashes_verified: true,
        framing_geometry_valid: true,
        facecam_sampled_visible: true
      }
    };
    const dosRes = await ingestFraming({ kind: 'gaming_v7_framing', operation: 'dossier', dossier });
    created.dossierDigests.push(dosRes.dossier_digest);

    const listedFraming = await listFraming({ source: sourceSha });
    assert.equal(listedFraming.candidates.length, 1);

    const decRes = await recordDecision(owner, {
      idempotency_key: randomUUID(),
      source_sha256: sourceSha,
      candidate_id: `cand-${suffix}`,
      revision_id: 'rev-1',
      revision_digest: revDigest,
      dossier_digest: dosRes.dossier_digest,
      status: 'APPROVED',
      alternative_id: 'alt-1',
      notes: 'Synthetic approval',
      full_interval_reviewed: true,
      expected_event_sequence: 0
    });
    assert.ok(Number.isInteger(decRes.sequence) && decRes.sequence >= 1);

    const exported = await approvalExport(sourceSha, 0, 's'.repeat(32));
    assert.equal(exported.schema, 'v7-framing-approval-export-v1');

    // Dashboards compile cleanly
    const studioDash = buildStudioDashboard({ reviews: await query('SELECT * FROM next_gaming_reel_reviews WHERE owner_id = $1', [owner.id]), submissions: await gamingSubmissions(owner.id) });
    assert.equal(studioDash.overview.approved_reels, 1);
    const v7Dash = buildV7Dashboard({ submissions: await gamingSubmissions(owner.id), dossiers: await query('SELECT d.*, h.status AS head_status FROM next_v7_framing_dossiers d LEFT JOIN next_v7_framing_heads h ON h.source_sha256 = d.source_sha256 AND h.revision_id = d.revision_id') });
    assert.ok(v7Dash.pipeline_stages.length > 0);
  } finally {
    try {
      if (created.framingSource) {
        await query('DELETE FROM next_v7_framing_events WHERE source_sha256 = $1', [created.framingSource]);
        await query('DELETE FROM next_v7_framing_candidates WHERE source_sha256 = $1', [created.framingSource]);
        await query('DELETE FROM next_v7_framing_dossiers WHERE source_sha256 = $1', [created.framingSource]);
        await query('DELETE FROM next_v7_framing_heads WHERE source_sha256 = $1', [created.framingSource]);
      }
      if (created.assetIds.length) await query('DELETE FROM next_v7_framing_assets WHERE asset_id = ANY($1)', [created.assetIds]);
      if (created.wfReqIds.length) await query('DELETE FROM next_workflow_runs WHERE request_id = ANY($1)', [created.wfReqIds]);
      if (created.v7ReqIds.length) await query('DELETE FROM next_v7_source_requests WHERE request_id = ANY($1)', [created.v7ReqIds]);
      if (created.reviewIds.length) await query('DELETE FROM next_gaming_reel_reviews WHERE id = ANY($1)', [created.reviewIds]);
      if (created.sourceIds.length) await query('DELETE FROM next_gaming_sources WHERE id = ANY($1)', [created.sourceIds]);
      if (created.expIds.length) {
        await query('DELETE FROM next_experience_profiles WHERE experience_id = ANY($1)', [created.expIds]);
        await query('DELETE FROM experience WHERE id = ANY($1)', [created.expIds]);
      }
      if (created.ownerId) await query('DELETE FROM users WHERE id = $1', [created.ownerId]);

      for (const table of ['experience', 'next_experience_profiles', 'next_gaming_sources', 'next_gaming_reel_reviews', 'next_v7_source_requests', 'next_workflow_runs', 'next_v7_framing_events', 'next_v7_framing_candidates', 'next_v7_framing_dossiers', 'next_v7_framing_heads', 'next_v7_framing_assets', 'users']) {
        const [r] = await query(`SELECT count(*)::int AS n FROM ${table}`);
        assert.equal(r.n, 0, `Synthetic cleanup incomplete for ${table}`);
      }
    } finally {
      await closePostgresDatabase();
    }
  }
});
