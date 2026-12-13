'use client';
import { useEffect, useRef, useState } from 'react';
import { adminApi as api, jsonRequest } from '../../../lib/dashboard-client.mjs';
import { dateLabel } from '../../../lib/dashboard.mjs';
import { Button, Card, DesignSurface, State, Status } from '../ui/primitives';
import { Plus, Search } from './dashboard-icons';
import './tasks-workspace.css';
import './workspace-panels.css';

const STAGES = [
  ['todo', 'To do'],
  ['in_progress', 'In progress'],
  ['review', 'Review'],
  ['on_hold', 'On hold'],
  ['done', 'Done']
];
const STAGE_LABELS = Object.fromEntries(STAGES);

function statusTone(status) {
  if (status === 'done') return 'success';
  if (status === 'in_progress' || status === 'review') return 'info';
  if (status === 'on_hold') return 'warning';
  return 'neutral';
}

function priorityTone(priority) {
  if (priority === 'high') return 'danger';
  if (priority === 'low') return 'neutral';
  return 'info';
}

function formatDuration(seconds) {
  const s = Math.max(0, Number(seconds || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${rem}s`;
  return `${rem}s`;
}

function monthDays(year, monthIndex) {
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const total = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
  const list = [];
  for (let d = 1; d <= total; d++) {
    const dt = new Date(Date.UTC(year, monthIndex, d));
    list.push({
      iso: dt.toISOString().slice(0, 10),
      day: d,
      weekday: dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })
    });
  }
  return { label: first.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }), days: list };
}

export default function TasksWorkspace({ refresh = 0, readOnly = false }) {
  const [view, setView] = useState('list');
  const [overview, setOverview] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [count, setCount] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [truncated, setTruncated] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);

  const [filters, setFilters] = useState({
    search: '',
    status: 'all',
    priority: 'all',
    category: '',
    project_id: '',
    lead_id: '',
    overdue_only: false,
    blocked_only: false,
    due_from: '',
    due_to: '',
    sort: 'updated_desc'
  });
  const [searchInput, setSearchInput] = useState('');
  const [savedFilters, setSavedFilters] = useState([]);
  const [newFilterName, setNewFilterName] = useState('');

  const [targets, setTargets] = useState({ projects: [], leads: [], tasks: [] });
  const [analytics, setAnalytics] = useState(null);
  const [reminders, setReminders] = useState(null);

  const [modalTask, setModalTask] = useState(null);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return { year: now.getUTCFullYear(), month: now.getUTCMonth() };
  });

  function newTask(status='todo') {
    setModalTask({title:'', description:'', project_name:'', project_id:'', lead_id:'', category:'',
      tags:[], status, priority:'normal', start_date:'', due_date:'', estimated_minutes:'', recurrence_rule:null});
  }
  function searchTasks(event) {
    event.preventDefault();
    setPage(1);
    setFilters(current=>({...current,search:searchInput.trim()}));
  }

  const reload = () => setRevision(n => n + 1);

  useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({
      view,
      page: String(page),
      limit: view === 'kanban' || view === 'calendar' ? '500' : '25',
      search: filters.search,
      status: filters.status,
      priority: filters.priority,
      category: filters.category,
      project_id: filters.project_id,
      lead_id: filters.lead_id,
      due_from: filters.due_from,
      due_to: filters.due_to,
      sort: filters.sort
    });
    if (filters.overdue_only) qs.set('overdue_only', 'true');
    if (filters.blocked_only) qs.set('blocked_only', 'true');

    setLoading(true);
    setError('');
    const analyticsPath=view==='analytics'?'tasks-v2/analytics?days=30':view==='reminders'?'tasks-v2/reminders':null;
    api(analyticsPath??`tasks-v2?${qs.toString()}`,{signal:controller.signal}).then(result=>{
      if(controller.signal.aborted)return;
      if(view==='analytics'){setAnalytics(result);return;}
      if(view==='reminders'){setReminders(result);return;}
      setTasks(result.data||[]);
      setCount(Number(result.count||0));
      setTotalPages(Number(result.totalPages||1));
      setTruncated(Boolean(result.truncated));
    }).catch(error=>{
      if(!controller.signal.aborted)setError(error.message);
    }).finally(()=>{
      if(!controller.signal.aborted)setLoading(false);
    });
    return ()=>controller.abort();
  },[view,page,filters,refresh,revision]);

  const [supportError,setSupportError]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    setSupportError('');
    const options={signal:controller.signal};
    const load=(path,apply)=>{
      api(path,options).then(result=>{if(!controller.signal.aborted)apply(result);})
        .catch(()=>{if(!controller.signal.aborted)setSupportError('Some task tools could not load.');});
    };
    load('tasks-v2/overview',setOverview);
    load('tasks-v2/saved-filters',result=>setSavedFilters(result.data||[]));
    load('tasks-v2/link-targets',result=>setTargets(result));
    return ()=>controller.abort();
  },[refresh,revision]);


  async function moveTask(task, nextStatus) {
    if (readOnly || busy || task.status === nextStatus) return;
    const prevTasks = tasks;
    setBusy(true);
    setError('');
    setNotice('');
    setTasks(current => current.map(t => t.id === task.id ? { ...t, status: nextStatus } : t));
    try {
      await api(`tasks-v2/${task.id}`, jsonRequest('PATCH', { status: nextStatus, version: Number(task.version) }));
      setNotice(`Moved "${task.title}" to ${STAGE_LABELS[nextStatus] || nextStatus}.`);
      reload();
    } catch (e) {
      setTasks(prevTasks);
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleTimer(task) {
    if (readOnly || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (task.running_timer_id) {
        const res = await api(`tasks-v2/${task.id}/timers/${task.running_timer_id}/stop`, jsonRequest('POST', {}));
        setNotice(`Stopped timer (${formatDuration(res.duration_seconds)}).`);
      } else {
        await api(`tasks-v2/${task.id}/timers/start`, jsonRequest('POST', { notes: 'Focus session' }));
        setNotice(`Started timer for "${task.title}".`);
      }
      reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function stopOverviewTimer() {
    if (!overview?.active_timer || readOnly || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await api(`tasks-v2/${overview.active_timer.task_id}/timers/${overview.active_timer.id}/stop`, jsonRequest('POST', {}));
      setNotice(`Stopped timer on "${overview.active_timer.task_title}" (${formatDuration(res.duration_seconds)}).`);
      reload();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveCurrentFilter(e) {
    e.preventDefault();
    if (readOnly || busy || !newFilterName.trim()) return;
    setBusy(true);
    setError('');
    try {
      await api('tasks-v2/saved-filters', jsonRequest('POST', {
        name: newFilterName.trim(),
        filters: { ...filters, search: searchInput.trim() || filters.search }
      }));
      setNewFilterName('');
      setNotice('Saved filter preset.');
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeSavedFilter(id) {
    if (readOnly || busy) return;
    setBusy(true);
    setError('');
    try {
      await api(`tasks-v2/saved-filters/${id}`, { method: 'DELETE' });
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function triggerReminderNotice(taskId) {
    if (readOnly || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = await api(`tasks-v2/${taskId}/reminder-notice`, jsonRequest('POST', {}));
      setNotice(res.duplicate
        ? `Dry-run reminder notice already logged (${res.correlation_id.slice(0, 8)}). Real email disabled.`
        : `Logged dry-run reminder notice (${res.correlation_id.slice(0, 8)}). Real email disabled.`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const cal = monthDays(calendarMonth.year, calendarMonth.month);
  const undatedTasks = tasks.filter(t => !t.due_date && !t.start_date);

  return (
    <DesignSurface>
      <div className="md03-wrap">
        {overview && (
          <section className="md03-metrics" aria-label="Task metrics overview">
            <div className="md03-metric"><span>Total tasks</span><strong>{overview.total}</strong></div>
            <div className="md03-metric"><span>Active</span><strong>{overview.active}</strong></div>
            <div className="md03-metric"><span>Completed</span><strong>{overview.completed}</strong></div>
            <div className="md03-metric"><span>Overdue</span><strong>{overview.overdue}</strong></div>
            <div className="md03-metric"><span>Upcoming (7d)</span><strong>{overview.upcoming}</strong></div>
            <div className="md03-metric"><span>On hold</span><strong>{overview.on_hold}</strong></div>
            <div className="md03-metric"><span>Blocked</span><strong>{overview.blocked}</strong></div>
          </section>
        )}

        {overview?.active_timer && (
          <div className="md03-timer-banner" role="status">
            <div>
              <strong>Running timer:</strong> {overview.active_timer.task_title}
              {overview.active_timer.notes ? ` · ${overview.active_timer.notes}` : ''}
            </div>
            <Button variant="danger" disabled={readOnly || busy} onClick={stopOverviewTimer}>Stop timer</Button>
          </div>
        )}

        <div className="md03-toolbar">
          <div className="md03-tabs" role="tablist" aria-label="Task workspace views">
            {[
              ['kanban', 'Board'],
              ['list', 'List'],
              ['table', 'Table'],
              ['calendar', 'Calendar'],
              ['analytics', 'Productivity analytics'],
              ['reminders', 'Due reminders']
            ].map(([id, label]) => (
              <Button
                key={id}
                role="tab"
                aria-selected={view === id}
                variant={view === id ? 'primary' : 'secondary'}
                onClick={() => { setView(id); setPage(1); }}
              >
                {label}
              </Button>
            ))}
          </div>
          <Button
            variant="primary"
            disabled={readOnly}
            onClick={() => newTask()}
          >
            New task
          </Button>
        </div>

        {error && <p className="feedback error" role="alert">{error}</p>}
        {notice && <p className="feedback notice" role="status">{notice}</p>}
        {supportError&&<p className="su-muted" role="status">{supportError}</p>}

        {['list', 'table', 'kanban', 'calendar'].includes(view) && (
          <div className="sw-task-tools">
            <form className="sw-search" role="search" onSubmit={searchTasks}>
              <Search size={17} aria-hidden="true"/>
              <input aria-label="Search tasks" placeholder="Search tasks…" value={searchInput} onChange={e=>setSearchInput(e.target.value)}/>
              <Button type="submit" variant="secondary">Search</Button>
            </form>
          <details className="sw-filters">
            <summary>Task filters</summary>
            <form
              className="md03-filters"
              onSubmit={searchTasks}
            >
              <label className="md03-field">
                Status
                <select value={filters.status} onChange={e => { setPage(1); setFilters(c => ({ ...c, status: e.target.value })); }}>
                  <option value="all">All statuses</option>
                  {STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
              <label className="md03-field">
                Priority
                <select value={filters.priority} onChange={e => { setPage(1); setFilters(c => ({ ...c, priority: e.target.value })); }}>
                  <option value="all">All priorities</option>
                  <option value="high">High</option>
                  <option value="normal">Normal</option>
                  <option value="low">Low</option>
                </select>
              </label>
              <label className="md03-field">
                Project
                <select value={filters.project_id} onChange={e => { setPage(1); setFilters(c => ({ ...c, project_id: e.target.value })); }}>
                  <option value="">All projects</option>
                  {targets.projects.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
              </label>
              <label className="md03-field">
                Sales lead
                <select value={filters.lead_id} onChange={e => { setPage(1); setFilters(c => ({ ...c, lead_id: e.target.value })); }}>
                  <option value="">All leads</option>
                  {targets.leads.map(l => <option key={l.id} value={l.id}>{l.title}</option>)}
                </select>
              </label>
              <label className="md03-field">
                Due from
                <input type="date" value={filters.due_from} onChange={e => { setPage(1); setFilters(c => ({ ...c, due_from: e.target.value })); }} />
              </label>
              <label className="md03-field">
                Due to
                <input type="date" value={filters.due_to} onChange={e => { setPage(1); setFilters(c => ({ ...c, due_to: e.target.value })); }} />
              </label>
              <label className="md03-field">
                Sort
                <select value={filters.sort} onChange={e => { setPage(1); setFilters(c => ({ ...c, sort: e.target.value })); }}>
                  <option value="updated_desc">Recently updated</option>
                  <option value="due_asc">Due date (earliest)</option>
                  <option value="due_desc">Due date (latest)</option>
                  <option value="priority_desc">Highest priority</option>
                  <option value="created_desc">Newest created</option>
                </select>
              </label>
              <Button type="submit" variant="secondary">Apply</Button>
            </form>

            <div className="md03-checks" style={{ marginTop: 10 }}>
              <label>
                <input
                  type="checkbox"
                  checked={filters.overdue_only}
                  onChange={e => { setPage(1); setFilters(c => ({ ...c, overdue_only: e.target.checked })); }}
                />
                Overdue only
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={filters.blocked_only}
                  onChange={e => { setPage(1); setFilters(c => ({ ...c, blocked_only: e.target.checked })); }}
                />
                Blocked only
              </label>
              <Button
                variant="secondary"
                onClick={() => {
                  setSearchInput('');
                  setPage(1);
                  setFilters({
                    search: '', status: 'all', priority: 'all', category: '',
                    project_id: '', lead_id: '', overdue_only: false, blocked_only: false,
                    due_from: '', due_to: '', sort: 'updated_desc'
                  });
                }}
              >
                Reset filters
              </Button>
            </div>

            <div className="md03-saved-filters" style={{ marginTop: 12 }}>
              <form onSubmit={saveCurrentFilter} style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
                <input
                  aria-label="New saved filter name"
                  placeholder="Save filter preset name..."
                  value={newFilterName}
                  maxLength={80}
                  onChange={e => setNewFilterName(e.target.value)}
                  disabled={readOnly}
                  style={{ minHeight: 34, padding: '4px 8px', borderRadius: 8, border: '1px solid var(--su-line, rgba(128,128,128,0.3))' }}
                />
                <Button type="submit" variant="secondary" disabled={readOnly || busy || !newFilterName.trim()}>Save filter</Button>
              </form>
              {savedFilters.map(sf => (
                <span className="md03-chip" key={sf.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput(sf.filters.search || '');
                      setPage(1);
                      setFilters(cur => ({ ...cur, ...sf.filters }));
                    }}
                  >
                    {sf.name}
                  </button>
                  {!readOnly && (
                    <button type="button" aria-label={`Delete saved filter ${sf.name}`} onClick={() => removeSavedFilter(sf.id)}>
                      ×
                    </button>
                  )}
                </span>
              ))}
            </div>
          </details>
          </div>
        )}

        {loading && <State kind="loading">Loading task workspace…</State>}

        {!loading && view==='table' && (
          <Card title={`Tasks (${count})`}>
            {tasks.length===0?<State kind="empty">No tasks match the current filters.</State>:
              <div className="sw-table-scroll" role="region" aria-label="Task table" tabIndex={0}><table className="sw-table">
                <thead><tr><th scope="col">Task</th><th scope="col">Status</th><th scope="col">Priority</th><th scope="col">Due</th><th scope="col">Checklist</th></tr></thead>
                <tbody>{tasks.map(task=><tr key={task.id}>
                  <td><button type="button" className="md03-task-title-btn" onClick={()=>setModalTask(task)}>{task.title}</button></td>
                  <td><Status tone={statusTone(task.status)}>{STAGE_LABELS[task.status]||task.status}</Status></td>
                  <td><Status tone={priorityTone(task.priority)}>{task.priority}</Status></td>
                  <td>{task.due_date?dateLabel(task.due_date):'—'}</td>
                  <td>{task.subtask_total>0?`${task.subtask_done} / ${task.subtask_total}`:'—'}</td>
                </tr>)}</tbody>
              </table></div>}
          </Card>
        )}

        {!loading && view === 'list' && (
          <Card title={`Tasks (${count})`}>
            {tasks.length === 0 ? (
              <State kind="empty">No tasks match the current filters.</State>
            ) : (
              <div className="md03-list">
                {tasks.map(task => (
                  <article className="md03-task-row" key={task.id}>
                    <div className="md03-task-main">
                      <div className="md03-meta-row">
                        <Status tone={statusTone(task.status)}>{STAGE_LABELS[task.status] || task.status}</Status>
                        <Status tone={priorityTone(task.priority)}>{task.priority} priority</Status>
                        {task.is_blocked && <Status tone="danger">Blocked ({task.blocked_by_count})</Status>}
                        {task.recurrence_rule && <Status tone="info">Recurring ({task.recurrence_rule.frequency})</Status>}
                      </div>
                      <button type="button" className="md03-task-title-btn" onClick={() => setModalTask(task)}>
                        {task.title}
                      </button>
                      <div className="md03-meta-row">
                        {task.project_title && <span>Project: {task.project_title}</span>}
                        {task.lead_title && <span>Lead: {task.lead_title}</span>}
                        {task.category && <span>Category: {task.category}</span>}
                        {task.subtask_total > 0 && <span>Subtasks: {task.subtask_done}/{task.subtask_total}</span>}
                        {task.due_date && <span>Due: {dateLabel(task.due_date)}</span>}
                        {(task.tracked_seconds > 0 || task.estimated_minutes) && (
                          <span>
                            Time: {formatDuration(task.tracked_seconds)}
                            {task.estimated_minutes ? ` / est ${task.estimated_minutes}m` : ''}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="md03-row-actions">
                      <Button
                        variant={task.running_timer_id ? 'danger' : 'secondary'}
                        disabled={readOnly || busy}
                        onClick={() => toggleTimer(task)}
                      >
                        {task.running_timer_id ? 'Stop timer' : 'Start timer'}
                      </Button>
                      <Button variant="secondary" onClick={() => setModalTask(task)}>Inspect / Edit</Button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </Card>
        )}

        {!loading && ['list','table'].includes(view) && totalPages>1 && (
              <div className="md03-toolbar" style={{ marginTop: 12 }}>
                <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>Previous</Button>
                <span>Page {page} of {totalPages}</span>
                <Button variant="secondary" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>Next</Button>
              </div>
        )}

        {!loading && view === 'kanban' && (
          <Card title={`Task board (${tasks.length})`}>
            {truncated && <p className="feedback error" role="status">Showing first 500 matching tasks. Narrow filters to view specific items.</p>}
            <div className="md03-kanban">
              {STAGES.map(([stageKey, stageLabel], idx) => {
                const colTasks = tasks.filter(t => t.status === stageKey);
                return (
                  <section
                    className="md03-kanban-col"
                    key={stageKey}
                    aria-label={stageLabel}
                    onDragOver={e => { if (!readOnly && !busy) e.preventDefault(); }}
                    onDrop={e => {
                      e.preventDefault();
                      if (readOnly || busy) return;
                      const id = e.dataTransfer.getData('text/plain');
                      const found = tasks.find(t => t.id === id);
                      if (found && found.status !== stageKey) moveTask(found, stageKey);
                    }}
                  >
                    <header>
                      <strong>{stageLabel}</strong>
                      <span className="sw-column-count">{colTasks.length}</span>
                      <button className="sw-column-add" type="button" aria-label={`Add task to ${stageLabel}`} disabled={readOnly||busy} onClick={()=>newTask(stageKey)}><Plus size={16} aria-hidden="true"/></button>
                    </header>
                    {colTasks.length === 0 ? (
                      <p className="su-muted">No tasks in {stageLabel}.</p>
                    ) : colTasks.map(task => (
                      <article
                        className="md03-kanban-card"
                        key={task.id}
                        draggable={!readOnly && !busy}
                        onDragStart={e => e.dataTransfer.setData('text/plain', task.id)}
                      >
                        <button type="button" className="md03-task-title-btn" onClick={() => setModalTask(task)}>
                          {task.title}
                        </button>
                        <div className="md03-meta-row">
                          <Status tone={priorityTone(task.priority)}>{task.priority}</Status>
                          {task.is_blocked&&<Status tone="danger">Blocked</Status>}
                          {task.due_date&&<span>Due {dateLabel(task.due_date)}</span>}
                        </div>
                        {task.description&&<p className="sw-task-description">{task.description}</p>}
                        {task.subtask_total>0&&<div className="sw-task-progress">
                          <progress aria-label={`${task.title} checklist`} value={task.subtask_done} max={task.subtask_total}/>
                          <span>{task.subtask_done}/{task.subtask_total} · {Math.round(task.subtask_done/task.subtask_total*100)}%</span>
                        </div>}
                        <div className="md03-kbd-moves">
                          <Button
                            variant="secondary"
                            aria-label={`Move ${task.title} backward`}
                            disabled={readOnly || busy || idx === 0}
                            onClick={() => moveTask(task, STAGES[idx - 1][0])}
                          >
                            ←
                          </Button>
                          <Button
                            variant="secondary"
                            aria-label={`Move ${task.title} forward`}
                            disabled={readOnly || busy || idx === STAGES.length - 1}
                            onClick={() => moveTask(task, STAGES[idx + 1][0])}
                          >
                            →
                          </Button>
                          <select
                            aria-label={`Move ${task.title} to stage`}
                            value={task.status}
                            disabled={readOnly || busy}
                            onChange={e => moveTask(task, e.target.value)}
                          >
                            {STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                          </select>
                        </div>
                      </article>
                    ))}
                  </section>
                );
              })}
            </div>
          </Card>
        )}

        {!loading && view === 'calendar' && (
          <Card title={`Task Calendar — ${cal.label}`} description="Tasks scheduled by due date (or start date).">
            <div className="md03-toolbar" style={{ marginBottom: 12 }}>
              <Button variant="secondary" onClick={() => setCalendarMonth(m => m.month === 0 ? { year: m.year - 1, month: 11 } : { year: m.year, month: m.month - 1 })}>Previous month</Button>
              <strong>{cal.label}</strong>
              <Button variant="secondary" onClick={() => setCalendarMonth(m => m.month === 11 ? { year: m.year + 1, month: 0 } : { year: m.year, month: m.month + 1 })}>Next month</Button>
            </div>
            <div className="md03-calendar-grid">
              {cal.days.map(d => {
                const dayTasks = tasks.filter(t => (t.due_date || t.start_date) === d.iso);
                return (
                  <div className="md03-cal-day" key={d.iso}>
                    <small><strong>{d.day}</strong> {d.weekday}</small>
                    {dayTasks.map(t => (
                      <button type="button" key={t.id} className="md03-cal-item" onClick={() => setModalTask(t)}>
                        {t.title}
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
            {undatedTasks.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <strong>Unscheduled tasks ({undatedTasks.length}):</strong>
                <div className="md03-saved-filters" style={{ marginTop: 6 }}>
                  {undatedTasks.slice(0, 20).map(t => (
                    <span className="md03-chip" key={t.id}>
                      <button type="button" onClick={() => setModalTask(t)}>{t.title}</button>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </Card>
        )}

        {!loading && view === 'analytics' && analytics && (
          <Card title="Productivity Analytics (30 days)">
            <div className="md03-analytics-grid">
              <div className="md03-subbox">
                <h3>Status Distribution</h3>
                {analytics.by_status.map(s => <div key={s.status} className="md03-toolbar"><span>{STAGE_LABELS[s.status] || s.status}</span><strong>{s.count}</strong></div>)}
              </div>
              <div className="md03-subbox">
                <h3>Priority Distribution</h3>
                {analytics.by_priority.map(p => <div key={p.priority} className="md03-toolbar"><span>{p.priority}</span><strong>{p.count}</strong></div>)}
              </div>
              <div className="md03-subbox">
                <h3>Time & Workload</h3>
                <div className="md03-toolbar"><span>Tracked time</span><strong>{formatDuration(analytics.time_summary.total_tracked_seconds)}</strong></div>
                <div className="md03-toolbar"><span>Estimated effort</span><strong>{analytics.time_summary.total_estimated_minutes}m</strong></div>
                <div className="md03-toolbar"><span>Time entries</span><strong>{analytics.time_summary.entry_count}</strong></div>
                <div className="md03-toolbar"><span>Overdue</span><strong>{analytics.workload.overdue}</strong></div>
                <div className="md03-toolbar"><span>Due next 7d</span><strong>{analytics.workload.due_next_7d}</strong></div>
              </div>
              <div className="md03-subbox">
                <h3>Completion Trend</h3>
                {analytics.completion_trend.length === 0 ? <p className="su-muted">No completed tasks in window.</p> : analytics.completion_trend.map(c => (
                  <div key={c.day} className="md03-toolbar"><span>{c.day}</span><strong>{c.count}</strong></div>
                ))}
              </div>
            </div>
            {analytics.top_tracked_tasks.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <h3>Top Tracked Tasks</h3>
                <div className="md03-list" style={{ marginTop: 8 }}>
                  {analytics.top_tracked_tasks.map(t => (
                    <div className="md03-toolbar" key={t.id} style={{ padding: '8px 10px', border: '1px solid var(--su-line)', borderRadius: 8 }}>
                      <span>{t.title} ({STAGE_LABELS[t.status] || t.status})</span>
                      <strong>{formatDuration(t.tracked_seconds)}</strong>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>
        )}

        {!loading && view === 'reminders' && reminders && (
          <Card title="Due & Overdue Task Reminders" description="External email is disabled.">
            <div className="md03-meta-row" style={{ marginBottom: 12 }}>
              <Status tone="warning">Auto-scheduler: Disabled</Status>
              <Status tone={reminders.real_delivery_enabled ? 'info' : 'neutral'}>
                Real mail delivery: {reminders.real_delivery_enabled ? 'Enabled' : 'Disabled'}
              </Status>
            </div>
            <div className="md03-analytics-grid">
              <div className="md03-subbox">
                <h3>Overdue ({reminders.overdue.length})</h3>
                {reminders.overdue.length === 0 ? <p className="su-muted">No overdue tasks.</p> : reminders.overdue.map(t => (
                  <div key={t.id} className="md03-toolbar">
                    <span>{t.title} (due {dateLabel(t.due_date)})</span>
                    <Button variant="secondary" disabled={readOnly || busy} onClick={() => triggerReminderNotice(t.id)}>Log Notice</Button>
                  </div>
                ))}
              </div>
              <div className="md03-subbox">
                <h3>Due Within 48 Hours ({reminders.due_soon.length})</h3>
                {reminders.due_soon.length === 0 ? <p className="su-muted">Nothing due within 48 hours.</p> : reminders.due_soon.map(t => (
                  <div key={t.id} className="md03-toolbar">
                    <span>{t.title} (due {dateLabel(t.due_date)})</span>
                    <Button variant="secondary" disabled={readOnly || busy} onClick={() => triggerReminderNotice(t.id)}>Log Notice</Button>
                  </div>
                ))}
              </div>
              <div className="md03-subbox">
                <h3>Recent System Reminder Logs ({reminders.recent_notices.length})</h3>
                {reminders.recent_notices.map(n => (
                  <div key={n.id} className="md03-toolbar">
                    <span>{n.code} · {n.correlation_id.slice(0, 8)}</span>
                    <small>{String(n.created_at).slice(0, 16)}</small>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        )}

        {modalTask && (
          <TaskDetailDialog
            initial={modalTask}
            targets={targets}
            readOnly={readOnly}
            onClose={() => setModalTask(null)}
            onSaved={msg => {
              setModalTask(null);
              if (msg) setNotice(msg);
              reload();
            }}
          />
        )}
      </div>
    </DesignSurface>
  );
}

function TaskDetailDialog({ initial, targets, readOnly, onClose, onSaved }) {
  const dialogRef = useRef(null);
  const isNew = !initial.id;
  const [detail, setDetail] = useState(null);
  const [form, setForm] = useState(() => ({
    title: initial.title || '',
    description: initial.description || '',
    project_name: initial.project_name || '',
    project_id: initial.project_id || '',
    lead_id: initial.lead_id || '',
    category: initial.category || '',
    tagsText: Array.isArray(initial.tags) ? initial.tags.join(', ') : '',
    status: initial.status || 'todo',
    priority: initial.priority || 'normal',
    start_date: initial.start_date || '',
    due_date: initial.due_date || '',
    estimated_minutes: initial.estimated_minutes !== null && initial.estimated_minutes !== undefined ? String(initial.estimated_minutes) : '',
    recurrence_frequency: initial.recurrence_rule?.frequency || '',
    recurrence_interval: String(initial.recurrence_rule?.interval || 1),
    recurrence_end: initial.recurrence_rule?.end_date || '',
    version: initial.version || 1
  }));

  const [subtaskInput, setSubtaskInput] = useState('');
  const [depSelect, setDepSelect] = useState('');
  const [manualMinutes, setManualMinutes] = useState('30');
  const [manualNotes, setManualNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  useEffect(() => {
    const prev = document.activeElement;
    dialogRef.current?.showModal();
    return () => prev?.focus?.();
  }, []);

  async function refreshDetail() {
    if (!initial.id) return;
    const res = await api(`tasks-v2/${initial.id}`);
    setDetail(res);
    setForm(f => ({ ...f, version: res.data.version, status: res.data.status }));
  }

  useEffect(() => {
    if (!isNew) {
      refreshDetail().catch(e => setError(e.message));
    }
  }, [initial.id, isNew]);

  async function saveTask(e) {
    e.preventDefault();
    if (readOnly || busy) return;
    setBusy(true);
    setError('');
    const payload = {
      title: form.title,
      description: form.description,
      project_name: form.project_name,
      project_id: form.project_id || null,
      lead_id: form.lead_id || null,
      category: form.category,
      tags: form.tagsText.split(',').map(s => s.trim()).filter(Boolean),
      status: form.status,
      priority: form.priority,
      start_date: form.start_date || null,
      due_date: form.due_date || null,
      estimated_minutes: form.estimated_minutes !== '' ? Number(form.estimated_minutes) : null,
      recurrence_rule: form.recurrence_frequency
        ? {
            frequency: form.recurrence_frequency,
            interval: Math.max(1, Number(form.recurrence_interval) || 1),
            ...(form.recurrence_end ? { end_date: form.recurrence_end } : {})
          }
        : null
    };
    try {
      if (isNew) {
        await api('tasks-v2', jsonRequest('POST', payload));
        onSaved(`Created task "${form.title}".`);
      } else {
        await api(`tasks-v2/${initial.id}`, jsonRequest('PUT', { ...payload, version: Number(form.version) }));
        onSaved(`Updated task "${form.title}".`);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function deleteTask() {
    if (isNew || readOnly || busy || !window.confirm('Delete this task and its subtasks/time logs?')) return;
    setBusy(true);
    setError('');
    try {
      await api(`tasks-v2/${initial.id}`, jsonRequest('DELETE', { version: Number(form.version) }));
      onSaved(`Deleted task "${form.title}".`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  async function createSubtask(e) {
    e.preventDefault();
    if (!subtaskInput.trim() || readOnly || busy) return;
    setBusy(true); setError('');
    try {
      await api(`tasks-v2/${initial.id}/subtasks`, jsonRequest('POST', { title: subtaskInput.trim() }));
      setSubtaskInput('');
      await refreshDetail();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function toggleSubtask(sub) {
    if (readOnly || busy) return;
    setBusy(true); setError('');
    try {
      await api(`tasks-v2/${initial.id}/subtasks/${sub.id}`, jsonRequest('PATCH', { is_completed: !sub.is_completed, version: sub.version }));
      await refreshDetail();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function removeSubtask(subId) {
    if (readOnly || busy) return;
    setBusy(true); setError('');
    try {
      await api(`tasks-v2/${initial.id}/subtasks/${subId}`, { method: 'DELETE' });
      await refreshDetail();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function createDependency() {
    if (!depSelect || readOnly || busy) return;
    setBusy(true); setError('');
    try {
      await api(`tasks-v2/${initial.id}/dependencies`, jsonRequest('POST', { depends_on_task_id: depSelect }));
      setDepSelect('');
      await refreshDetail();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function removeDependency(depTaskId) {
    if (readOnly || busy) return;
    setBusy(true); setError('');
    try {
      await api(`tasks-v2/${initial.id}/dependencies/${depTaskId}`, { method: 'DELETE' });
      await refreshDetail();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function addManualTime(e) {
    e.preventDefault();
    if (readOnly || busy) return;
    setBusy(true); setError('');
    try {
      await api(`tasks-v2/${initial.id}/time-entries`, jsonRequest('POST', {
        duration_minutes: Math.max(1, Number(manualMinutes) || 15),
        notes: manualNotes.trim()
      }));
      setManualNotes('');
      await refreshDetail();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function generateNextRecurrence() {
    if (readOnly || busy) return;
    setBusy(true); setError('');
    try {
      const res = await api(`tasks-v2/${initial.id}/generate-occurrence`, jsonRequest('POST', {}));
      setInfo(res.duplicate
        ? `Occurrence for ${res.due_date} already exists (#${res.id}).`
        : `Created recurring occurrence #${res.id} due ${res.due_date}.`);
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  return (
    <dialog ref={dialogRef} className="md03-dialog" aria-labelledby="md03-dialog-title" onCancel={e => { e.preventDefault(); onClose(); }}>
      <div className="md03-toolbar">
        <h2 id="md03-dialog-title">{isNew ? 'Create Task' : `Task #${initial.id}: ${form.title}`}</h2>
        <Button variant="secondary" onClick={onClose}>Close</Button>
      </div>

      {error && <p className="feedback error" role="alert">{error}</p>}
      {info && <p className="feedback notice" role="status">{info}</p>}

      <form onSubmit={saveTask} style={{ marginTop: 12 }}>
        <fieldset disabled={readOnly || busy} style={{ border: 0, padding: 0, margin: 0 }}>
          <div className="md03-dialog-grid">
            <label className="md03-field">
              Title
              <input required maxLength={255} value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
            </label>
            <label className="md03-field">
              Category
              <input maxLength={64} placeholder="e.g. Engineering, CRM, Ops" value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))} />
            </label>
            <label className="md03-field">
              Status
              <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))}>
                {STAGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label className="md03-field">
              Priority
              <select value={form.priority} onChange={e => setForm(f => ({ ...f, priority: e.target.value }))}>
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
              </select>
            </label>
            <label className="md03-field">
              Linked Portfolio Project
              <select value={form.project_id} onChange={e => setForm(f => ({ ...f, project_id: e.target.value }))}>
                <option value="">None</option>
                {targets.projects.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
            </label>
            <label className="md03-field">
              Linked Sales Lead
              <select value={form.lead_id} onChange={e => setForm(f => ({ ...f, lead_id: e.target.value }))}>
                <option value="">None</option>
                {targets.leads.map(l => <option key={l.id} value={l.id}>{l.title} ({l.stage})</option>)}
              </select>
            </label>
            <label className="md03-field">
              Project label (custom)
              <input maxLength={255} value={form.project_name} onChange={e => setForm(f => ({ ...f, project_name: e.target.value }))} />
            </label>
            <label className="md03-field">
              Tags (comma separated)
              <input placeholder="backend, urgent, phase5" value={form.tagsText} onChange={e => setForm(f => ({ ...f, tagsText: e.target.value }))} />
            </label>
            <label className="md03-field">
              Start date
              <input type="date" value={form.start_date} onChange={e => setForm(f => ({ ...f, start_date: e.target.value }))} />
            </label>
            <label className="md03-field">
              Due date
              <input type="date" value={form.due_date} onChange={e => setForm(f => ({ ...f, due_date: e.target.value }))} />
            </label>
            <label className="md03-field">
              Estimated effort (minutes)
              <input type="number" min={0} max={100000} value={form.estimated_minutes} onChange={e => setForm(f => ({ ...f, estimated_minutes: e.target.value }))} />
            </label>
            <label className="md03-field">
              Recurrence
              <select value={form.recurrence_frequency} onChange={e => setForm(f => ({ ...f, recurrence_frequency: e.target.value }))}>
                <option value="">Not recurring</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
              </select>
            </label>
            {form.recurrence_frequency && (
              <>
                <label className="md03-field">
                  Repeat every (interval)
                  <input type="number" min={1} max={30} value={form.recurrence_interval} onChange={e => setForm(f => ({ ...f, recurrence_interval: e.target.value }))} />
                </label>
                <label className="md03-field">
                  Recurrence end date
                  <input type="date" value={form.recurrence_end} onChange={e => setForm(f => ({ ...f, recurrence_end: e.target.value }))} />
                </label>
              </>
            )}
          </div>
          <label className="md03-field" style={{ marginTop: 10 }}>
            Description
            <textarea maxLength={10000} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
          </label>
        </fieldset>

        <div className="md03-toolbar" style={{ marginTop: 12 }}>
          <div style={{ display: 'flex', gap: 8 }}>
            {!isNew && <Button variant="danger" disabled={readOnly || busy} onClick={deleteTask}>Delete task</Button>}
            {!isNew && form.recurrence_frequency && (
              <Button variant="secondary" disabled={readOnly || busy} onClick={generateNextRecurrence}>Generate Next Occurrence</Button>
            )}
          </div>
          <Button type="submit" variant="primary" disabled={readOnly || busy}>{busy ? 'Saving…' : 'Save task'}</Button>
        </div>
      </form>

      {!isNew && detail && (
        <div className="md03-subgrid">
          <section className="md03-subbox">
            <h3>Subtasks ({detail.subtasks.filter(s => s.is_completed).length}/{detail.subtasks.length})</h3>
            <form onSubmit={createSubtask} style={{ display: 'flex', gap: 6 }}>
              <input
                aria-label="New subtask title"
                placeholder="Add subtask..."
                value={subtaskInput}
                onChange={e => setSubtaskInput(e.target.value)}
                disabled={readOnly || busy}
                style={{ flex: 1, minHeight: 36, padding: '4px 8px', borderRadius: 8, border: '1px solid var(--su-line)' }}
              />
              <Button type="submit" variant="secondary" disabled={readOnly || busy || !subtaskInput.trim()}>Add</Button>
            </form>
            {detail.subtasks.map(sub => (
              <div key={sub.id} className="md03-toolbar">
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}>
                  <input type="checkbox" checked={sub.is_completed} disabled={readOnly || busy} onChange={() => toggleSubtask(sub)} />
                  <span style={{ textDecoration: sub.is_completed ? 'line-through' : 'none' }}>{sub.title}</span>
                </label>
                {!readOnly && <Button variant="secondary" disabled={busy} onClick={() => removeSubtask(sub.id)}>Remove</Button>}
              </div>
            ))}
          </section>

          <section className="md03-subbox">
            <h3>Dependencies</h3>
            <div style={{ display: 'flex', gap: 6 }}>
              <select
                aria-label="Depends on task"
                value={depSelect}
                onChange={e => setDepSelect(e.target.value)}
                disabled={readOnly || busy}
                style={{ flex: 1, minHeight: 36, padding: '4px 8px', borderRadius: 8, border: '1px solid var(--su-line)' }}
              >
                <option value="">Select blocking task...</option>
                {targets.tasks.filter(t => t.id !== initial.id).map(t => (
                  <option key={t.id} value={t.id}>#{t.id} {t.title} ({t.status})</option>
                ))}
              </select>
              <Button variant="secondary" disabled={readOnly || busy || !depSelect} onClick={createDependency}>Link</Button>
            </div>
            {detail.dependencies.map(d => (
              <div key={d.depends_on_task_id} className="md03-toolbar">
                <span>Depends on #{d.depends_on_task_id} {d.title} ({d.status})</span>
                {!readOnly && <Button variant="secondary" disabled={busy} onClick={() => removeDependency(d.depends_on_task_id)}>Unlink</Button>}
              </div>
            ))}
            {detail.dependents.length > 0 && (
              <small className="su-muted">Blocking downstream: {detail.dependents.map(d => d.title).join(', ')}</small>
            )}
          </section>

          <section className="md03-subbox">
            <h3>Time Tracking (Total {formatDuration(detail.data.tracked_seconds)})</h3>
            <form onSubmit={addManualTime} style={{ display: 'grid', gap: 6 }}>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  aria-label="Manual minutes"
                  value={manualMinutes}
                  onChange={e => setManualMinutes(e.target.value)}
                  disabled={readOnly || busy}
                  style={{ width: 90, minHeight: 36, padding: '4px 8px', borderRadius: 8, border: '1px solid var(--su-line)' }}
                />
                <input
                  placeholder="Work notes..."
                  aria-label="Time entry notes"
                  value={manualNotes}
                  onChange={e => setManualNotes(e.target.value)}
                  disabled={readOnly || busy}
                  style={{ flex: 1, minHeight: 36, padding: '4px 8px', borderRadius: 8, border: '1px solid var(--su-line)' }}
                />
                <Button type="submit" variant="secondary" disabled={readOnly || busy}>Log min</Button>
              </div>
            </form>
            {detail.time_entries.map(te => (
              <div key={te.id} className="md03-toolbar">
                <span>{te.is_running ? 'Running timer' : `${te.entry_type}: ${formatDuration(te.duration_seconds)}`}{te.notes ? ` · ${te.notes}` : ''}</span>
              </div>
            ))}
          </section>
        </div>
      )}
    </dialog>
  );
}
