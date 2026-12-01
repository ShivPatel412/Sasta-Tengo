'use client';

import GamingV7Framing from './gaming-v7-framing';
import {gamingV7} from '../../../lib/gaming-v7.mjs';

const label = value => String(value || '').toLowerCase().replaceAll('_',' ');
const number = value => value === null || value === undefined ? 'Not reported' : value;
const stageNames = {renderer_selected:'Renderer selected',renderer_fallback:'Using FFmpeg fallback',composition_started:'Composing fixed panels',composition_frame:'Composing fixed panels',composition_verified:'Composition verified',encoding_started:'Encoding composition',encoding_verified:'Encoding verified',production_qa_started:'Audiovisual QA in progress',production_qa_verified:'Audiovisual QA passed',
  audio_normalization:'Normalizing the original mix',encode:'Rendering',cut_verified:'Finalizing render',verified:'Render verified',reuse:'Verified checkpoint reused',start:'Starting render'};

export default function GamingV7Progress({snapshot}) {
  const data = gamingV7(snapshot);
  if (!data) return <section className="gaming-card"><h2>V7 production</h2><p>Waiting for the V7 worker status feed.</p></section>;
  const source = data.upstream;
  return <><section className="gaming-card">
    <div className="gaming-row"><h2>V7 production</h2><span className="gaming-pill">{data.fresh ? 'Recent worker status' : 'Worker status stale'}</span></div>
    <dl className="gaming-facts">
      <div><dt>Analysis checkpoints</dt><dd>{number(source.analysis_complete)}/{number(source.analysis_total)}</dd></div>
      <div><dt>Timecoded audiovisual windows completed</dt><dd>{number(source.analysis_windows_complete)}</dd></div>
      <div><dt>Windows requiring review / invalid receipts</dt><dd>{number(source.analysis_windows_review_required)} / {number(source.analysis_windows_invalid)}</dd></div>
      <div><dt>Audiovisual correction review</dt><dd>{label(source.emotional_analysis_status)}</dd></div>
      <div><dt>Quality reviews attempted</dt><dd>{number(source.reviews_attempted)}</dd></div>
      <div><dt>Successfully corrected reviews</dt><dd>{number(source.reviews_corrected)}</dd></div>
      <div><dt>Unresolved reviews</dt><dd>{number(source.reviews_unresolved)}</dd></div>
      <div><dt>Provisional context proposals</dt><dd>{number(source.context_proposals)}</dd></div>
      <div><dt>Contextual emotional scoring</dt><dd>{number(source.emotional_reviews_complete)}/{number(source.emotional_reviews_total)}</dd></div>
      <div><dt>Passed scoring / rejected / invalid</dt><dd>{number(source.emotional_reviews_accepted)} / {number(source.emotional_reviews_rejected)} / {number(source.emotional_reviews_invalid)}</dd></div>
      <div><dt>Approved export candidates</dt><dd>{source.approved_candidates === null ? 'Awaiting approval gate' : source.approved_candidates}</dd></div>
    </dl>
    <p>Contextual emotional scoring · {source.export_gate === 'EXPORTED' ? 'Approved export available' : 'Awaiting separately approved score export'}</p>
    <p>Candidate gate · {label(data.candidate_import.status || source.export_gate)}</p>
    {source.export_gate === 'WAITING_EXPORT' && <p role="status">Waiting for the approved real candidate export. Rendering remains gated.</p>}
    {data.candidate_import.status === 'READY_FOR_FRAMING' && <p role="status">Reviewed framing coverage is required before rendering.</p>}
    {source.reviews_invalid > 0 && <p role="status">{source.reviews_invalid} review receipts failed source or boundary validation.</p>}
    <p>Real reels ready {data.counts.real.complete}/{data.counts.real.total} · Isolated mock tests {data.counts.mock.complete}/{data.counts.mock.total}</p>
    <p>Worker updated {data.updated_utc}</p>
    <p>Fixed 70:30 · 1080 × 1920 · 60 FPS · Public release disabled</p>
    {data.jobs.length > 0 && <ul className="gaming-production-jobs">{data.jobs.map(job => <li key={job.mode + job.id}>
      <strong>{job.mode === 'real' ? 'Real candidate' : 'Mock fixture'} {job.id.slice(0, 8)}</strong>
      <p>{label(job.status)} · Active {data.fresh && job.active !== null ? job.active ? 'yes' : 'no' : 'unconfirmed'} · Attempt {job.attempts ?? 'unknown'}/3</p>
      {job.requested_renderer && <p>Renderer · {label(job.requested_renderer)} requested / {label(job.actual_renderer) || 'not reported'} actual</p>}
      {job.composition_completed_frames !== null && job.expected_frames && <p>Composition {job.composition_completed_frames}/{job.expected_frames} frames{job.composition_fps !== null ? ' · '+job.composition_fps.toFixed(2)+' FPS' : ''}</p>}
      {job.encoding_progress !== null && <p>Composition encoding {Math.round(job.encoding_progress*100)}%</p>}
      {job.fallback_status && job.fallback_status !== 'NOT_NEEDED' && <p role="status">Fallback · {label(job.fallback_status)}{job.fallback_reason ? ' · '+label(job.fallback_reason) : ''}</p>}
      {job.corrective_repairs !== null && <p>Technical corrections {job.corrective_repairs}/2</p>}
      {job.staging_status && <p>Staging gate · {label(job.staging_status)}</p>}
      {job.staging_error && <p role="status">{job.staging_error}</p>}
      {job.stage && <p>{stageNames[job.stage]}</p>}
      <p>QA · {label(job.quality_status)} · Editorial · {label(job.editorial_status)}</p>
      {job.expected_frames && <label>Rendered frames {job.completed_frames ?? 0}/{job.expected_frames}
        <progress max={job.expected_frames} value={job.completed_frames ?? 0} />
      </label>}
      {job.error && <p role="status">{job.error}</p>}
    </li>)}</ul>}
    {data.recovery&&<><h3>Recovery and candidate approvals</h3>
      <p>Initial emotional receipt inventory {number(data.recovery.initial_inventory)} · Current proposal inventory {number(data.recovery.current_proposals)} · Corrective reviews {number(data.recovery.corrective)}</p>
      {data.recovery.initial_inventory!==data.recovery.current_proposals&&<p role="status">Historical emotional receipts and current proposals differ. Reconciliation requires the exact missing proposal provenance.</p>}
      <p>Initial accepted {number(data.recovery.initial_accepted)} / rejected {number(data.recovery.initial_rejected)} · Corrective accepted {number(data.recovery.corrective_accepted)} / rejected {number(data.recovery.corrective_rejected)}</p>
      <p>Boundary failures {number(data.recovery.boundary_failures)} · Unrecoverable {number(data.recovery.unrecoverable)}</p>
      <p>R2 technical recoveries {number(data.recovery.R2)} · R3 technical recoveries {number(data.recovery.R3)}</p>
      <p>R4 reviewed {number(data.recovery.R4.attempted)}/{number(data.recovery.R4.total)} · Accepted review receipts {number(data.recovery.R4.accepted)} · Rejected {number(data.recovery.R4.rejected)} · Unresolved {number(data.recovery.R4.unresolved)} · Pending {number(data.recovery.R4.pending)} · Invalid {number(data.recovery.R4.invalid)}</p>
      <p>Revision {data.recovery.revision_id||'Not selected'} · Draft candidates {number(data.recovery.draft_candidates)} · Approved {number(data.recovery.approved_candidates)} · Unique selected shortlist {number(data.recovery.shortlist)}</p>
      <p>R5 reconciliation {label(data.recovery.R5)} · R6 authenticated decisions {label(data.recovery.R6)}</p>
      <p>{Object.entries(data.recovery.framing).map(([state,n])=>label(state)+' '+n).join(' · ')}</p>
      <p>Technical recovery and audiovisual acceptance do not grant framing, editorial or publishing approval.</p>
    </>}
    <h3>Private platform staging</h3>
    {['instagram','youtube'].map(platform => {
      const states = Object.entries(data.publishing.real[platform]);
      return <p key={platform}>{platform === 'instagram' ? 'Instagram' : 'YouTube'} · {states.length
        ? states.map(([status,total]) => label(status)+' '+total).join(' · ')
        : 'No real assets registered'}</p>;
    })}
  </section><GamingV7Framing/></>;
}

