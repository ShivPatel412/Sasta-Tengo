'use client';
import { useEffect, useRef, useState } from 'react';
import { adminApi as api, jsonRequest } from '../../../lib/dashboard-client.mjs';
import { dateLabel, safeLink } from '../../../lib/dashboard.mjs';
import { Button, Card, DesignSurface, State, Status } from '../ui/primitives';
import './jobs-workspace.css';

const STAGES = [
  ['saved', 'Saved'],
  ['preparing', 'Preparing'],
  ['applied', 'Applied'],
  ['follow_up', 'Follow-up'],
  ['interview', 'Interview'],
  ['offer', 'Offer'],
  ['rejected', 'Rejected'],
  ['withdrawn', 'Withdrawn']
];
const STAGE_LABELS = Object.fromEntries(STAGES);

function stageTone(stage) {
  if (stage === 'offer') return 'success';
  if (stage === 'interview' || stage === 'follow_up') return 'info';
  if (stage === 'rejected' || stage === 'withdrawn') return 'danger';
  return 'neutral';
}

export default function JobsWorkspace({ refresh = 0, readOnly = false }) {
  const [view, setView] = useState('list');
  const [data, setData] = useState(null);
  const [filters, setFilters] = useState({ search: '', stage: 'all', remote: 'all' });
  const [searchInput, setSearchInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [modalJob, setModalJob] = useState(null);

  const [resumeLabel, setResumeLabel] = useState('');
  const [resumeTag, setResumeTag] = useState('v1');
  const [resumeRole, setResumeRole] = useState('');
  const [resumeSkills, setResumeSkills] = useState('');
  const [resumeNotes, setResumeNotes] = useState('');

  const reload = () => setRevision(n => n + 1);

  useEffect(() => {
    let active = true;
    const qs = new URLSearchParams(filters);
    setLoading(true);
    setError('');
    api(`jobs-v2?${qs.toString()}`)
      .then(res => { if (active) setData(res); })
      .catch(err => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [filters, refresh, revision]);

  async function moveStage(job, nextStage) {
    if (readOnly || busy || job.stage === nextStage) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`jobs-v2/${job.id}`, jsonRequest('PATCH', { stage: nextStage, version: Number(job.version) }));
      setNotice(`Moved "${job.role_title}" to ${STAGE_LABELS[nextStage] || nextStage}.`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveResume(e) {
    e.preventDefault();
    if (readOnly || busy || !resumeLabel.trim()) return;
    setBusy(true); setError('');
    try {
      await api('jobs-v2/resumes', jsonRequest('POST', {
        label: resumeLabel.trim(),
        version_tag: resumeTag.trim() || 'v1',
        target_role: resumeRole.trim(),
        skills: resumeSkills.split(',').map(s => s.trim()).filter(Boolean),
        summary_notes: resumeNotes.trim(),
        is_default: true
      }));
      setResumeLabel(''); setResumeRole(''); setResumeSkills(''); setResumeNotes('');
      setNotice('Saved resume profile.');
      reload();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return (
    <DesignSurface>
      <div className="md08-wrap">
        {data?.overview && (
          <section className="md08-metrics" aria-label="Job Hunter dashboard metrics">
            <div className="md08-metric"><span>Saved / Preparing</span><strong>{data.overview.saved}</strong></div>
            <div className="md08-metric"><span>Applied / Follow-up</span><strong>{data.overview.applied}</strong></div>
            <div className="md08-metric"><span>Interviews</span><strong>{data.overview.interviews}</strong></div>
            <div className="md08-metric"><span>Offers</span><strong>{data.overview.offers}</strong></div>
            <div className="md08-metric"><span>Rejected</span><strong>{data.overview.rejected}</strong></div>
            <div className="md08-metric"><span>Due follow-ups</span><strong>{data.overview.due_follow_ups}</strong></div>
          </section>
        )}

        <div className="md08-toolbar">
          <div className="md08-tabs" role="tablist" aria-label="Job Hunter views">
            {[
              ['list', 'Applications'],
              ['kanban', 'Application Kanban'],
              ['resumes', 'Resumes'],
              ['analytics', 'Analytics & Integrations']
            ].map(([id, label]) => (
              <Button key={id} role="tab" aria-selected={view === id} variant={view === id ? 'primary' : 'secondary'} onClick={() => setView(id)}>
                {label}
              </Button>
            ))}
          </div>
          <Button
            variant="primary"
            disabled={readOnly}
            onClick={() => setModalJob({
              company: '',
              role_title: '',
              source_url: '',
              location: '',
              remote_type: 'remote',
              salary_range: '',
              application_deadline: '',
              stage: 'saved',
              required_skills: [],
              description: '',
              company_notes: '',
              company_contacts: [],
              company_links: [],
              applied_at: '',
              follow_up_at: ''
            })}
          >
            New Job
          </Button>
        </div>

        {error && <p className="feedback error" role="alert">{error}</p>}
        {notice && <p className="feedback notice" role="status">{notice}</p>}
        {loading && !data && <State kind="loading">Loading Job Hunter workspace…</State>}

        {data && ['list', 'kanban'].includes(view) && (
          <Card title="Search & Filter Applications" description="Track manual and sourced job applications cleanly. Real email/application sending stays disabled.">
            <form className="md08-filters" onSubmit={e => { e.preventDefault(); setFilters(c => ({ ...c, search: searchInput.trim() })); }}>
              <label className="md08-field">
                Search
                <input value={searchInput} onChange={e => setSearchInput(e.target.value)} placeholder="Company, role, location..." />
              </label>
              <label className="md08-field">
                Stage
                <select value={filters.stage} onChange={e => setFilters(c => ({ ...c, stage: e.target.value }))}>
                  <option value="all">All stages</option>
                  {STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
              <label className="md08-field">
                Work mode
                <select value={filters.remote} onChange={e => setFilters(c => ({ ...c, remote: e.target.value }))}>
                  <option value="all">All</option>
                  <option value="remote">Remote</option>
                  <option value="hybrid">Hybrid</option>
                  <option value="onsite">Onsite</option>
                </select>
              </label>
              <Button type="submit" variant="secondary">Apply</Button>
            </form>
          </Card>
        )}

        {data && view === 'list' && (
          <Card title={`Tracked Jobs (${data.jobs.length})`} description="Deterministic skill match scores alongside unavailable AI indicator when no model is configured.">
            {data.jobs.length === 0 ? (
              <State kind="empty">No tracked jobs yet. Click New Job to add a role.</State>
            ) : (
              <div className="md08-grid">
                {data.jobs.map(job => (
                  <article className="md08-card" key={job.id}>
                    <div className="md08-tabs">
                      <Status tone={stageTone(job.stage)}>{STAGE_LABELS[job.stage] || job.stage}</Status>
                      <Status>{job.remote_type}</Status>
                      <Status tone={job.match.deterministic_score >= 70 ? 'success' : 'neutral'}>
                        Skill match: {job.match.deterministic_score !== null ? `${job.match.deterministic_score}%` : 'N/A'}
                      </Status>
                    </div>
                    <strong>{job.role_title}</strong>
                    <span>{job.company}{job.location ? ` · ${job.location}` : ''}</span>
                    <small className="su-muted">
                      AI score: {job.match.ai_status} · Drafts: {job.draft_count} · Interviews: {job.interview_count}
                    </small>
                    {job.follow_up_at && <small>Follow-up: {dateLabel(job.follow_up_at)}</small>}
                    <div className="md08-toolbar">
                      {safeLink(job.source_url) && <a className="text-link" href={job.source_url} target="_blank" rel="noopener noreferrer">Source link</a>}
                      <Button variant="secondary" onClick={() => setModalJob(job)}>Open Workspace</Button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </Card>
        )}

        {data && view === 'kanban' && (
          <Card title="Application Tracker Kanban (8 Stages)" description="Drag cards or use stage selector / step buttons to persist transitions cleanly.">
            <div className="md08-kanban">
              {STAGES.map(([stKey, stLabel], idx) => {
                const colJobs = data.jobs.filter(j => j.stage === stKey);
                return (
                  <section
                    key={stKey}
                    className="md08-kanban-col"
                    aria-label={stLabel}
                    onDragOver={e => { if (!readOnly && !busy) e.preventDefault(); }}
                    onDrop={e => {
                      e.preventDefault();
                      if (readOnly || busy) return;
                      const id = e.dataTransfer.getData('text/plain');
                      const found = data.jobs.find(j => j.id === id);
                      if (found && found.stage !== stKey) moveStage(found, stKey);
                    }}
                  >
                    <header className="md08-toolbar">
                      <strong>{stLabel}</strong>
                      <Status>{colJobs.length}</Status>
                    </header>
                    {colJobs.length === 0 ? <small className="su-muted">Empty</small> : colJobs.map(job => (
                      <article
                        key={job.id}
                        className="md08-card"
                        draggable={!readOnly && !busy}
                        onDragStart={e => e.dataTransfer.setData('text/plain', job.id)}
                      >
                        <button type="button" onClick={() => setModalJob(job)} style={{ background: 'none', border: 0, padding: 0, textAlign: 'left', color: 'inherit', font: '600 0.92rem inherit', cursor: 'pointer' }}>
                          {job.role_title}
                        </button>
                        <small>{job.company}</small>
                        <div className="md08-tabs">
                          <Button variant="secondary" aria-label={`Move ${job.role_title} backward`} disabled={readOnly || busy || idx === 0} onClick={() => moveStage(job, STAGES[idx - 1][0])}>←</Button>
                          <Button variant="secondary" aria-label={`Move ${job.role_title} forward`} disabled={readOnly || busy || idx === STAGES.length - 1} onClick={() => moveStage(job, STAGES[idx + 1][0])}>→</Button>
                        </div>
                        <select aria-label={`Move ${job.role_title} to stage`} value={job.stage} disabled={readOnly || busy} onChange={e => moveStage(job, e.target.value)}>
                          {STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                        </select>
                      </article>
                    ))}
                  </section>
                );
              })}
            </div>
          </Card>
        )}

        {data && view === 'resumes' && (
          <Card title="Private Resume Versions & Skill Profiles" description="Manage private resume variants and skill tags used by deterministic job matching.">
            <form onSubmit={saveResume} className="md08-filters" style={{ marginBottom: 14 }}>
              <label className="md08-field">Resume label<input required value={resumeLabel} onChange={e => setResumeLabel(e.target.value)} disabled={readOnly || busy} /></label>
              <label className="md08-field">Version tag<input value={resumeTag} onChange={e => setResumeTag(e.target.value)} disabled={readOnly || busy} /></label>
              <label className="md08-field">Target role<input value={resumeRole} onChange={e => setResumeRole(e.target.value)} disabled={readOnly || busy} /></label>
              <label className="md08-field">Skills (comma separated)<input placeholder="TypeScript, Next.js, MySQL" value={resumeSkills} onChange={e => setResumeSkills(e.target.value)} disabled={readOnly || busy} /></label>
              <Button type="submit" variant="primary" disabled={readOnly || busy || !resumeLabel.trim()}>Save Resume</Button>
            </form>
            <div className="md08-grid">
              {data.resumes.map(r => (
                <article className="md08-card" key={r.id}>
                  <div className="md08-toolbar">
                    <strong>{r.label} ({r.version_tag})</strong>
                    {r.is_default && <Status tone="success">Default</Status>}
                  </div>
                  <small>{r.target_role || 'General'}</small>
                  <small className="su-muted">Skills: {(r.skills || []).join(', ') || 'None'}</small>
                </article>
              ))}
            </div>
          </Card>
        )}

        {data && view === 'analytics' && (
          <div className="md08-grid">
            <Card title="Application Analytics" description="Database-backed pipeline distribution, response rate, and interview outcomes.">
              <div className="md08-metric" style={{ marginBottom: 8 }}><span>Response Rate</span><strong>{data.analytics.response_rate_pct !== null ? `${data.analytics.response_rate_pct}%` : 'Unavailable (no applications submitted)'}</strong></div>
              {Object.entries(data.analytics.stage_distribution).map(([st, cnt]) => (
                <div className="md08-toolbar" key={st}><span>{STAGE_LABELS[st] || st}</span><strong>{cnt}</strong></div>
              ))}
            </Card>
            <Card title="Job Hunter & WhatsApp Integration Status" description="Read-only connection status. Workflows remain unmodified.">
              <div className="md08-toolbar"><span>Supabase external store</span><Status>{data.integrations.supabase_configured ? 'Configured' : 'Not configured'}</Status></div>
              <div className="md08-toolbar"><span>Job API token</span><Status>{data.integrations.job_api_token_configured ? 'Configured' : 'Not configured'}</Status></div>
              <div className="md08-toolbar"><span>WhatsApp lead automation</span><Status>{data.integrations.whatsapp_automation_enabled ? 'Enabled' : 'Disabled'}</Status></div>
              <div className="md08-toolbar"><span>Mail delivery</span><Status>{data.real_mail_enabled ? 'Enabled' : 'Disabled'}</Status></div>
            </Card>
          </div>
        )}

        {modalJob && (
          <JobDetailDialog
            initial={modalJob}
            resumes={data?.resumes || []}
            readOnly={readOnly}
            onClose={() => setModalJob(null)}
            onSaved={msg => {
              setModalJob(null);
              if (msg) setNotice(msg);
              reload();
            }}
          />
        )}
      </div>
    </DesignSurface>
  );
}

function JobDetailDialog({ initial, resumes, readOnly, onClose, onSaved }) {
  const ref = useRef(null);
  const isNew = !initial.id;
  const [tab, setTab] = useState('details');
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState(() => ({
    company: initial.company || '',
    role_title: initial.role_title || '',
    source_url: initial.source_url || '',
    location: initial.location || '',
    remote_type: initial.remote_type || 'remote',
    salary_range: initial.salary_range || '',
    application_deadline: initial.application_deadline || '',
    stage: initial.stage || 'saved',
    skillsText: Array.isArray(initial.required_skills) ? initial.required_skills.join(', ') : '',
    description: initial.description || '',
    company_notes: initial.company_notes || '',
    applied_at: initial.applied_at || '',
    follow_up_at: initial.follow_up_at || '',
    version: Number(initial.version || 1)
  }));

  const [draftKind, setDraftKind] = useState('cover_letter');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [roundName, setRoundName] = useState('');
  const [prepNotes, setPrepNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    const prev = document.activeElement;
    ref.current?.showModal();
    return () => prev?.focus?.();
  }, []);

  async function refreshDetail() {
    if (isNew) return;
    const res = await api(`jobs-v2/${initial.id}`);
    setDetail(res);
    setForm(f => ({ ...f, version: res.data.version }));
  }

  useEffect(() => {
    if (!isNew) refreshDetail().catch(e => setError(e.message));
  }, [initial.id, isNew]);

  async function saveJob(e) {
    e.preventDefault();
    if (readOnly || busy) return;
    setBusy(true); setError('');
    const payload = {
      company: form.company,
      role_title: form.role_title,
      source_url: form.source_url,
      location: form.location,
      remote_type: form.remote_type,
      salary_range: form.salary_range,
      application_deadline: form.application_deadline || null,
      stage: form.stage,
      required_skills: form.skillsText.split(',').map(s => s.trim()).filter(Boolean),
      description: form.description,
      company_notes: form.company_notes,
      applied_at: form.applied_at || null,
      follow_up_at: form.follow_up_at || null
    };
    try {
      if (isNew) {
        await api('jobs-v2', jsonRequest('POST', payload));
        onSaved(`Saved job "${form.role_title} at ${form.company}".`);
      } else {
        await api(`jobs-v2/${initial.id}`, jsonRequest('PUT', { ...payload, version: form.version }));
        onSaved(`Updated job "${form.role_title}".`);
      }
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function addDraft(e) {
    e.preventDefault();
    if (!draftTitle.trim() || !draftContent.trim() || readOnly || busy) return;
    setBusy(true); setError('');
    try {
      await api(`jobs-v2/${initial.id}/drafts`, jsonRequest('POST', {
        resume_id: resumes[0]?.id || null,
        draft_kind: draftKind,
        title: draftTitle.trim(),
        content: draftContent.trim()
      }));
      setDraftTitle(''); setDraftContent('');
      setInfo('Saved local application draft (never sent automatically).');
      await refreshDetail();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function addInterview(e) {
    e.preventDefault();
    if (!roundName.trim() || readOnly || busy) return;
    setBusy(true); setError('');
    try {
      await api(`jobs-v2/${initial.id}/interviews`, jsonRequest('POST', {
        round_name: roundName.trim(),
        prep_notes: prepNotes.trim()
      }));
      setRoundName(''); setPrepNotes('');
      await refreshDetail();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function queueFollowUpNotice() {
    if (readOnly || busy) return;
    setBusy(true); setError('');
    try {
      const res = await api(`jobs-v2/${initial.id}/follow-up-notice`, jsonRequest('POST', {}));
      setInfo(`Logged dry-run reminder (${res.correlation_id.slice(0, 8)}). Real email remains disabled.`);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return (
    <dialog ref={ref} className="md08-dialog" aria-labelledby="md08-dialog-title" onCancel={e => { e.preventDefault(); onClose(); }}>
      <div className="md08-toolbar">
        <h2 id="md08-dialog-title">{isNew ? 'Add Job Opportunity' : `${form.role_title} @ ${form.company}`}</h2>
        <Button variant="secondary" onClick={onClose}>Close</Button>
      </div>
      {error && <p className="feedback error" role="alert">{error}</p>}
      {info && <p className="feedback notice" role="status">{info}</p>}

      {!isNew && (
        <div className="md08-tabs" style={{ margin: '10px 0' }} role="tablist">
          {[['details', 'Details & Research'], ['writing', 'Writing & Interviews']].map(([id, label]) => (
            <Button key={id} role="tab" aria-selected={tab === id} variant={tab === id ? 'primary' : 'secondary'} onClick={() => setTab(id)}>{label}</Button>
          ))}
        </div>
      )}

      {tab === 'details' && (
        <form onSubmit={saveJob}>
          <fieldset disabled={readOnly || busy} style={{ border: 0, padding: 0, margin: 0 }}>
            <div className="md08-grid">
              <label className="md08-field">Company<input required value={form.company} onChange={e => setForm(f => ({ ...f, company: e.target.value }))} /></label>
              <label className="md08-field">Role title<input required value={form.role_title} onChange={e => setForm(f => ({ ...f, role_title: e.target.value }))} /></label>
              <label className="md08-field">Stage<select value={form.stage} onChange={e => setForm(f => ({ ...f, stage: e.target.value }))}>{STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
              <label className="md08-field">Remote status<select value={form.remote_type} onChange={e => setForm(f => ({ ...f, remote_type: e.target.value }))}><option value="remote">Remote</option><option value="hybrid">Hybrid</option><option value="onsite">Onsite</option><option value="unspecified">Unspecified</option></select></label>
              <label className="md08-field">Location<input value={form.location} onChange={e => setForm(f => ({ ...f, location: e.target.value }))} /></label>
              <label className="md08-field">Salary range<input value={form.salary_range} onChange={e => setForm(f => ({ ...f, salary_range: e.target.value }))} /></label>
              <label className="md08-field">Source URL<input type="url" value={form.source_url} onChange={e => setForm(f => ({ ...f, source_url: e.target.value }))} /></label>
              <label className="md08-field">Required skills<input placeholder="React, Node.js" value={form.skillsText} onChange={e => setForm(f => ({ ...f, skillsText: e.target.value }))} /></label>
              <label className="md08-field">Application deadline<input type="date" value={form.application_deadline} onChange={e => setForm(f => ({ ...f, application_deadline: e.target.value }))} /></label>
              <label className="md08-field">Follow-up date<input type="date" value={form.follow_up_at} onChange={e => setForm(f => ({ ...f, follow_up_at: e.target.value }))} /></label>
            </div>
            <label className="md08-field" style={{ marginTop: 8 }}>Company research & notes<textarea rows={3} value={form.company_notes} onChange={e => setForm(f => ({ ...f, company_notes: e.target.value }))} /></label>
            <label className="md08-field" style={{ marginTop: 8 }}>Job description<textarea rows={3} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} /></label>
          </fieldset>
          <div className="md08-toolbar" style={{ marginTop: 12 }}>
            {!isNew && <Button variant="secondary" disabled={readOnly || busy} onClick={queueFollowUpNotice}>Log Follow-Up Reminder (Dry Run)</Button>}
            <Button type="submit" variant="primary" disabled={readOnly || busy}>{busy ? 'Saving…' : 'Save Job'}</Button>
          </div>
        </form>
      )}

      {!isNew && detail && tab === 'writing' && (
        <div className="md08-grid">
          <section className="md08-card">
            <h3>Application Writing Workspace</h3>
            <form onSubmit={addDraft} style={{ display: 'grid', gap: 6 }}>
              <select value={draftKind} onChange={e => setDraftKind(e.target.value)} disabled={readOnly || busy}>
                <option value="cover_letter">Cover letter</option>
                <option value="application_answer">Application answer</option>
                <option value="follow_up">Follow-up draft</option>
              </select>
              <input placeholder="Draft title..." value={draftTitle} onChange={e => setDraftTitle(e.target.value)} disabled={readOnly || busy} />
              <textarea rows={4} placeholder="Draft content (saved privately, never emailed)..." value={draftContent} onChange={e => setDraftContent(e.target.value)} disabled={readOnly || busy} />
              <Button type="submit" variant="primary" disabled={readOnly || busy || !draftTitle.trim()}>Save Draft</Button>
            </form>
            {detail.drafts.map(d => (
              <div key={d.id} className="md08-toolbar"><span>{d.draft_kind}: {d.title}</span></div>
            ))}
          </section>

          <section className="md08-card">
            <h3>Interview Rounds</h3>
            <form onSubmit={addInterview} style={{ display: 'grid', gap: 6 }}>
              <input placeholder="Round name (e.g. System Design)" value={roundName} onChange={e => setRoundName(e.target.value)} disabled={readOnly || busy} />
              <textarea rows={3} placeholder="Preparation notes..." value={prepNotes} onChange={e => setPrepNotes(e.target.value)} disabled={readOnly || busy} />
              <Button type="submit" variant="secondary" disabled={readOnly || busy || !roundName.trim()}>Add Round</Button>
            </form>
            {detail.interviews.map(i => (
              <div key={i.id} className="md08-toolbar"><span>{i.round_name}</span><Status>{i.outcome}</Status></div>
            ))}
          </section>
        </div>
      )}
    </dialog>
  );
}
