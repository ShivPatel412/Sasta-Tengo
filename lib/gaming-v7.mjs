// Only display bounded receipt metadata from the existing authenticated collector.
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const upstreamKeys = ['analysis_total','analysis_complete','reviews_flagged','reviews_attempted','reviews_corrected',
  'reviews_unresolved','reviews_invalid','context_proposals','approved_candidates',
  'analysis_windows_complete','analysis_windows_review_required','analysis_windows_invalid',
  'emotional_reviews_total','emotional_reviews_complete','emotional_reviews_accepted','emotional_reviews_rejected',
  'emotional_reviews_invalid','emotional_reviews_pending'];
const platformStates = ['DRAFT','STAGING','PROCESSING','STAGED','RECONCILIATION_REQUIRED','EXHAUSTED'];

export function gamingV7(input, now = Date.now()) {
  if (input?.schema !== 'v7-production-progress-v1' || !Array.isArray(input.jobs)) return null;
  const timestamp = Date.parse(input.updated_utc);
  if (!Number.isFinite(timestamp) || timestamp > now + 30000) return null;
  const jobs = input.jobs.slice(0, 200).filter(row =>
    /^[a-f0-9]{64}$/.test(row?.id || '') && ['real', 'mock'].includes(row.mode)
  ).map(row => ({
    id: row.id, mode: row.mode,
    status: ['QUEUED','RUNNING','RETRY_PENDING','SUCCEEDED','EXHAUSTED','RECONCILIATION_REQUIRED','CANCELLED','REJECTED'].includes(row.status) ? row.status : 'UNKNOWN',
    active: typeof row.active === 'boolean' ? row.active : null,
    attempts: Number.isInteger(row.attempts) && row.attempts >= 0 && row.attempts <= 3 ? row.attempts : null,
    expected_frames: Number.isInteger(row.expected_frames) && row.expected_frames > 0 && row.expected_frames <= 3600 ? row.expected_frames : null,
    completed_frames: Number.isInteger(row.completed_frames) && row.completed_frames >= 0 && row.completed_frames <= row.expected_frames ? row.completed_frames : null,
    stage: ['start','encode','cut_verified','verified','reuse','production_qa_started','production_qa_verified','audio_normalization','renderer_selected','renderer_fallback','composition_started','composition_frame','composition_verified','encoding_started','encoding_verified'].includes(row.stage) ? row.stage : null,
    requested_renderer: ['ffmpeg','hyperframes','auto'].includes(row.requested_renderer) ? row.requested_renderer : null,
    actual_renderer: ['ffmpeg','hyperframes'].includes(row.actual_renderer) ? row.actual_renderer : null,
    composition_completed_frames: Number.isInteger(row.composition_completed_frames) && row.composition_completed_frames >= 0 && row.composition_completed_frames <= row.expected_frames ? row.composition_completed_frames : null,
    composition_fps: Number.isFinite(row.composition_fps) && row.composition_fps >= 0 && row.composition_fps <= 100000 ? row.composition_fps : null,
    encoding_progress: Number.isFinite(row.encoding_progress) && row.encoding_progress >= 0 && row.encoding_progress <= 1 ? row.encoding_progress : null,
    fallback_status: ['NOT_NEEDED','PENDING','SUCCEEDED','FAILED','BLOCKED','AUTO_FFMPEG'].includes(row.fallback_status) ? row.fallback_status : null,
    fallback_reason: /^[A-Z][A-Z0-9_]{0,79}$/.test(row.fallback_reason || '') ? row.fallback_reason : null,
    corrective_repairs: Number.isInteger(row.corrective_repairs) && row.corrective_repairs >= 0 && row.corrective_repairs <= 2 ? row.corrective_repairs : null,
    staging_status: ['WAITING_CANDIDATE_EVIDENCE','WAITING_EDITORIAL_APPROVAL','REJECTED_EDITORIAL','WAITING_METADATA','READY_FOR_APPROVAL','APPROVED_FOR_PRIVATE_STAGING','BLOCKED'].includes(row.staging_status) ? row.staging_status : null,
    staging_error: row.staging_error ? String(row.staging_error).slice(0,250) : null,
    editorial_status:['PENDING','APPROVED','REJECTED','NOT_REPORTED'].includes(row.editorial_status)?row.editorial_status:'NOT_REPORTED',
    quality_status: ['PASS','FAIL','FAILED','RUNNING','NOT_REPORTED'].includes(row.quality_status) ? row.quality_status : 'NOT_REPORTED',
    error: row.error ? String(row.error).slice(0, 250) : null
  }));
  const upstream = Object.fromEntries(upstreamKeys.map(key => [key, count(input.upstream?.[key])]));
  upstream.emotional_analysis_status = ['ANALYSIS_PENDING','REVIEW_REQUIRED','REVIEWS_COMPLETE'].includes(input.upstream?.emotional_analysis_status) ? input.upstream.emotional_analysis_status : 'UNAVAILABLE';
  upstream.export_gate = ['WAITING_EXPORT','EXPORTED','INVALID_EXPORT'].includes(input.upstream?.export_gate) ? input.upstream.export_gate : 'UNAVAILABLE';
  upstream.context_snapshot_utc = Number.isFinite(Date.parse(input.upstream?.context_snapshot_utc)) ? input.upstream.context_snapshot_utc : null;
  const publishing = Object.fromEntries(['real','mock'].map(mode => [mode, Object.fromEntries(
    ['instagram','youtube'].map(platform => [platform, Object.fromEntries(platformStates.flatMap(status => {
      const value = count(input.publishing?.[mode]?.[platform]?.[status]);
      return value === null ? [] : [[status,value]];
    }))])
  )]));
  const importStatus = ['WAITING_EXPORT','READY_FOR_FRAMING','BOUNDARY_REVIEW_REQUIRED','READY_FOR_CANDIDATE_FRAMING','QUEUED','COMPLETE_EMPTY','BLOCKED'].includes(input.candidate_import?.status) ? input.candidate_import.status : null;
  return {schema:'v7-production-progress-v1', updated_utc: input.updated_utc, fresh: now - timestamp < 120000,
    public_release_enabled: false, jobs, upstream, publishing,
    recovery: input.recovery?.schema==='v7-recovery-progress-v1' && /^[a-f0-9]{64}$/.test(input.recovery.source_sha256||'') && (!input.upstream?.source_sha256 || input.upstream.source_sha256===input.recovery.source_sha256) ? {
      initial_inventory:count(input.recovery.initial_emotional?.receipt_inventory),
      current_proposals:count(input.recovery.initial_emotional?.current_proposals_total),
      corrective:count(input.recovery.corrective_emotional?.receipt_inventory),
      initial_accepted:count(input.recovery.initial_emotional?.outcomes?.ACCEPTED),initial_rejected:count(input.recovery.initial_emotional?.outcomes?.REJECTED),
      corrective_accepted:count(input.recovery.corrective_emotional?.outcomes?.ACCEPTED),corrective_rejected:count(input.recovery.corrective_emotional?.outcomes?.REJECTED),
      boundary_failures:count(input.recovery.R2?.total),unrecoverable:count(input.recovery.R3?.unrecoverable),
      draft_candidates:count(input.recovery.R5?.draft_candidates),approved_candidates:count(input.recovery.R5?.approved_candidates),shortlist:count(input.recovery.R5?.shortlist),
      revision_id:/^[A-Za-z0-9_-]{1,160}$/.test(input.recovery.R5?.revision_id||'')?input.recovery.R5.revision_id:null,
      R2:count(input.recovery.R2?.technically_recovered),R3:count(input.recovery.R3?.technically_recovered),
      R4:Object.fromEntries(['total','attempted','accepted','rejected','unresolved','pending','invalid'].map(k=>[k,count(input.recovery.R4?.[k])])),
      R5:['NOT_SELECTED','DRAFT_REVIEW_REQUIRED','APPROVED_FOR_PRODUCTION'].includes(input.recovery.R5?.status)?input.recovery.R5.status:'NOT_REPORTED',
      R6:['CURRENT','NOT_SYNCED'].includes(input.recovery.R6?.mirror_status)?input.recovery.R6.mirror_status:'NOT_REPORTED',
      framing:Object.fromEntries(['PENDING_REVIEW','APPROVED','REJECTED','CHANGES_REQUESTED','STALE','REVOKED'].map(k=>[k,count(input.recovery.R6?.decisions?.[k])??0]))
    }:null, candidate_import:{status:importStatus},
    counts: Object.fromEntries(['real', 'mock'].map(mode => [mode, {
      total: count(input.counts?.[mode]?.total) ?? jobs.filter(row => row.mode === mode).length,
      complete: count(input.counts?.[mode]?.complete) !== null &&
        input.counts[mode].complete <= (count(input.counts?.[mode]?.total) ?? jobs.filter(row => row.mode === mode).length)
        ? input.counts[mode].complete : jobs.filter(row => row.mode === mode && row.status === 'SUCCEEDED').length
    }]))};
}

