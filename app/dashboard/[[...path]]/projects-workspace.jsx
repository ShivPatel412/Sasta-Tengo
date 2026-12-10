'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { adminApi as api, jsonRequest } from '../../../lib/dashboard-client.mjs';
import { dateLabel, safeLink } from '../../../lib/dashboard.mjs';
import { Button, Card, DesignSurface, State, Status } from '../ui/primitives';
import './projects-workspace.css';

const LIFECYCLES = [
  ['planning', 'Planning'],
  ['active', 'Active dev'],
  ['testing', 'Testing'],
  ['on_hold', 'On hold'],
  ['completed', 'Completed'],
  ['archived', 'Archived']
];

const READINESS = [
  ['private_draft', 'Private Draft'],
  ['review_ready', 'Review Ready'],
  ['approved_manual', 'Manual Approved'],
  ['held', 'Publication Held']
];

function lifecycleTone(state) {
  if (state === 'completed') return 'success';
  if (state === 'active' || state === 'testing') return 'info';
  if (state === 'on_hold') return 'warning';
  return 'neutral';
}

function formatDuration(seconds) {
  const s = Math.max(0, Number(seconds || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

export default function ProjectsWorkspace({ refresh = 0, readOnly = false }) {
  const [overview, setOverview] = useState(null);
  const [workspaces, setWorkspaces] = useState([]);
  const [publicProjects, setPublicProjects] = useState([]);
  const [availableTasks, setAvailableTasks] = useState([]);
  const [filters, setFilters] = useState({ search: '', lifecycle: 'all', priority: 'all', scope: 'all' });
  const [searchInput, setSearchInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [modalWs, setModalWs] = useState(null);

  const reload = () => setRevision(n => n + 1);

  useEffect(() => {
    let active = true;
    const qs = new URLSearchParams(filters);
    setLoading(true);
    setError('');
    Promise.all([
      api('project-workspace/overview'),
      api(`project-workspace?${qs.toString()}`)
    ]).then(([ov, list]) => {
      if (!active) return;
      setOverview(ov);
      setWorkspaces(list.data || []);
      setPublicProjects(list.public_projects || []);
      setAvailableTasks(list.available_tasks || []);
    }).catch(e => {
      if (active) setError(e.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [filters, refresh, revision]);

  return (
    <DesignSurface>
      <div className="md04-wrap">
        {overview && (
          <section className="md04-metrics" aria-label="Project overview">
            <div className="md04-metric"><span>Published portfolio</span><strong>{overview.published_portfolio.total} ({overview.published_portfolio.featured} featured)</strong></div>
            <div className="md04-metric"><span>Private workspaces</span><strong>{overview.private_workspaces.total}</strong></div>
            <div className="md04-metric"><span>Active / Testing</span><strong>{overview.private_workspaces.active + overview.private_workspaces.testing}</strong></div>
            <div className="md04-metric"><span>Milestones achieved</span><strong>{overview.milestones.achieved} / {overview.milestones.total}</strong></div>
            <div className="md04-metric"><span>GitHub drafts pending</span><strong>{overview.github_drafts.pending}</strong></div>
            <div className="md04-metric"><span>Auto-publish</span><strong>{overview.auto_publish_enabled ? 'Enabled' : 'Disabled'}</strong></div>
          </section>
        )}

        <Card
          title="Private Development Workspaces"
          description="Separate private engineering lifecycle (planning, active dev, testing, on hold, completed, archived), phases, milestones, architecture docs, and tracked task time from published public portfolio projects."
        >
          <div className="md04-toolbar" style={{ marginBottom: 12 }}>
            <div className="md04-badges">
              <Status tone="info">Public portfolio entries remain isolated from private lifecycle changes</Status>
              <Link className="text-link" href="/dashboard/projects/github">Open GitHub Sync Approvals</Link>
            </div>
            <Button
              variant="primary"
              disabled={readOnly}
              onClick={() => setModalWs({
                title: '',
                project_id: '',
                description: '',
                goals: '',
                category: '',
                priority: 'normal',
                lifecycle_state: 'planning',
                readiness_state: 'private_draft',
                repository_url: '',
                technologies: [],
                internal_notes: '',
                docs_markdown: '',
                resource_links: []
              })}
            >
              New Project Workspace
            </Button>
          </div>

          <form
            className="md04-filters"
            onSubmit={e => { e.preventDefault(); setFilters(c => ({ ...c, search: searchInput.trim() })); }}
          >
            <label className="md04-field">
              Search
              <input value={searchInput} onChange={e => setSearchInput(e.target.value)} placeholder="Title, category, repo..." />
            </label>
            <label className="md04-field">
              Private lifecycle
              <select value={filters.lifecycle} onChange={e => setFilters(c => ({ ...c, lifecycle: e.target.value }))}>
                <option value="all">All states</option>
                {LIFECYCLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label className="md04-field">
              Priority
              <select value={filters.priority} onChange={e => setFilters(c => ({ ...c, priority: e.target.value }))}>
                <option value="all">All priorities</option>
                <option value="high">High</option>
                <option value="normal">Normal</option>
                <option value="low">Low</option>
              </select>
            </label>
            <label className="md04-field">
              Scope
              <select value={filters.scope} onChange={e => setFilters(c => ({ ...c, scope: e.target.value }))}>
                <option value="all">All workspaces</option>
                <option value="private">Private dev only</option>
                <option value="published">Linked to portfolio record</option>
              </select>
            </label>
            <Button type="submit" variant="secondary">Apply</Button>
          </form>

          {error && <p className="feedback error" role="alert" style={{ marginTop: 10 }}>{error}</p>}
          {notice && <p className="feedback notice" role="status" style={{ marginTop: 10 }}>{notice}</p>}

          {loading ? (
            <State kind="loading">Loading project workspaces…</State>
          ) : workspaces.length === 0 ? (
            <State kind="empty">No project workspaces yet. Create a private development workspace or link one to an existing portfolio project below.</State>
          ) : (
            <div className="md04-grid" style={{ marginTop: 14 }}>
              {workspaces.map(ws => (
                <article className="md04-card" key={ws.id}>
                  <div className="md04-badges">
                    <Status tone={lifecycleTone(ws.lifecycle_state)}>
                      {LIFECYCLES.find(([k]) => k === ws.lifecycle_state)?.[1] || ws.lifecycle_state}
                    </Status>
                    <Status tone={ws.is_published_portfolio ? 'success' : 'neutral'}>
                      {ws.is_published_portfolio ? 'Linked: Public Portfolio' : 'Private Dev Only'}
                    </Status>
                    <Status>{ws.priority} priority</Status>
                  </div>
                  <h3>{ws.title}</h3>
                  {ws.description && <p className="su-muted">{ws.description}</p>}
                  <div className="md04-badges">
                    <small>Phases: {ws.phase_done}/{ws.phase_total}</small>
                    <small>Milestones: {ws.milestone_achieved}/{ws.milestone_total}</small>
                    <small>Tasks: {ws.task_done}/{ws.task_total}</small>
                    <small>Time: {formatDuration(ws.tracked_seconds)}</small>
                  </div>
                  <div className="md04-toolbar">
                    <small>{READINESS.find(([k]) => k === ws.readiness_state)?.[1] || ws.readiness_state}</small>
                    <Button variant="secondary" onClick={() => setModalWs(ws)}>Open Workspace</Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </Card>

        {overview?.recent_events?.length > 0 && (
          <Card title="Recent Private Project Events" description="Chronological audit trail of workspace, phase, milestone, and documentation revisions.">
            <div className="md04-grid">
              {overview.recent_events.slice(0, 6).map(ev => (
                <div className="md04-box" key={ev.id}>
                  <strong>{ev.workspace_title} · {ev.event_type}</strong>
                  <small>{ev.summary}</small>
                  <small className="su-muted">{String(ev.created_at).slice(0, 19)}</small>
                </div>
              ))}
            </div>
          </Card>
        )}

        {modalWs && (
          <WorkspaceDetailDialog
            initial={modalWs}
            publicProjects={publicProjects}
            availableTasks={availableTasks}
            readOnly={readOnly}
            onClose={() => setModalWs(null)}
            onSaved={msg => {
              setModalWs(null);
              if (msg) setNotice(msg);
              reload();
            }}
          />
        )}
      </div>
    </DesignSurface>
  );
}

function WorkspaceDetailDialog({ initial, publicProjects, availableTasks, readOnly, onClose, onSaved }) {
  const dialogRef = useRef(null);
  const isNew = !initial.id;
  const [tab, setTab] = useState('details');
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState(() => ({
    project_id: initial.project_id || '',
    title: initial.title || '',
    description: initial.description || '',
    goals: initial.goals || '',
    category: initial.category || '',
    priority: initial.priority || 'normal',
    lifecycle_state: initial.lifecycle_state || 'planning',
    readiness_state: initial.readiness_state || 'private_draft',
    repository_url: initial.repository_url || '',
    techText: Array.isArray(initial.technologies) ? initial.technologies.join(', ') : '',
    internal_notes: initial.internal_notes || '',
    docs_markdown: initial.docs_markdown || '',
    linksText: Array.isArray(initial.resource_links) ? initial.resource_links.map(l => `${l.label}|${l.url}`).join('\n') : '',
    version: initial.version || 1
  }));

  const [phaseTitle, setPhaseTitle] = useState('');
  const [msTitle, setMsTitle] = useState('');
  const [msPhaseId, setMsPhaseId] = useState('');
  const [msCriteria, setMsCriteria] = useState('');
  const [msDue, setMsDue] = useState('');
  const [linkTaskId, setLinkTaskId] = useState('');
  const [linkPhaseId, setLinkPhaseId] = useState('');
  const [linkMsId, setLinkMsId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const prev = document.activeElement;
    dialogRef.current?.showModal();
    return () => prev?.focus?.();
  }, []);

  async function loadDetail() {
    if (isNew) return;
    const res = await api(`project-workspace/${initial.id}`);
    setDetail(res);
    setForm(f => ({ ...f, version: res.data.version }));
  }

  useEffect(() => {
    if (!isNew) loadDetail().catch(e => setError(e.message));
  }, [initial.id, isNew]);

  async function saveWorkspace(e) {
    e.preventDefault();
    if (readOnly || busy) return;
    setBusy(true); setError('');
    const resourceLinks = form.linksText
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean)
      .map(line => {
        const [label, ...rest] = line.split('|');
        const url = rest.join('|').trim() || label.trim();
        return { label: label.trim().slice(0, 80), url };
      });
    const payload = {
      project_id: form.project_id || null,
      title: form.title,
      description: form.description,
      goals: form.goals,
      category: form.category,
      priority: form.priority,
      lifecycle_state: form.lifecycle_state,
      readiness_state: form.readiness_state,
      repository_url: form.repository_url,
      technologies: form.techText.split(',').map(s => s.trim()).filter(Boolean),
      internal_notes: form.internal_notes,
      docs_markdown: form.docs_markdown,
      resource_links: resourceLinks
    };
    try {
      if (isNew) {
        await api('project-workspace', jsonRequest('POST', payload));
        onSaved(`Created workspace "${form.title}".`);
      } else {
        await api(`project-workspace/${initial.id}`, jsonRequest('PUT', { ...payload, version: Number(form.version) }));
        onSaved(`Updated workspace "${form.title}".`);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function createPhase(e) {
    e.preventDefault();
    if (!phaseTitle.trim() || readOnly || busy) return;
    setBusy(true); setError('');
    try {
      await api(`project-workspace/${initial.id}/phases`, jsonRequest('POST', { title: phaseTitle.trim() }));
      setPhaseTitle('');
      await loadDetail();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function togglePhaseStatus(ph, nextStatus) {
    if (readOnly || busy) return;
    setBusy(true); setError('');
    try {
      await api(`project-workspace/${initial.id}/phases/${ph.id}`, jsonRequest('PATCH', { status: nextStatus, version: ph.version }));
      await loadDetail();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function createMilestone(e) {
    e.preventDefault();
    if (!msTitle.trim() || readOnly || busy) return;
    setBusy(true); setError('');
    try {
      await api(`project-workspace/${initial.id}/milestones`, jsonRequest('POST', {
        title: msTitle.trim(),
        phase_id: msPhaseId || null,
        acceptance_criteria: msCriteria.trim(),
        due_date: msDue || null
      }));
      setMsTitle(''); setMsCriteria(''); setMsDue('');
      await loadDetail();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function toggleMilestoneStatus(ms, nextStatus) {
    if (readOnly || busy) return;
    setBusy(true); setError('');
    try {
      await api(`project-workspace/${initial.id}/milestones/${ms.id}`, jsonRequest('PATCH', { status: nextStatus, version: ms.version }));
      await loadDetail();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function bindTask(e) {
    e.preventDefault();
    if (!linkTaskId || readOnly || busy) return;
    setBusy(true); setError('');
    try {
      await api(`project-workspace/${initial.id}/tasks`, jsonRequest('POST', {
        task_id: linkTaskId,
        phase_id: linkPhaseId || null,
        milestone_id: linkMsId || null
      }));
      setLinkTaskId('');
      await loadDetail();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function unbindTask(taskId) {
    if (readOnly || busy) return;
    setBusy(true); setError('');
    try {
      await api(`project-workspace/${initial.id}/tasks/${taskId}`, { method: 'DELETE' });
      await loadDetail();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return (
    <dialog ref={dialogRef} className="md04-dialog" aria-labelledby="md04-dialog-title" onCancel={e => { e.preventDefault(); onClose(); }}>
      <div className="md04-toolbar">
        <h2 id="md04-dialog-title">{isNew ? 'Create Project Workspace' : `Workspace #${initial.id}: ${form.title}`}</h2>
        <Button variant="secondary" onClick={onClose}>Close</Button>
      </div>
      {error && <p className="feedback error" role="alert">{error}</p>}

      {!isNew && (
        <div className="md04-tabs" role="tablist">
          {[
            ['details', 'Workspace & Docs'],
            ['roadmap', 'Phases, Milestones & Tasks'],
            ['github_media', 'GitHub, Media & Readiness'],
            ['analytics_history', 'Analytics & History']
          ].map(([id, label]) => (
            <Button key={id} role="tab" aria-selected={tab === id} variant={tab === id ? 'primary' : 'secondary'} onClick={() => setTab(id)}>
              {label}
            </Button>
          ))}
        </div>
      )}

      {tab === 'details' && (
        <form onSubmit={saveWorkspace}>
          <fieldset disabled={readOnly || busy} style={{ border: 0, padding: 0, margin: 0 }}>
            <div className="md04-form-grid">
              <label className="md04-field">
                Workspace title
                <input required maxLength={255} value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
              </label>
              <label className="md04-field">
                Link public portfolio project (optional)
                <select value={form.project_id} onChange={e => setForm(f => ({ ...f, project_id: e.target.value }))}>
                  <option value="">Standalone private project</option>
                  {publicProjects.map(p => <option key={p.id} value={p.id}>#{p.id} {p.title} ({p.category})</option>)}
                </select>
              </label>
              <label className="md04-field">
                Private lifecycle state
                <select value={form.lifecycle_state} onChange={e => setForm(f => ({ ...f, lifecycle_state: e.target.value }))}>
                  {LIFECYCLES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
              <label className="md04-field">
                Publication readiness (manual)
                <select value={form.readiness_state} onChange={e => setForm(f => ({ ...f, readiness_state: e.target.value }))}>
                  {READINESS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
              <label className="md04-field">
                Category
                <input maxLength={80} value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))} />
              </label>
              <label className="md04-field">
                Priority
                <select value={form.priority} onChange={e => setForm(f => ({ ...f, priority: e.target.value }))}>
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                </select>
              </label>
              <label className="md04-field">
                Repository URL
                <input type="url" maxLength={2048} placeholder="https://github.com/..." value={form.repository_url} onChange={e => setForm(f => ({ ...f, repository_url: e.target.value }))} />
              </label>
              <label className="md04-field">
                Technologies (comma separated)
                <input placeholder="Next.js, MySQL, Docker" value={form.techText} onChange={e => setForm(f => ({ ...f, techText: e.target.value }))} />
              </label>
            </div>
            <label className="md04-field" style={{ marginTop: 10 }}>
              Description
              <textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
            </label>
            <label className="md04-field" style={{ marginTop: 10 }}>
              Project goals
              <textarea value={form.goals} onChange={e => setForm(f => ({ ...f, goals: e.target.value }))} />
            </label>
            <label className="md04-field" style={{ marginTop: 10 }}>
              Internal notes
              <textarea value={form.internal_notes} onChange={e => setForm(f => ({ ...f, internal_notes: e.target.value }))} />
            </label>
            <label className="md04-field" style={{ marginTop: 10 }}>
              Architecture & technical documentation (Markdown plain text)
              <textarea rows={5} value={form.docs_markdown} onChange={e => setForm(f => ({ ...f, docs_markdown: e.target.value }))} />
            </label>
            <label className="md04-field" style={{ marginTop: 10 }}>
              Resource links (one per line: Label|https://url)
              <textarea value={form.linksText} onChange={e => setForm(f => ({ ...f, linksText: e.target.value }))} />
            </label>
          </fieldset>
          <div className="md04-toolbar" style={{ marginTop: 12 }}>
            <small className="su-muted">Lifecycle changes remain strictly private and never auto-publish to portfolio.</small>
            <Button type="submit" variant="primary" disabled={readOnly || busy}>{busy ? 'Saving…' : 'Save Workspace'}</Button>
          </div>
        </form>
      )}

      {!isNew && detail && tab === 'roadmap' && (
        <div className="md04-wrap" style={{ marginTop: 10 }}>
          <section className="md04-box">
            <h3>Phases ({detail.phases.length})</h3>
            <form onSubmit={createPhase} style={{ display: 'flex', gap: 8 }}>
              <input placeholder="Add phase title..." value={phaseTitle} onChange={e => setPhaseTitle(e.target.value)} disabled={readOnly || busy} style={{ flex: 1, minHeight: 38, padding: '4px 8px', borderRadius: 8, border: '1px solid var(--su-line)' }} />
              <Button type="submit" variant="secondary" disabled={readOnly || busy || !phaseTitle.trim()}>Add Phase</Button>
            </form>
            {detail.phases.map(ph => (
              <div key={ph.id} className="md04-toolbar">
                <span><strong>{ph.title}</strong> ({ph.task_done}/{ph.task_total} tasks)</span>
                <select value={ph.status} disabled={readOnly || busy} onChange={e => togglePhaseStatus(ph, e.target.value)}>
                  <option value="planned">Planned</option>
                  <option value="in_progress">In Progress</option>
                  <option value="completed">Completed</option>
                </select>
              </div>
            ))}
          </section>

          <section className="md04-box">
            <h3>Milestones & Acceptance Criteria ({detail.milestones.length})</h3>
            <form onSubmit={createMilestone} className="md04-filters">
              <label className="md04-field">
                Milestone title
                <input value={msTitle} onChange={e => setMsTitle(e.target.value)} disabled={readOnly || busy} />
              </label>
              <label className="md04-field">
                Phase
                <select value={msPhaseId} onChange={e => setMsPhaseId(e.target.value)} disabled={readOnly || busy}>
                  <option value="">Unassigned</option>
                  {detail.phases.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
              </label>
              <label className="md04-field">
                Due date
                <input type="date" value={msDue} onChange={e => setMsDue(e.target.value)} disabled={readOnly || busy} />
              </label>
              <label className="md04-field">
                Acceptance criteria
                <input value={msCriteria} onChange={e => setMsCriteria(e.target.value)} disabled={readOnly || busy} />
              </label>
              <Button type="submit" variant="secondary" disabled={readOnly || busy || !msTitle.trim()}>Add Milestone</Button>
            </form>
            {detail.milestones.map(ms => (
              <div key={ms.id} className="md04-toolbar">
                <div>
                  <strong>{ms.title}</strong> {ms.due_date ? `· Due ${dateLabel(ms.due_date)}` : ''}
                  {ms.acceptance_criteria && <div className="su-muted">{ms.acceptance_criteria}</div>}
                </div>
                <select value={ms.status} disabled={readOnly || busy} onChange={e => toggleMilestoneStatus(ms, e.target.value)}>
                  <option value="open">Open</option>
                  <option value="achieved">Achieved</option>
                  <option value="blocked">Blocked</option>
                </select>
              </div>
            ))}
          </section>

          <section className="md04-box">
            <h3>Linked MD-03 Tasks ({detail.tasks.length})</h3>
            <form onSubmit={bindTask} className="md04-filters">
              <label className="md04-field">
                MD-03 Task
                <select value={linkTaskId} onChange={e => setLinkTaskId(e.target.value)} disabled={readOnly || busy}>
                  <option value="">Select task...</option>
                  {availableTasks.map(t => <option key={t.id} value={t.id}>#{t.id} {t.title} ({t.status})</option>)}
                </select>
              </label>
              <label className="md04-field">
                Assign Phase
                <select value={linkPhaseId} onChange={e => setLinkPhaseId(e.target.value)} disabled={readOnly || busy}>
                  <option value="">Optional</option>
                  {detail.phases.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
              </label>
              <label className="md04-field">
                Assign Milestone
                <select value={linkMsId} onChange={e => setLinkMsId(e.target.value)} disabled={readOnly || busy}>
                  <option value="">Optional</option>
                  {detail.milestones.map(m => <option key={m.id} value={m.id}>{m.title}</option>)}
                </select>
              </label>
              <Button type="submit" variant="secondary" disabled={readOnly || busy || !linkTaskId}>Link Task</Button>
            </form>
            {detail.tasks.map(t => (
              <div key={t.id} className="md04-toolbar">
                <span>#{t.id} {t.title} ({t.status} · {formatDuration(t.tracked_seconds)})</span>
                {!readOnly && <Button variant="secondary" disabled={busy} onClick={() => unbindTask(t.id)}>Unlink</Button>}
              </div>
            ))}
          </section>
        </div>
      )}

      {!isNew && detail && tab === 'github_media' && (
        <div className="md04-wrap" style={{ marginTop: 10 }}>
          <section className="md04-box">
            <h3>Media & Cover Preservation</h3>
            {detail.data.public_record ? (
              <div className="md04-badges">
                <Status tone={detail.data.public_record.cover_preserved ? 'success' : 'warning'}>
                  {detail.data.public_record.cover_preserved ? 'Existing cover preserved (no auto-regeneration)' : 'No cover set yet'}
                </Status>
                <small>Gallery items: {detail.data.public_record.gallery.length}</small>
                {safeLink(detail.data.public_record.live_url) && <a href={detail.data.public_record.live_url} target="_blank" rel="noopener noreferrer">Public Live Link</a>}
              </div>
            ) : (
              <p className="su-muted">Standalone private project. Link a public portfolio record to manage public cover & gallery assets.</p>
            )}
          </section>
          <section className="md04-box">
            <h3>GitHub Importer Drafts & Revision Sync</h3>
            {detail.github_drafts.length === 0 ? (
              <p className="su-muted">No matching automation drafts in queue. Existing n8n workflows remain disabled/untriggered.</p>
            ) : detail.github_drafts.map(d => (
              <div key={d.id} className="md04-toolbar">
                <div>
                  <strong>{d.repository}</strong> · status: <Status>{d.status}</Status>
                  <div><small>Revision: {d.revision.slice(0, 12)}… · Updated: {String(d.updated_at).slice(0, 19)}</small></div>
                </div>
                <Link className="text-link" href="/dashboard/projects/github">Review in GitHub Sync</Link>
              </div>
            ))}
          </section>
        </div>
      )}

      {!isNew && detail && tab === 'analytics_history' && (
        <div className="md04-wrap" style={{ marginTop: 10 }}>
          <section className="md04-metrics">
            <div className="md04-metric"><span>Phase progress</span><strong>{detail.analytics.phase_progress_pct}% ({detail.analytics.phase_completed}/{detail.analytics.phase_total})</strong></div>
            <div className="md04-metric"><span>Milestones achieved</span><strong>{detail.analytics.milestone_achieved}/{detail.analytics.milestone_total}</strong></div>
            <div className="md04-metric"><span>Tasks completed</span><strong>{detail.analytics.task_completed}/{detail.analytics.task_total}</strong></div>
            <div className="md04-metric"><span>Tracked dev time</span><strong>{formatDuration(detail.analytics.tracked_seconds)} (est {detail.analytics.estimated_minutes}m)</strong></div>
          </section>
          <section className="md04-box">
            <h3>Documentation Preview</h3>
            <pre className="md04-docs-preview">{detail.data.docs_markdown || 'No documentation written yet.'}</pre>
          </section>
          <section className="md04-box">
            <h3>Project Audit History ({detail.events.length})</h3>
            {detail.events.map(ev => (
              <div key={ev.id} className="md04-toolbar">
                <span><strong>{ev.event_type}</strong>: {ev.summary}</span>
                <small>{String(ev.created_at).slice(0, 19)}</small>
              </div>
            ))}
          </section>
        </div>
      )}
    </dialog>
  );
}
