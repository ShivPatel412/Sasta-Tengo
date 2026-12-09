'use client';
import { useEffect, useState } from 'react';
import { adminApi as api } from '../../../lib/dashboard-client.mjs';
import { Button, Card, DesignSurface, State, Status } from '../ui/primitives';
import './gaming-v7-dashboard.css';

const fmt = (v, suffix = '') => (v === null || v === undefined ? 'Unavailable' : `${v}${suffix}`);

function monitorTone(st) {
  if (st === 'HEALTHY') return 'success';
  if (st === 'STALE') return 'warning';
  return 'danger';
}

export default function GamingV7Dashboard() {
  const [subTab, setSubTab] = useState('pipeline');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [rev, setRev] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api('gaming-v7-dashboard')
      .then(res => { if (active) setData(res); })
      .catch(err => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [rev]);

  if (loading && !data) return <State kind="loading">Loading Gaming AI V7 telemetry…</State>;

  return (
    <DesignSurface>
      <div className="md07-wrap">
        {data && (
          <>
            <div className="md07-toolbar">
              <div className="md07-tabs">
                <Status tone={monitorTone(data.worker_monitor.status)}>Worker Monitor: {data.worker_monitor.status}</Status>
                <Status tone={data.readiness.hold_active ? 'warning' : 'success'}>
                  {data.readiness.hold_active ? 'HOLD / Manual Gate Active' : 'Gates Clear (Manual Approval)'}
                </Status>
                <Status tone="neutral">Auto-retry: Disabled</Status>
                <Status tone="neutral">Public release: Disabled</Status>
              </div>
              <Button variant="secondary" onClick={() => setRev(n => n + 1)}>Reload V7 Telemetry</Button>
            </div>

            {error && <p className="feedback error" role="alert">{error}</p>}

            <section className="md07-metrics" aria-label="V7 Worker and Resource Telemetry">
              <div className="md07-metric"><span>GPU Utilization</span><strong>{fmt(data.worker_monitor.gpu_percent, '%')}</strong></div>
              <div className="md07-metric"><span>VRAM Usage</span><strong>{data.worker_monitor.gpu_used_mib !== null && data.worker_monitor.gpu_total_mib !== null ? `${data.worker_monitor.gpu_used_mib}/${data.worker_monitor.gpu_total_mib} MiB` : 'Unavailable'}</strong></div>
              <div className="md07-metric"><span>V7 Real Jobs</span><strong>{fmt(data.analytics.v7_real_complete)} / {fmt(data.analytics.v7_real_total)}</strong></div>
              <div className="md07-metric"><span>Failed / Held</span><strong>{fmt(data.analytics.failed_or_held_total)}</strong></div>
              <div className="md07-metric"><span>Avg Duration</span><strong>{fmt(data.analytics.avg_duration_ms, ' ms')}</strong></div>
              <div className="md07-metric"><span>Rejected Candidates</span><strong>{fmt(data.analytics.rejected_candidates)}</strong></div>
            </section>

            <div className="md07-tabs" role="tablist" aria-label="V7 Dashboard Views">
              {[
                ['pipeline', 'Pipeline & Jobs'],
                ['candidates', `Candidates (${data.candidates.length})`],
                ['qa', `QA & Video Preview (${data.qa.items.length})`],
                ['checkpoints', `Checkpoints & Errors (${data.checkpoints.length}/${data.errors.length})`],
                ['readiness', 'Worker & Readiness']
              ].map(([id, label]) => (
                <Button key={id} role="tab" aria-selected={subTab === id} variant={subTab === id ? 'primary' : 'secondary'} onClick={() => setSubTab(id)}>
                  {label}
                </Button>
              ))}
            </div>

            {subTab === 'pipeline' && (
              <>
                <Card title="Verified V7 Pipeline Stages" description="Only stages backed by worker/collector telemetry or intake contracts are populated.">
                  <div className="md07-grid">
                    {data.pipeline_stages.map(st => (
                      <article className="md07-card" key={st.key}>
                        <div className="md07-toolbar">
                          <strong>{st.label}</strong>
                          <Status tone={st.state === 'DISABLED' || st.state === 'UNAVAILABLE' ? 'neutral' : 'info'}>{st.state}</Status>
                        </div>
                        <small className="su-muted">{st.detail || 'No stage receipt details reported'}</small>
                      </article>
                    ))}
                  </div>
                </Card>
                <Card title={`V7 & V7.1 Jobs (${data.production_jobs.length + data.jobs.length})`} description="Job IDs, statuses, stages, frame progress, and failure indicators.">
                  {data.production_jobs.length === 0 && data.jobs.length === 0 ? (
                    <State kind="empty">No active or recent V7 jobs reported in collector feed.</State>
                  ) : (
                    <div className="md07-grid">
                      {data.production_jobs.map(j => (
                        <article className="md07-card" key={j.id}>
                          <div className="md07-toolbar">
                            <strong>{j.id.slice(0, 12)}…</strong>
                            <Status tone={j.failure ? 'danger' : j.status === 'SUCCEEDED' ? 'success' : 'info'}>{j.status}</Status>
                          </div>
                          <small>Stage: {j.stage || 'Unavailable'} · Frames: {fmt(j.completed_frames)}/{fmt(j.expected_frames)}</small>
                          <small>QA: {j.quality_status} · Editorial: {j.editorial_status} · Staging: {j.staging_status || 'Unavailable'}</small>
                        </article>
                      ))}
                      {data.jobs.map(j => (
                        <article className="md07-card" key={j.id}>
                          <div className="md07-toolbar">
                            <strong>{j.title || j.video_id}</strong>
                            <Status tone={j.failure ? 'danger' : 'info'}>{j.state}</Status>
                          </div>
                          <small>Stage: {j.stage} · Attempts: {fmt(j.attempts)} · Duration: {fmt(j.duration_ms, ' ms')}</small>
                          {j.failure && <small className="feedback error">{j.failure.code}: {j.failure.message}</small>}
                        </article>
                      ))}
                    </div>
                  )}
                </Card>
              </>
            )}

            {subTab === 'candidates' && (
              <Card title={`Ranked Reel Candidates (${data.candidates.length})`} description="Framing dossier candidates with confidence scores, quality scores, sampled previews, and HOLD explanations.">
                {data.candidates.length === 0 ? (
                  <State kind="empty">No framing dossier candidates loaded.</State>
                ) : (
                  <div className="md07-grid">
                    {data.candidates.map(c => (
                      <article className="md07-card" key={c.candidate_id}>
                        <div className="md07-toolbar">
                          <strong>{c.candidate_id}</strong>
                          <Status tone={c.status === 'APPROVED' ? 'success' : 'warning'}>{c.status}</Status>
                        </div>
                        <small>Quality: {fmt(c.quality_score)} · Confidence: {fmt(c.confidence)} · Alternatives: {c.alternatives_count}</small>
                        {c.hold_reason && <small className="su-muted">HOLD reason: {c.hold_reason}</small>}
                        {c.previews.length > 0 && (
                          <div className="md07-tabs">
                            {c.previews.map(p => p.source_url && (
                              <a key={p.label} className="text-link" href={p.source_url} target="_blank" rel="noopener noreferrer">{p.label} asset</a>
                            ))}
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </Card>
            )}

            {subTab === 'qa' && (
              <Card title="Quality Assurance & Protected Video Preview" description="Machine QA status, video geometry, FPS, caption mode, and signed private reel previews. Missing metrics stay Unavailable.">
                {data.qa.items.length === 0 ? (
                  <State kind="empty">No QA receipts or rendered private reels available.</State>
                ) : (
                  <div className="md07-grid">
                    {data.qa.items.map(item => (
                      <article className="md07-card" key={item.id}>
                        <div className="md07-toolbar">
                          <strong>{item.title}</strong>
                          <Status>{item.qa_status}</Status>
                        </div>
                        <small>Dimensions: {item.width && item.height ? `${item.width}×${item.height}` : 'Unavailable'} · FPS: {fmt(item.fps)} · Duration: {fmt(item.duration_seconds, 's')}</small>
                        <small>Caption mode: {item.caption_mode || 'Unavailable'}</small>
                        {item.preview_url && (
                          <video controls preload="metadata" poster={item.cover_url || undefined} src={item.preview_url} style={{ width: '100%', maxHeight: 280 }} />
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </Card>
            )}

            {subTab === 'checkpoints' && (
              <div className="md07-grid">
                <Card title={`Checkpoints & Verification (${data.checkpoints.length})`} description="Pipeline recovery checkpoints (R2–R6) and framing audit events.">
                  {data.checkpoints.length === 0 ? <State kind="empty">No checkpoints reported.</State> : data.checkpoints.map(cp => (
                    <div key={cp.code} className="md07-toolbar" style={{ padding: '6px 0', borderBottom: '1px solid var(--su-line)' }}>
                      <span><strong>{cp.label}</strong></span>
                      <Status>{cp.status}</Status>
                    </div>
                  ))}
                </Card>
                <Card title={`Failures & Recovery Eligibility (${data.errors.length})`} description="Failure inspection only. Actual retries and worker dispatch remain disabled.">
                  {data.errors.length === 0 ? <State kind="empty">No active worker failures.</State> : data.errors.map(er => (
                    <div key={`${er.source}-${er.job_id}`} className="md07-card" style={{ marginBottom: 8 }}>
                      <div className="md07-toolbar">
                        <strong>[{er.source}] {er.job_id.slice(0, 12)}…</strong>
                        <Status tone="danger">{er.code}</Status>
                      </div>
                      <small>{er.summary}</small>
                      <small className="su-muted">Retry eligible: {er.retry_eligible ? 'Yes (manual only)' : 'No'} · Dispatch disabled</small>
                    </div>
                  ))}
                </Card>
              </div>
            )}

            {subTab === 'readiness' && (
              <Card title="Worker Heartbeat & Platform Readiness Gates" description="Distinguishes STALE (>120s) or OFFLINE snapshots from HEALTHY status and preserves all HOLD gates.">
                <div className="md07-metrics">
                  <div className="md07-metric"><span>Heartbeat Status</span><strong>{data.worker_monitor.status}</strong></div>
                  <div className="md07-metric"><span>Last Snapshot UTC</span><strong>{data.worker_monitor.snapshot_updated_at || 'Unavailable'}</strong></div>
                  <div className="md07-metric"><span>Export Gate</span><strong>{data.readiness.export_gate}</strong></div>
                  <div className="md07-metric"><span>R5 Selection Status</span><strong>{data.readiness.r5_status}</strong></div>
                  <div className="md07-metric"><span>Public Release</span><strong>{data.readiness.public_release_enabled ? 'Enabled' : 'Disabled (HOLD)'}</strong></div>
                  <div className="md07-metric"><span>RAM Used / Total</span><strong>{data.worker_monitor.ram_used !== null && data.worker_monitor.ram_total !== null ? `${data.worker_monitor.ram_used}/${data.worker_monitor.ram_total}` : 'Unavailable'}</strong></div>
                </div>
              </Card>
            )}
          </>
        )}
      </div>
    </DesignSurface>
  );
}
