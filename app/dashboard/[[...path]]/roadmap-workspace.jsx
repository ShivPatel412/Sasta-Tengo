'use client';
import { useEffect, useState, useCallback } from 'react';
import { adminApi as api, jsonRequest } from '../../../lib/dashboard-client.mjs';
import './ideas-workspace.css';

const CATEGORIES = ['career', 'business', 'financial', 'learning', 'personal'];
const TIMEFRAMES = ['daily', 'weekly', 'monthly', 'quarterly', 'annual'];

export default function RoadmapWorkspace({ refresh, readOnly }) {
  const [overview, setOverview] = useState(null);
  const [data, setData] = useState({ goals: [], learning: [], skills: [], habits: [], journal: [], available_links: { tasks: [], workspaces: [], jobs: [], business_goals: [] } });
  const [tab, setTab] = useState('goals'); // goals | learning | skills | habits | journal
  const [filters, setFilters] = useState({ category: 'all', timeframe: 'all', status: 'all' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [goalForm, setGoalForm] = useState({ title: '', category: 'career', timeframe: 'quarterly', target_date: '', remind_at: '', description: '', linked_task_id: '', linked_workspace_id: '', linked_job_id: '', linked_business_goal_id: '' });
  const [msForms, setMsForms] = useState({});
  const [learnForm, setLearnForm] = useState({ item_type: 'course', title: '', provider_or_url: '', status: 'in_progress', progress_percent: 25, notes: '' });
  const [skillForm, setSkillForm] = useState({ skill_name: '', category: '', current_level: 3, target_level: 7, learning_activities: '', linked_workspace_id: '' });
  const [habitForm, setHabitForm] = useState({ title: '', schedule_type: 'daily', target_per_week: 5 });
  const [journalForm, setJournalForm] = useState({ entry_date: '2026-12-09', title: '', reflection: '', mood_or_focus: 'focused' });

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const qs = new URLSearchParams(filters);
      const [ov, list] = await Promise.all([api('roadmap/overview'), api(`roadmap?${qs.toString()}`)]);
      setOverview(ov);
      setData(list);
    } catch (e) {
      setError(e.message);
    }
  }, [filters]);

  useEffect(() => { loadAll(); }, [loadAll, refresh]);

  async function postJson(path, payload, resetFn, msg) {
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(path, jsonRequest('POST', payload));
      if (resetFn) resetFn();
      setNotice(msg);
      await loadAll();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleMs(goalId, ms) {
    if (readOnly) return;
    setBusy(true); setError('');
    try {
      await api(`roadmap/${goalId}/milestones/${ms.id}`, jsonRequest('PUT', { is_completed: !ms.is_completed, version: ms.version }));
      await loadAll();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function syncReminders() {
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api('roadmap/reminders-sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      setNotice(`Checked ${res.checked_due_goals} due goal(s); queued ${res.notifications_recorded} internal notification(s).`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const m = overview?.metrics;
  const links = data.available_links || { tasks: [], workspaces: [], jobs: [], business_goals: [] };

  return (
    <section className="md10-wrap" aria-label="Personal Roadmap workspace">
      {error && <p className="feedback error" role="alert">{error}</p>}
      {notice && <p className="feedback notice" role="status">{notice}</p>}

      {m && (
        <div className="md10-metrics" aria-label="Roadmap metrics">
          <div className="md10-metric"><span>Active Goals</span><strong>{m.active_goals} / {m.total_goals}</strong></div>
          <div className="md10-metric"><span>Avg Goal Progress</span><strong>{m.avg_goal_progress_percent}%</strong></div>
          <div className="md10-metric"><span>Milestones Done</span><strong>{m.completed_milestones} / {m.total_milestones}</strong></div>
          <div className="md10-metric"><span>Learning Progress</span><strong>{m.avg_learning_progress_percent}%</strong></div>
          <div className="md10-metric"><span>Skills Tracked</span><strong>{m.skills_tracked}</strong></div>
          <div className="md10-metric"><span>7d Habit Checkins</span><strong>{m.habit_checkins_7d}</strong></div>
        </div>
      )}

      <div className="md10-toolbar">
        <div className="md10-tabs" role="tablist" aria-label="Roadmap views">
          {[
            ['goals', `Goals (${data.goals.length})`],
            ['learning', `Learning (${data.learning.length})`],
            ['skills', `Skills (${data.skills.length})`],
            ['habits', `Habits (${data.habits.length})`],
            ['journal', `Journal (${data.journal.length})`]
          ].map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'button primary' : 'button secondary'} onClick={() => setTab(k)}>{l}</button>
          ))}
        </div>
        <button type="button" className="button secondary" disabled={readOnly || busy} onClick={syncReminders}>Sync Due Reminders</button>
      </div>

      {tab === 'goals' && (
        <div className="md10-list">
          <div className="md10-filters">
            <select aria-label="Filter category" value={filters.category} onChange={e => setFilters({ ...filters, category: e.target.value })}>
              <option value="all">All categories</option>
              {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
            <select aria-label="Filter timeframe" value={filters.timeframe} onChange={e => setFilters({ ...filters, timeframe: e.target.value })}>
              <option value="all">All timeframes</option>
              {TIMEFRAMES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>

          <form className="md10-panel" onSubmit={e => {
            e.preventDefault();
            postJson('roadmap', {
              ...goalForm,
              target_date: goalForm.target_date || null,
              remind_at: goalForm.remind_at || null,
              linked_task_id: goalForm.linked_task_id || null,
              linked_workspace_id: goalForm.linked_workspace_id || null,
              linked_job_id: goalForm.linked_job_id || null,
              linked_business_goal_id: goalForm.linked_business_goal_id || null
            }, () => setGoalForm({ title: '', category: 'career', timeframe: 'quarterly', target_date: '', remind_at: '', description: '', linked_task_id: '', linked_workspace_id: '', linked_job_id: '', linked_business_goal_id: '' }), 'Goal added.');
          }}>
            <h3>Create Personal Goal</h3>
            <div className="md10-grid-2">
              <div className="md10-field"><label htmlFor="rm-gtitle">Title</label><input id="rm-gtitle" required value={goalForm.title} onChange={e => setGoalForm({ ...goalForm, title: e.target.value })} /></div>
              <div className="md10-field">
                <label htmlFor="rm-gcat">Category</label>
                <select id="rm-gcat" value={goalForm.category} onChange={e => setGoalForm({ ...goalForm, category: e.target.value })}>
                  {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div className="md10-field">
                <label htmlFor="rm-gtf">Timeframe</label>
                <select id="rm-gtf" value={goalForm.timeframe} onChange={e => setGoalForm({ ...goalForm, timeframe: e.target.value })}>
                  {TIMEFRAMES.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <div className="md10-field"><label htmlFor="rm-grem">Remind At</label><input id="rm-grem" type="date" value={goalForm.remind_at} onChange={e => setGoalForm({ ...goalForm, remind_at: e.target.value })} /></div>
              <div className="md10-field">
                <label htmlFor="rm-task">Linked Task (MD-03)</label>
                <select id="rm-task" value={goalForm.linked_task_id} onChange={e => setGoalForm({ ...goalForm, linked_task_id: e.target.value })}>
                  <option value="">None</option>
                  {links.tasks.map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
                </select>
              </div>
              <div className="md10-field">
                <label htmlFor="rm-ws">Linked Project (MD-04)</label>
                <select id="rm-ws" value={goalForm.linked_workspace_id} onChange={e => setGoalForm({ ...goalForm, linked_workspace_id: e.target.value })}>
                  <option value="">None</option>
                  {links.workspaces.map(w => <option key={w.id} value={w.id}>{w.title}</option>)}
                </select>
              </div>
              <div className="md10-field">
                <label htmlFor="rm-job">Linked Job Opportunity (MD-08)</label>
                <select id="rm-job" value={goalForm.linked_job_id} onChange={e => setGoalForm({ ...goalForm, linked_job_id: e.target.value })}>
                  <option value="">None</option>
                  {links.jobs.map(j => <option key={j.id} value={j.id}>{j.title}</option>)}
                </select>
              </div>
              <div className="md10-field">
                <label htmlFor="rm-bg">Linked Business Goal (MD-13)</label>
                <select id="rm-bg" value={goalForm.linked_business_goal_id} onChange={e => setGoalForm({ ...goalForm, linked_business_goal_id: e.target.value })}>
                  <option value="">None</option>
                  {links.business_goals.map(b => <option key={b.id} value={b.id}>{b.title}</option>)}
                </select>
              </div>
            </div>
            <button type="submit" className="button primary" disabled={readOnly || busy}>Save Goal</button>
          </form>

          {data.goals.map(g => (
            <div key={g.id} className="md10-panel">
              <div className="md10-toolbar">
                <strong>{g.title}</strong>
                <div className="md10-badges">
                  <span className="md10-badge accent">{g.category} · {g.timeframe}</span>
                  <span className="md10-badge">{g.progress_percent}%</span>
                </div>
              </div>
              {g.milestones.map(ms => (
                <div key={ms.id} className="md10-toolbar">
                  <label>
                    <input type="checkbox" checked={ms.is_completed} disabled={readOnly || busy} onChange={() => toggleMs(g.id, ms)} />
                    {' '}{ms.title}
                  </label>
                </div>
              ))}
              <form className="md10-toolbar" onSubmit={e => {
                e.preventDefault();
                const title = msForms[g.id] || '';
                if (!title.trim()) return;
                postJson(`roadmap/${g.id}/milestones`, { title }, () => setMsForms({ ...msForms, [g.id]: '' }), 'Milestone added.');
              }}>
                <input aria-label={`New milestone for ${g.title}`} placeholder="Add measurable milestone..." value={msForms[g.id] || ''} onChange={e => setMsForms({ ...msForms, [g.id]: e.target.value })} />
                <button type="submit" className="button secondary" disabled={readOnly || busy}>Add Milestone</button>
              </form>
            </div>
          ))}
        </div>
      )}

      {tab === 'learning' && (
        <div className="md10-list">
          <form className="md10-panel" onSubmit={e => { e.preventDefault(); postJson('roadmap/learning', { ...learnForm, progress_percent: Number(learnForm.progress_percent) }, () => setLearnForm({ item_type: 'course', title: '', provider_or_url: '', status: 'in_progress', progress_percent: 25, notes: '' }), 'Learning item added.'); }}>
            <h3>Add Learning Item</h3>
            <div className="md10-grid-2">
              <div className="md10-field"><label htmlFor="lr-title">Title</label><input id="lr-title" required value={learnForm.title} onChange={e => setLearnForm({ ...learnForm, title: e.target.value })} /></div>
              <div className="md10-field"><label htmlFor="lr-pct">Progress (%)</label><input id="lr-pct" type="number" min="0" max="100" value={learnForm.progress_percent} onChange={e => setLearnForm({ ...learnForm, progress_percent: Number(e.target.value) })} /></div>
            </div>
            <button type="submit" className="button primary" disabled={readOnly || busy}>Save Learning Item</button>
          </form>
          {data.learning.map(l => <div key={l.id} className="md10-subitem"><strong>{l.title}</strong><small>{l.item_type} · {l.status} · {l.progress_percent}%</small></div>)}
        </div>
      )}

      {tab === 'skills' && (
        <div className="md10-list">
          <form className="md10-panel" onSubmit={e => { e.preventDefault(); postJson('roadmap/skills', { ...skillForm, current_level: Number(skillForm.current_level), target_level: Number(skillForm.target_level), linked_workspace_id: skillForm.linked_workspace_id || null }, () => setSkillForm({ skill_name: '', category: '', current_level: 3, target_level: 7, learning_activities: '', linked_workspace_id: '' }), 'Skill recorded.'); }}>
            <h3>Track Skill Progression</h3>
            <div className="md10-grid-2">
              <div className="md10-field"><label htmlFor="sk-name">Skill Name</label><input id="sk-name" required value={skillForm.skill_name} onChange={e => setSkillForm({ ...skillForm, skill_name: e.target.value })} /></div>
              <div className="md10-field"><label htmlFor="sk-cur">Current Level (1-10)</label><input id="sk-cur" type="number" min="1" max="10" value={skillForm.current_level} onChange={e => setSkillForm({ ...skillForm, current_level: Number(e.target.value) })} /></div>
              <div className="md10-field"><label htmlFor="sk-tgt">Target Level (1-10)</label><input id="sk-tgt" type="number" min="1" max="10" value={skillForm.target_level} onChange={e => setSkillForm({ ...skillForm, target_level: Number(e.target.value) })} /></div>
              <div className="md10-field">
                <label htmlFor="sk-ws">Practical Project Evidence (MD-04)</label>
                <select id="sk-ws" value={skillForm.linked_workspace_id} onChange={e => setSkillForm({ ...skillForm, linked_workspace_id: e.target.value })}>
                  <option value="">None</option>
                  {links.workspaces.map(w => <option key={w.id} value={w.id}>{w.title}</option>)}
                </select>
              </div>
            </div>
            <button type="submit" className="button primary" disabled={readOnly || busy}>Save Skill</button>
          </form>
          {data.skills.map(s => <div key={s.id} className="md10-subitem"><strong>{s.skill_name}</strong><small>Level {s.current_level} / {s.target_level}</small></div>)}
        </div>
      )}

      {tab === 'habits' && (
        <div className="md10-list">
          <form className="md10-panel" onSubmit={e => { e.preventDefault(); postJson('roadmap/habits', habitForm, () => setHabitForm({ title: '', schedule_type: 'daily', target_per_week: 5 }), 'Habit created.'); }}>
            <h3>Add Habit Schedule</h3>
            <div className="md10-grid-2">
              <div className="md10-field"><label htmlFor="hb-title">Habit</label><input id="hb-title" required value={habitForm.title} onChange={e => setHabitForm({ ...habitForm, title: e.target.value })} /></div>
              <div className="md10-field"><label htmlFor="hb-tgt">Target / Week</label><input id="hb-tgt" type="number" min="1" max="14" value={habitForm.target_per_week} onChange={e => setHabitForm({ ...habitForm, target_per_week: Number(e.target.value) })} /></div>
            </div>
            <button type="submit" className="button primary" disabled={readOnly || busy}>Save Habit</button>
          </form>
          {data.habits.map(h => (
            <div key={h.id} className="md10-subitem">
              <div className="md10-toolbar">
                <strong>{h.title} ({h.schedule_type} · {h.checkins.length} logged)</strong>
                <button type="button" className="button secondary" disabled={readOnly || busy} onClick={() => postJson(`roadmap/habits/${h.id}/checkin`, { completed_date: new Date().toISOString().slice(0, 10), notes: 'Checked in' }, null, 'Habit completed for today.')}>Log Today</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'journal' && (
        <div className="md10-list">
          <form className="md10-panel" onSubmit={e => { e.preventDefault(); postJson('roadmap/journal', journalForm, () => setJournalForm({ entry_date: '2026-12-09', title: '', reflection: '', mood_or_focus: 'focused' }), 'Reflection recorded.'); }}>
            <h3>Private Progress Journal</h3>
            <div className="md10-grid-2">
              <div className="md10-field"><label htmlFor="jn-title">Title</label><input id="jn-title" required value={journalForm.title} onChange={e => setJournalForm({ ...journalForm, title: e.target.value })} /></div>
              <div className="md10-field"><label htmlFor="jn-date">Date</label><input id="jn-date" type="date" required value={journalForm.entry_date} onChange={e => setJournalForm({ ...journalForm, entry_date: e.target.value })} /></div>
            </div>
            <div className="md10-field"><label htmlFor="jn-ref">Reflection</label><textarea id="jn-ref" rows={3} required value={journalForm.reflection} onChange={e => setJournalForm({ ...journalForm, reflection: e.target.value })} /></div>
            <button type="submit" className="button primary" disabled={readOnly || busy}>Save Reflection</button>
          </form>
          {data.journal.map(j => <div key={j.id} className="md10-subitem"><strong>{j.title} ({j.entry_date})</strong><p>{j.reflection}</p></div>)}
        </div>
      )}
    </section>
  );
}
