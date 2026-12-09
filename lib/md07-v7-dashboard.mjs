import { gamingBackendStatus } from './gaming-backend-status.mjs';
import { gamingV7 } from './gaming-v7.mjs';
import { gamingWorkspace } from './gaming-v71.mjs';

const safeNum = v => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);

export function buildV7Dashboard({
  snapshot = null,
  submissions = [],
  dossiers = [],
  framingEvents = [],
  now = Date.now()
}) {
  const ws = gamingWorkspace(snapshot, submissions, now);
  const v7 = gamingV7(snapshot?.automations?.gaming_v7, now);
  const backend = gamingBackendStatus(snapshot, submissions, now);

  const snapshotUpdated = snapshot?.updated_at && Number.isFinite(Date.parse(snapshot.updated_at))
    ? snapshot.updated_at
    : null;
  const ageMs = snapshotUpdated ? Math.max(0, now - Date.parse(snapshotUpdated)) : null;

  let workerStatus = 'OFFLINE';
  if (snapshotUpdated) {
    workerStatus = ageMs !== null && ageMs < 120000 && ws.online ? 'HEALTHY' : 'STALE';
  }

  // MD-07-02 Verified V7 Pipeline Stages (only supported by worker/collector data)
  const sampleWsJob = ws.jobs[0] || null;
  const sampleV7Job = v7?.jobs?.[0] || null;
  const pipelineStages = [
    {
      key: 'source_ingestion',
      label: 'Source Ingestion',
      supported: Boolean(submissions.length || sampleWsJob || sampleV7Job),
      state: sampleWsJob?.stages?.intake || (submissions.length ? 'SUBMITTED' : 'UNAVAILABLE'),
      detail: submissions.length ? `${submissions.length} source request(s)` : null
    },
    {
      key: 'transcription',
      label: 'Transcription',
      supported: Boolean(sampleWsJob),
      state: sampleWsJob?.stages?.transcription || 'UNAVAILABLE',
      detail: null
    },
    {
      key: 'gameplay_analysis',
      label: 'Gameplay Analysis',
      supported: Boolean(v7?.upstream || sampleWsJob),
      state: v7?.upstream?.emotional_analysis_status || sampleWsJob?.stages?.analysis || 'UNAVAILABLE',
      detail: v7?.upstream?.analysis_complete !== null && v7?.upstream?.analysis_complete !== undefined && v7?.upstream?.analysis_total !== null && v7?.upstream?.analysis_total !== undefined
        ? `${v7.upstream.analysis_complete}/${v7.upstream.analysis_total} analyzed`
        : null
    },
    {
      key: 'candidate_selection',
      label: 'Candidate Selection',
      supported: Boolean(dossiers.length || v7?.candidate_import?.status || sampleWsJob?.stages?.selection),
      state: v7?.candidate_import?.status || sampleWsJob?.stages?.selection || (dossiers.length ? 'DOSSIERS_PRESENT' : 'UNAVAILABLE'),
      detail: v7?.upstream?.approved_candidates !== null && v7?.upstream?.approved_candidates !== undefined
        ? `${v7.upstream.approved_candidates} approved candidates`
        : (dossiers.length ? `${dossiers.length} dossier(s)` : null)
    },
    {
      key: 'rendering',
      label: 'Rendering',
      supported: Boolean(sampleV7Job || sampleWsJob),
      state: sampleV7Job?.stage || sampleWsJob?.stages?.render || 'UNAVAILABLE',
      detail: sampleV7Job?.expected_frames != null && sampleV7Job?.completed_frames != null
        ? `${sampleV7Job.completed_frames}/${sampleV7Job.expected_frames} frames (${sampleV7Job.actual_renderer || 'renderer unreported'})`
        : null
    },
    {
      key: 'qa',
      label: 'Quality Assurance',
      supported: Boolean(sampleV7Job?.quality_status || sampleWsJob?.stages?.quality),
      state: sampleV7Job?.quality_status || sampleWsJob?.stages?.quality || 'UNAVAILABLE',
      detail: sampleV7Job?.corrective_repairs !== null && sampleV7Job?.corrective_repairs !== undefined
        ? `${sampleV7Job.corrective_repairs} corrective repair(s)`
        : null
    },
    {
      key: 'review',
      label: 'Human / Framing Review',
      supported: Boolean(dossiers.length || v7?.recovery?.R5 || sampleV7Job?.editorial_status),
      state: sampleV7Job?.editorial_status || v7?.recovery?.R5 || (dossiers.length ? 'PENDING_REVIEW' : 'UNAVAILABLE'),
      detail: null
    },
    {
      key: 'publication',
      label: 'Publication Gate',
      supported: true,
      state: 'DISABLED',
      detail: 'Manual HOLD · public_release_enabled=false'
    }
  ];

  // MD-07-04 Ranked Reel Candidates from real framing dossiers & upstream counts
  const candidates = dossiers.map(d => {
    let payload = {};
    try { payload = typeof d.payload === 'string' ? JSON.parse(d.payload) : (d.payload || {}); } catch { payload = {}; }
    const status = d.head_status || payload.status || 'PENDING_REVIEW';
    const previewAssets = Array.isArray(payload.samples)
      ? payload.samples.map(s => ({
          label: s.label,
          source_asset_id: s.source_asset?.asset_id || null,
          source_url: s.source_asset?.asset_id ? `/api/admin/gaming-v7/framing/assets/${s.source_asset.asset_id}` : null
        }))
      : [];
    return {
      candidate_id: d.candidate_id,
      source_sha256: d.source_sha256,
      revision_id: d.revision_id,
      quality_score: safeNum(payload.quality_score),
      confidence: safeNum(payload.confidence),
      status,
      production_allowed: false,
      hold_reason: status === 'HOLD' || status === 'CHANGES_REQUESTED' || status === 'PENDING_REVIEW'
        ? 'Manual framing & quality review required before staging'
        : null,
      alternatives_count: Array.isArray(payload.alternatives) ? payload.alternatives.length : 0,
      previews: previewAssets,
      created_at: d.created_at
    };
  }).sort((a, b) => (b.quality_score ?? -1) - (a.quality_score ?? -1));

  // MD-07-05 Quality Assurance & Video Preview aggregation
  const privateReels = ws.jobs.flatMap(j => j.private_reels || []);
  const qaItems = [
    ...privateReels.map(r => ({
      id: r.id,
      job_id: r.job_id,
      title: r.title,
      qa_status: r.qa_status || 'NOT_REPORTED',
      width: safeNum(r.width),
      height: safeNum(r.height),
      duration_seconds: safeNum(r.duration_seconds),
      fps: safeNum(r.fps),
      caption_mode: r.caption_mode || null,
      preview_url: r.preview,
      cover_url: r.cover
    })),
    ...(v7?.jobs || []).map(j => ({
      id: j.id,
      job_id: j.id,
      title: `V7 Job ${j.id.slice(0, 12)} (${j.mode})`,
      qa_status: j.quality_status || 'NOT_REPORTED',
      width: null,
      height: null,
      duration_seconds: null,
      fps: safeNum(j.composition_fps),
      caption_mode: null,
      preview_url: null,
      cover_url: null
    }))
  ];

  // MD-07-07 Checkpoints
  const checkpoints = [
    ...(v7?.recovery ? [
      { code: 'R2_BOUNDARY', label: 'Boundary Recovery', status: String(v7.recovery.R2 ?? 'Unavailable'), failures: v7.recovery.boundary_failures },
      { code: 'R3_RECOVERY', label: 'Segment Recovery', status: String(v7.recovery.R3 ?? 'Unavailable'), unrecoverable: v7.recovery.unrecoverable },
      { code: 'R4_EMOTIONAL', label: 'Emotional Review Checkpoint', status: `${v7.recovery.R4?.accepted ?? 0} accepted / ${v7.recovery.R4?.rejected ?? 0} rejected` },
      { code: 'R5_SELECTION', label: 'Shortlist & Selection', status: v7.recovery.R5 || 'NOT_REPORTED', revision_id: v7.recovery.revision_id },
      { code: 'R6_MIRROR', label: 'Framing Mirror Sync', status: v7.recovery.R6 || 'NOT_REPORTED' }
    ] : []),
    ...framingEvents.map(ev => {
      let parsed = {};
      try { parsed = typeof ev.payload === 'string' ? JSON.parse(ev.payload) : (ev.payload || {}); } catch { parsed = {}; }
      return {
        code: `FRAMING_SEQ_${ev.sequence}`,
        label: `Framing Decision (${ev.candidate_id})`,
        status: parsed.status || 'LOGGED',
        revision_id: ev.revision_id,
        created_at: ev.created_at
      };
    })
  ];

  // MD-07-09 Error Management (failures & eligibility, NO auto/actual retries)
  const errors = [
    ...ws.jobs.filter(j => ['FAILED', 'HOLD', 'REJECTED'].includes(j.state) || j.code).map(j => ({
      job_id: j.id,
      source: 'v7.1',
      code: j.code || j.state,
      summary: j.reason || 'Inspect private worker logs',
      audio_blockers: j.audio_blockers || [],
      retry_eligible: ws.online && j.actions.includes('retry'),
      retry_dispatch_enabled: false
    })),
    ...(v7?.jobs || []).filter(j => j.error || j.staging_error || ['EXHAUSTED', 'RECONCILIATION_REQUIRED', 'REJECTED'].includes(j.status)).map(j => ({
      job_id: j.id,
      source: 'v7',
      code: j.status,
      summary: j.staging_error || j.error || 'Worker reported failure',
      audio_blockers: [],
      retry_eligible: false,
      retry_dispatch_enabled: false
    }))
  ];

  // MD-07-10 Publishing Readiness & HOLD detection
  const hasHold = Boolean(
    candidates.some(c => ['HOLD', 'PENDING_REVIEW', 'CHANGES_REQUESTED', 'STALE'].includes(c.status)) ||
    errors.length > 0 ||
    v7?.upstream?.export_gate !== 'EXPORTED' ||
    v7?.recovery?.R5 !== 'APPROVED_FOR_PRODUCTION'
  );

  // MD-07-11 Pipeline Analytics (missing values remain null)
  const durations = ws.jobs.map(j => safeNum(j.duration_ms)).filter(v => v !== null);
  const avgDurationMs = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null;

  return {
    schema: 'md07-v7-dashboard-v1',
    public_release_enabled: false,
    auto_retry_enabled: false,
    worker_dispatch_enabled: false,
    worker_monitor: {
      status: workerStatus,
      snapshot_updated_at: snapshotUpdated,
      age_ms: ageMs,
      gpu_percent: safeNum(ws.health?.gpu_percent),
      gpu_used_mib: safeNum(ws.health?.gpu_used_mib),
      gpu_total_mib: safeNum(ws.health?.gpu_total_mib),
      ram_used: safeNum(ws.health?.ram_used),
      ram_total: safeNum(ws.health?.ram_total),
      disk_free: safeNum(ws.health?.disk),
      docker_online: Boolean(ws.health?.docker),
      n8n_online: Boolean(ws.health?.n8n)
    },
    pipeline_stages: pipelineStages,
    jobs: backend.jobs,
    production_jobs: backend.production?.jobs || [],
    candidates,
    qa: {
      items: qaItems,
      upstream: v7?.upstream || null,
      framing_decisions: v7?.recovery?.framing || null
    },
    checkpoints,
    errors,
    readiness: {
      hold_active: hasHold,
      export_gate: v7?.upstream?.export_gate || 'UNAVAILABLE',
      r5_status: v7?.recovery?.R5 || 'NOT_REPORTED',
      public_release_enabled: false,
      instagram_enabled: false,
      youtube_enabled: false,
      manual_approval_required: true
    },
    analytics: {
      v71_jobs_total: ws.jobs.length,
      v7_real_total: v7?.counts?.real?.total ?? null,
      v7_real_complete: v7?.counts?.real?.complete ?? null,
      v7_mock_total: v7?.counts?.mock?.total ?? null,
      failed_or_held_total: ws.online ? (ws.counts.held ?? errors.length) : (errors.length || null),
      rejected_candidates: v7?.recovery?.initial_rejected ?? null,
      avg_duration_ms: avgDurationMs
    }
  };
}
