'use client';
import { useEffect, useRef, useState } from 'react';
import { adminApi as api, jsonRequest } from '../../../lib/dashboard-client.mjs';
import { Button, Card, DesignSurface, State, Status } from '../ui/primitives';
import './gaming-studio-v2.css';

function reviewTone(status) {
  if (status === 'APPROVED') return 'success';
  if (status === 'HOLD') return 'warning';
  if (status === 'REJECTED') return 'danger';
  return 'neutral';
}

function fmtVal(val, suffix = '') {
  return val === null || val === undefined ? 'Unavailable' : `${val}${suffix}`;
}

export default function GamingStudioV2({ readOnly = false }) {
  const [subTab, setSubTab] = useState('reels');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [selectedReel, setSelectedReel] = useState(null);

  const [filters, setFilters] = useState({
    game: '',
    source: '',
    date_from: '',
    date_to: '',
    status: 'ALL',
    platform: 'all'
  });

  const [sourceUrl, setSourceUrl] = useState('');
  const [sourceType, setSourceType] = useState('youtube_video');
  const [gameTitle, setGameTitle] = useState('');
  const [sourceNotes, setSourceNotes] = useState('');
  const [rights, setRights] = useState(false);

  const reload = () => setRevision(n => n + 1);

  useEffect(() => {
    let active = true;
    const qs = new URLSearchParams(filters);
    setLoading(true);
    setError('');
    api(`gaming-studio-v2?${qs.toString()}`)
      .then(res => { if (active) setData(res); })
      .catch(err => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [filters, revision]);

  async function stageSource(e) {
    e.preventDefault();
    if (readOnly || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api('gaming-studio-v2/sources', jsonRequest('POST', {
        request_id: crypto.randomUUID(),
        youtube_url: sourceUrl,
        source_type: sourceType,
        game_title: gameTitle,
        notes: sourceNotes,
        rights_confirmed: rights
      }));
      setSourceUrl(''); setGameTitle(''); setSourceNotes(''); setRights(false);
      setNotice(res.duplicate
        ? `Source ${res.video_id} already staged (no job dispatched).`
        : `Staged source ${res.video_id} (${res.dispatch_status}). Production dispatch stays disabled.`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <DesignSurface>
      <div className="md06-wrap">
        <div className="md06-tabs">
          <Status tone={data?.online ? 'success' : 'warning'}>
            Worker feed: {data ? (data.online ? 'Current' : 'Unavailable / Offline') : 'Checking'}
          </Status>
          <Status tone="neutral">Auto-dispatch: Disabled</Status>
          <Status tone="neutral">Real publication: Disabled</Status>
        </div>

        {data?.overview && (
          <section className="md06-metrics" aria-label="Gaming Studio dashboard summary">
            <div className="md06-metric"><span>Sources (Intake + Staged)</span><strong>{data.overview.sources_total}</strong></div>
            <div className="md06-metric"><span>Generated reels</span><strong>{data.overview.generated_reels}</strong></div>
            <div className="md06-metric"><span>Pending review</span><strong>{data.overview.pending_reviews}</strong></div>
            <div className="md06-metric"><span>Approved / HOLD / Rejected</span><strong>{data.overview.approved_reels} / {data.overview.hold_reels} / {data.overview.rejected_reels}</strong></div>
            <div className="md06-metric"><span>Failed / held worker jobs</span><strong>{fmtVal(data.overview.failed_jobs)}</strong></div>
            <div className="md06-metric"><span>Published content</span><strong>{fmtVal(data.overview.published_total)}</strong></div>
          </section>
        )}

        <div className="md06-tabs" role="tablist" aria-label="Gaming Studio panels">
          {[
            ['reels', 'Review Queue & Reels'],
            ['sources', 'Source Management'],
            ['media', 'Media Library'],
            ['publishing', 'Publishing Overview'],
            ['analytics', 'Analytics']
          ].map(([id, label]) => (
            <Button key={id} role="tab" aria-selected={subTab === id} variant={subTab === id ? 'primary' : 'secondary'} onClick={() => setSubTab(id)}>
              {label}
            </Button>
          ))}
        </div>

        {error && <p className="feedback error" role="alert">{error}</p>}
        {notice && <p className="feedback notice" role="status">{notice}</p>}
        {loading && <State kind="loading">Loading Gaming Studio workspace…</State>}

        {!loading && data && subTab === 'reels' && (
          <Card title={`Reels & Controlled Review Queue (${data.reels.length})`} description="Filter by game, source, date, review state, or platform. Approve, reject, or place on HOLD without triggering real publishing.">
            <form className="md06-filters" onSubmit={e => e.preventDefault()}>
              <label className="md06-field">
                Game title
                <input value={filters.game} onChange={e => setFilters(f => ({ ...f, game: e.target.value }))} placeholder="Filter game..." />
              </label>
              <label className="md06-field">
                Source / Job / Video ID
                <input value={filters.source} onChange={e => setFilters(f => ({ ...f, source: e.target.value }))} placeholder="Search..." />
              </label>
              <label className="md06-field">
                Review / Job status
                <select value={filters.status} onChange={e => setFilters(f => ({ ...f, status: e.target.value }))}>
                  <option value="ALL">All statuses</option>
                  <option value="PENDING_REVIEW">Pending review</option>
                  <option value="APPROVED">Approved</option>
                  <option value="HOLD">HOLD</option>
                  <option value="REJECTED">Rejected</option>
                  <option value="FAILED">Failed</option>
                </select>
              </label>
              <label className="md06-field">
                Platform
                <select value={filters.platform} onChange={e => setFilters(f => ({ ...f, platform: e.target.value }))}>
                  <option value="all">All platforms</option>
                  <option value="instagram">Instagram</option>
                  <option value="youtube">YouTube</option>
                  <option value="private">Private</option>
                </select>
              </label>
              <label className="md06-field">
                From date
                <input type="date" value={filters.date_from} onChange={e => setFilters(f => ({ ...f, date_from: e.target.value }))} />
              </label>
              <label className="md06-field">
                To date
                <input type="date" value={filters.date_to} onChange={e => setFilters(f => ({ ...f, date_to: e.target.value }))} />
              </label>
            </form>

            {data.reels.length === 0 ? (
              <State kind="empty">No generated reels match the current filters.</State>
            ) : (
              <div className="md06-grid" style={{ marginTop: 12 }}>
                {data.reels.map(r => (
                  <article className="md06-card" key={r.reel_key}>
                    <div className="md06-tabs">
                      <Status tone={reviewTone(r.review_status)}>{r.review_status}</Status>
                      <Status>IG: {r.instagram_state}</Status>
                      <Status>YT: {r.youtube_state}</Status>
                    </div>
                    <strong>{r.title}</strong>
                    <small className="su-muted">
                      {r.game_title ? `Game: ${r.game_title} · ` : ''}
                      QA: {r.qa_status} · Score: {fmtVal(r.quality_score)}
                    </small>
                    <small>
                      Duration: {fmtVal(r.duration_seconds, 's')} · Res: {r.width && r.height ? `${r.width}×${r.height}` : 'Unavailable'}
                    </small>
                    <Button variant="secondary" onClick={() => setSelectedReel(r)}>Inspect & Review</Button>
                  </article>
                ))}
              </div>
            )}
          </Card>
        )}

        {!loading && data && subTab === 'sources' && (
          <Card title="Source Management (Staged Only)" description="Inspect existing YouTube intake requests and stage validated YouTube/livestream URLs cleanly without auto-dispatching production jobs.">
            <form onSubmit={stageSource} className="md06-filters" style={{ marginBottom: 14 }}>
              <label className="md06-field">
                YouTube / Livestream URL
                <input type="url" required maxLength={500} placeholder="https://www.youtube.com/watch?v=..." value={sourceUrl} onChange={e => setSourceUrl(e.target.value)} disabled={readOnly || busy} />
              </label>
              <label className="md06-field">
                Source type
                <select value={sourceType} onChange={e => setSourceType(e.target.value)} disabled={readOnly || busy}>
                  <option value="youtube_video">YouTube Video</option>
                  <option value="youtube_live">YouTube Livestream</option>
                  <option value="stream_vod">Stream VOD</option>
                </select>
              </label>
              <label className="md06-field">
                Game title
                <input maxLength={120} placeholder="e.g. Valorant" value={gameTitle} onChange={e => setGameTitle(e.target.value)} disabled={readOnly || busy} />
              </label>
              <label className="md06-field">
                Notes
                <input maxLength={500} value={sourceNotes} onChange={e => setSourceNotes(e.target.value)} disabled={readOnly || busy} />
              </label>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: '0.84rem' }}>
                <input type="checkbox" required checked={rights} onChange={e => setRights(e.target.checked)} disabled={readOnly || busy} />
                Rights confirmed
              </label>
              <Button type="submit" variant="primary" disabled={readOnly || busy || !rights || !sourceUrl.trim()}>Stage Source</Button>
            </form>

            <div className="md06-grid">
              <section className="md06-card">
                <h3>Staged Draft Sources ({data.sources.staged_drafts.length})</h3>
                {data.sources.staged_drafts.length === 0 ? <p className="su-muted">No staged draft sources yet.</p> : data.sources.staged_drafts.map(s => (
                  <div key={s.id} className="md06-toolbar">
                    <span>{s.video_id} · {s.source_type}{s.game_title ? ` · ${s.game_title}` : ''}</span>
                    <Status>{s.dispatch_status}</Status>
                  </div>
                ))}
              </section>
              <section className="md06-card">
                <h3>Worker Source Intake ({data.sources.worker_intake.length})</h3>
                {data.sources.worker_intake.length === 0 ? <p className="su-muted">No active V7 intake records.</p> : data.sources.worker_intake.map(s => (
                  <div key={s.request_id} className="md06-toolbar">
                    <span>{s.video_id}</span>
                    <Status>{s.state}</Status>
                  </div>
                ))}
              </section>
            </div>
          </Card>
        )}

        {!loading && data && subTab === 'media' && (
          <Card title="Media Library & Reel Assets" description="Inspect reel videos, thumbnails, resolutions, FPS, and byte sizes without altering existing files.">
            <div className="md06-grid">
              <section className="md06-card">
                <h3>Generated Reel Assets ({data.media_library.reel_assets.length})</h3>
                {data.media_library.reel_assets.length === 0 ? <p className="su-muted">No reel assets loaded from feed.</p> : data.media_library.reel_assets.map(a => (
                  <div key={a.reel_key} className="md06-toolbar">
                    <span>{a.title} ({fmtVal(a.duration_seconds, 's')} · {a.resolution || 'Unavailable'} · {fmtVal(a.fps, ' FPS')})</span>
                    <small>{fmtVal(a.file_size_bytes, ' B')}</small>
                  </div>
                ))}
              </section>
              <section className="md06-card">
                <h3>Stored Media Library ({data.media_library.storage_configured ? data.media_library.portfolio_assets_total : 'Not configured'})</h3>
                {!data.media_library.storage_configured ? (
                  <p className="su-muted">Local MEDIA_STORAGE_ROOT is unavailable in this environment.</p>
                ) : data.media_library.portfolio_assets.map(m => (
                  <div key={m.filename} className="md06-toolbar">
                    <span>{m.filename} ({fmtVal(m.width)}×{fmtVal(m.height)})</span>
                    <small>{fmtVal(m.size_bytes, ' B')}</small>
                  </div>
                ))}
              </section>
            </div>
          </Card>
        )}

        {!loading && data && subTab === 'publishing' && (
          <Card title="Instagram & YouTube Publishing Overview" description="Distinguishes uploaded, scheduled, private, published, failed, and unknown states cleanly. Delivery remains disabled.">
            <div className="md06-grid">
              {['instagram', 'youtube'].map(plat => (
                <section className="md06-card" key={plat}>
                  <h3 style={{ textTransform: 'capitalize' }}>{plat}</h3>
                  {Object.entries(data.publishing_overview.platforms[plat]).map(([st, cnt]) => (
                    <div className="md06-toolbar" key={st}>
                      <span>{st}</span>
                      <strong>{cnt}</strong>
                    </div>
                  ))}
                </section>
              ))}
            </div>
          </Card>
        )}

        {!loading && data && subTab === 'analytics' && (
          <Card title="Gaming Performance Analytics" description="Reports only verified metrics from existing collector receipts. Unreported platform statistics remain Unavailable.">
            <div className="md06-metrics">
              <div className="md06-metric"><span>Published Instagram</span><strong>{fmtVal(data.analytics.published_instagram)}</strong></div>
              <div className="md06-metric"><span>Published YouTube</span><strong>{fmtVal(data.analytics.published_youtube)}</strong></div>
              <div className="md06-metric"><span>Reported Views</span><strong>{fmtVal(data.analytics.total_views)}</strong></div>
              <div className="md06-metric"><span>Avg Quality Score</span><strong>{fmtVal(data.analytics.avg_quality_score)}</strong></div>
            </div>
          </Card>
        )}

        {selectedReel && (
          <ReelDetailDialog
            reel={selectedReel}
            readOnly={readOnly}
            onClose={() => setSelectedReel(null)}
            onReviewed={msg => {
              setSelectedReel(null);
              setNotice(msg);
              reload();
            }}
          />
        )}
      </div>
    </DesignSurface>
  );
}

function ReelDetailDialog({ reel, readOnly, onClose, onReviewed }) {
  const ref = useRef(null);
  const [status, setStatus] = useState(reel.review_status || 'PENDING_REVIEW');
  const [gameTitle, setGameTitle] = useState(reel.game_title || '');
  const [platformTarget, setPlatformTarget] = useState(reel.platform_target || 'private');
  const [notes, setNotes] = useState(reel.review_notes || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.showModal();
    return () => prev?.focus?.();
  }, []);

  async function saveDecision(nextStatus) {
    if (readOnly || busy) return;
    setBusy(true); setError('');
    try {
      await api('gaming-studio-v2/reviews', jsonRequest('POST', {
        reel_key: reel.reel_key,
        job_id: reel.job_id || '',
        title: reel.title || '',
        game_title: gameTitle,
        platform_target: platformTarget,
        review_status: nextStatus,
        review_notes: notes,
        version: Number(reel.review_version || 0)
      }));
      onReviewed(`Updated reel review for "${reel.title}" to ${nextStatus} (publication remains blocked).`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className="md06-dialog" aria-labelledby="md06-reel-title" onCancel={e => { e.preventDefault(); onClose(); }}>
      <div className="md06-toolbar">
        <h2 id="md06-reel-title">{reel.title}</h2>
        <Button variant="secondary" onClick={onClose}>Close</Button>
      </div>
      {error && <p className="feedback error" role="alert">{error}</p>}

      <div className="md06-grid" style={{ marginTop: 12 }}>
        <div className="md06-card">
          <h3>Video Preview</h3>
          {reel.preview_url ? (
            <video controls preload="metadata" poster={reel.thumbnail_url || undefined} src={reel.preview_url} style={{ width: '100%', maxHeight: 340 }} />
          ) : (
            <p className="su-muted">Protected video stream unavailable in offline/mock feed.</p>
          )}
          <small>Captions: {reel.caption_preview || reel.caption_mode || 'Unavailable'}</small>
          <small>Source ref: {reel.source_video_id || reel.job_id || reel.reel_key}</small>
          <small>QA Status: {reel.qa_status} · Quality: {fmtVal(reel.quality_score)} · FPS: {fmtVal(reel.fps)}</small>
        </div>

        <div className="md06-card">
          <h3>Controlled Review Queue</h3>
          <label className="md06-field">
            Game title
            <input value={gameTitle} maxLength={120} onChange={e => setGameTitle(e.target.value)} disabled={readOnly || busy} />
          </label>
          <label className="md06-field">
            Target platform
            <select value={platformTarget} onChange={e => setPlatformTarget(e.target.value)} disabled={readOnly || busy}>
              <option value="private">Private</option>
              <option value="instagram">Instagram</option>
              <option value="youtube">YouTube</option>
              <option value="all">Both</option>
            </select>
          </label>
          <label className="md06-field">
            Review notes
            <textarea value={notes} maxLength={1000} onChange={e => setNotes(e.target.value)} disabled={readOnly || busy} />
          </label>
          <div className="md06-tabs">
            <Button variant="secondary" disabled={readOnly || busy} onClick={() => saveDecision('HOLD')}>Hold</Button>
            <Button variant="danger" disabled={readOnly || busy} onClick={() => saveDecision('REJECTED')}>Reject</Button>
            <Button variant="primary" disabled={readOnly || busy} onClick={() => saveDecision('APPROVED')}>Approve (No Publish)</Button>
          </div>
          <small className="su-muted">Current state: {status} · Real publishing remains disabled.</small>
        </div>
      </div>
    </dialog>
  );
}
