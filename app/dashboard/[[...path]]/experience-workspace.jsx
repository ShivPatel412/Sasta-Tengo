'use client';
import { useEffect, useRef, useState } from 'react';
import { adminApi as api, jsonRequest } from '../../../lib/dashboard-client.mjs';
import { dateLabel, safeLink } from '../../../lib/dashboard.mjs';
import { Button, Card, DesignSurface, State, Status } from '../ui/primitives';
import './experience-workspace.css';

const EMPLOYMENT_LABELS = {
  full_time: 'Full-time',
  part_time: 'Part-time',
  contract: 'Contract',
  freelance: 'Freelance',
  internship: 'Internship',
  advisory: 'Advisory',
  founder: 'Founder'
};

const VISIBILITY_LABELS = {
  draft_private: 'Private Draft',
  preview_ready: 'Preview Ready',
  published_intentional: 'Published (Intentional)'
};

function formatTenure(months) {
  const m = Math.max(0, Number(months || 0));
  const y = Math.floor(m / 12);
  const rem = m % 12;
  if (y > 0 && rem > 0) return `${y}y ${rem}m`;
  if (y > 0) return `${y}y`;
  return `${rem}m`;
}

export default function ExperienceWorkspace({ refresh = 0, readOnly = false }) {
  const [tab, setTab] = useState('timeline');
  const [overview, setOverview] = useState(null);
  const [items, setItems] = useState([]);
  const [filters, setFilters] = useState({ search: '', employment_type: 'all', visibility: 'all', skill: '' });
  const [searchInput, setSearchInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [modalExp, setModalExp] = useState(null);

  const reload = () => setRevision(n => n + 1);

  useEffect(() => {
    let active = true;
    const qs = new URLSearchParams(filters);
    setLoading(true);
    setError('');
    Promise.all([
      api('experience-workspace/overview'),
      api(`experience-workspace?${qs.toString()}`)
    ]).then(([ov, list]) => {
      if (!active) return;
      setOverview(ov);
      setItems(list.data || []);
    }).catch(e => {
      if (active) setError(e.message);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [filters, refresh, revision]);

  return (
    <DesignSurface>
      <div className="md05-wrap">
        {overview && (
          <section className="md05-metrics" aria-label="Experience metrics overview">
            <div className="md05-metric"><span>Roles tracked</span><strong>{overview.summary.total_entries}</strong></div>
            <div className="md05-metric"><span>Current / Past</span><strong>{overview.summary.current_roles} / {overview.summary.previous_roles}</strong></div>
            <div className="md05-metric"><span>Cumulative tenure</span><strong>{formatTenure(overview.summary.total_months_tenure)}</strong></div>
            <div className="md05-metric"><span>Distinct skills</span><strong>{overview.summary.distinct_skills_count}</strong></div>
            <div className="md05-metric"><span>Achievements</span><strong>{overview.summary.achievements_count}</strong></div>
            <div className="md05-metric"><span>Certifications</span><strong>{overview.summary.certifications_count}</strong></div>
          </section>
        )}

        <Card title="Career Management, Skills, Achievements & Export" description="Chronological career timeline, structured achievements/certifications/references, portfolio preview controls, and CSV/JSON exports preserving public experience contracts.">
          <div className="md05-toolbar" style={{ marginBottom: 12 }}>
            <div className="md05-tabs" role="tablist">
              {[
                ['timeline', 'Career Timeline'],
                ['skills', 'Skills Directory'],
                ['achievements', 'Achievements & Certifications']
              ].map(([id, label]) => (
                <Button key={id} role="tab" aria-selected={tab === id} variant={tab === id ? 'primary' : 'secondary'} onClick={() => setTab(id)}>
                  {label}
                </Button>
              ))}
            </div>
            <div className="md05-tabs">
              <a className="button secondary" href="/api/admin/experience-workspace/export?format=json">Export JSON</a>
              <a className="button secondary" href="/api/admin/experience-workspace/export?format=csv">Export CSV</a>
              <Button
                variant="primary"
                disabled={readOnly}
                onClick={() => setModalExp({
                  title: '',
                  company: '',
                  location: '',
                  website: '',
                  logo: '',
                  start_date: '',
                  end_date: '',
                  is_current: false,
                  description: '',
                  summary: '',
                  highlights: [],
                  technologies: [],
                  employment_type: 'full_time',
                  responsibilities: [],
                  measurable_achievements: [],
                  certifications: [],
                  supporting_references: [],
                  portfolio_visibility: 'draft_private',
                  preview_notes: '',
                  order: 0
                })}
              >
                New Extended Experience
              </Button>
            </div>
          </div>

          <form
            className="md05-filters"
            onSubmit={e => { e.preventDefault(); setFilters(c => ({ ...c, search: searchInput.trim() })); }}
          >
            <label className="md05-field">
              Search
              <input value={searchInput} onChange={e => setSearchInput(e.target.value)} placeholder="Role, company, location..." />
            </label>
            <label className="md05-field">
              Employment type
              <select value={filters.employment_type} onChange={e => setFilters(c => ({ ...c, employment_type: e.target.value }))}>
                <option value="all">All types</option>
                {Object.entries(EMPLOYMENT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label className="md05-field">
              Portfolio visibility
              <select value={filters.visibility} onChange={e => setFilters(c => ({ ...c, visibility: e.target.value }))}>
                <option value="all">All visibility states</option>
                {Object.entries(VISIBILITY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            {filters.skill && (
              <Button variant="secondary" onClick={() => setFilters(c => ({ ...c, skill: '' }))}>
                Clear skill: {filters.skill} ×
              </Button>
            )}
            <Button type="submit" variant="secondary">Apply</Button>
          </form>

          {error && <p className="feedback error" role="alert" style={{ marginTop: 10 }}>{error}</p>}
          {notice && <p className="feedback notice" role="status" style={{ marginTop: 10 }}>{notice}</p>}

          {loading ? (
            <State kind="loading">Loading career timeline…</State>
          ) : tab === 'timeline' ? (
            items.length === 0 ? (
              <State kind="empty">No experience entries match the filter.</State>
            ) : (
              <div className="md05-timeline" style={{ marginTop: 14 }}>
                {items.map(exp => (
                  <article className="md05-timeline-item" key={exp.id}>
                    <div className="md05-toolbar">
                      <div>
                        <strong>{exp.title}</strong> · {exp.company}
                        {exp.location ? ` (${exp.location})` : ''}
                      </div>
                      <div className="md05-tabs">
                        <Status tone={exp.is_current ? 'success' : 'neutral'}>{exp.is_current ? 'Current' : 'Previous'}</Status>
                        <Status tone="info">{EMPLOYMENT_LABELS[exp.employment_type] || exp.employment_type}</Status>
                        <Status>{VISIBILITY_LABELS[exp.portfolio_visibility] || exp.portfolio_visibility}</Status>
                      </div>
                    </div>
                    <small className="su-muted">
                      {exp.start_date ? dateLabel(exp.start_date) : '—'} — {exp.is_current ? 'Present' : (exp.end_date ? dateLabel(exp.end_date) : '—')} · {formatTenure(exp.tenure_months)}
                    </small>
                    {exp.summary && <p>{exp.summary}</p>}
                    {exp.technologies.length > 0 && (
                      <div className="md05-skills-grid">
                        {exp.technologies.map(s => (
                          <button type="button" key={s} className="md05-skill-chip" onClick={() => setFilters(c => ({ ...c, skill: s }))}>
                            {s}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="md05-toolbar">
                      <small>
                        {exp.measurable_achievements.length} achievements · {exp.certifications.length} certifications · {exp.supporting_references.length} internal refs
                      </small>
                      <Button variant="secondary" onClick={() => setModalExp(exp)}>Edit & Preview</Button>
                    </div>
                  </article>
                ))}
              </div>
            )
          ) : tab === 'skills' ? (
            <div className="md05-skills-grid" style={{ marginTop: 14 }}>
              {(overview?.skills || []).length === 0 ? (
                <State kind="empty">No skills associated yet.</State>
              ) : overview.skills.map(s => (
                <button
                  type="button"
                  key={s.skill}
                  className="md05-skill-chip"
                  onClick={() => { setFilters(c => ({ ...c, skill: s.skill })); setTab('timeline'); }}
                >
                  <strong>{s.skill}</strong>
                  <span>({s.count} {s.count === 1 ? 'role' : 'roles'})</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="md05-timeline" style={{ marginTop: 14 }}>
              {items.map(exp => (
                <article className="md05-timeline-item" key={exp.id}>
                  <strong>{exp.title} @ {exp.company}</strong>
                  {exp.measurable_achievements.length > 0 && (
                    <ul>
                      {exp.measurable_achievements.map((a, idx) => (
                        <li key={idx}><strong>{a.metric}</strong> — {a.outcome}{a.impact_area ? ` (${a.impact_area})` : ''}</li>
                      ))}
                    </ul>
                  )}
                  {exp.certifications.length > 0 && (
                    <ul>
                      {exp.certifications.map((c, idx) => (
                        <li key={idx}>
                          {c.name} ({c.issuer}{c.issued_date ? `, ${c.issued_date}` : ''})
                          {safeLink(c.credential_url) && <> · <a href={c.credential_url} target="_blank" rel="noopener noreferrer">Credential</a></>}
                        </li>
                      ))}
                    </ul>
                  )}
                  {exp.supporting_references.length > 0 && (
                    <small className="su-muted">
                      Private References: {exp.supporting_references.map(r => `${r.name}${r.role ? ` (${r.role})` : ''}`).join(', ')}
                    </small>
                  )}
                </article>
              ))}
            </div>
          )}
        </Card>

        {modalExp && (
          <ExperienceExtendedDialog
            initial={modalExp}
            readOnly={readOnly}
            onClose={() => setModalExp(null)}
            onSaved={msg => {
              setModalExp(null);
              if (msg) setNotice(msg);
              reload();
            }}
          />
        )}
      </div>
    </DesignSurface>
  );
}

function ExperienceExtendedDialog({ initial, readOnly, onClose, onSaved }) {
  const dialogRef = useRef(null);
  const isNew = !initial.id;
  const [form, setForm] = useState(() => ({
    title: initial.title || '',
    company: initial.company || '',
    employment_type: initial.employment_type || 'full_time',
    location: initial.location || '',
    website: initial.website || '',
    logo: initial.logo || '',
    start_date: initial.start_date || '',
    end_date: initial.end_date || '',
    is_current: Boolean(initial.is_current),
    summary: initial.summary || '',
    description: initial.description || '',
    highlightsText: (initial.highlights || []).join('\n'),
    responsibilitiesText: (initial.responsibilities || []).join('\n'),
    techText: (initial.technologies || []).join(', '),
    achievementsText: (initial.measurable_achievements || []).map(a => `${a.metric} | ${a.outcome} | ${a.impact_area || ''}`).join('\n'),
    certsText: (initial.certifications || []).map(c => `${c.name} | ${c.issuer} | ${c.issued_date || ''} | ${c.credential_url || ''}`).join('\n'),
    refsText: (initial.supporting_references || []).map(r => `${r.name} | ${r.role || ''} | ${r.relationship || ''} | ${r.contact_note || ''}`).join('\n'),
    portfolio_visibility: initial.portfolio_visibility || 'draft_private',
    preview_notes: initial.preview_notes || '',
    order: Number(initial.order || 0),
    version: Number(initial.profile_version || 1)
  }));

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const prev = document.activeElement;
    dialogRef.current?.showModal();
    return () => prev?.focus?.();
  }, []);

  async function save(e) {
    e.preventDefault();
    if (readOnly || busy) return;
    setBusy(true); setError('');

    const lines = txt => txt.split('\n').map(s => s.trim()).filter(Boolean);
    const payload = {
      title: form.title,
      company: form.company,
      employment_type: form.employment_type,
      location: form.location || null,
      website: form.website || '',
      logo: form.logo || null,
      start_date: form.start_date,
      end_date: form.is_current ? null : (form.end_date || null),
      is_current: form.is_current,
      summary: form.summary || null,
      description: form.description,
      highlights: lines(form.highlightsText),
      responsibilities: lines(form.responsibilitiesText),
      technologies: form.techText.split(',').map(s => s.trim()).filter(Boolean),
      measurable_achievements: lines(form.achievementsText).map(l => {
        const [metric = '', outcome = '', impact_area = ''] = l.split('|').map(x => x.trim());
        return { metric, outcome: outcome || metric, impact_area };
      }),
      certifications: lines(form.certsText).map(l => {
        const [name = '', issuer = '', issued_date = '', credential_url = ''] = l.split('|').map(x => x.trim());
        return { name, issuer: issuer || 'Issuer', ...(issued_date ? { issued_date } : {}), credential_url };
      }),
      supporting_references: lines(form.refsText).map(l => {
        const [name = '', role = '', relationship = '', contact_note = ''] = l.split('|').map(x => x.trim());
        return { name, role, relationship, contact_note };
      }),
      portfolio_visibility: form.portfolio_visibility,
      preview_notes: form.preview_notes,
      order: Number(form.order || 0)
    };

    try {
      if (isNew) {
        await api('experience-workspace', jsonRequest('POST', payload));
        onSaved(`Created experience "${form.title} at ${form.company}".`);
      } else {
        await api(`experience-workspace/${initial.id}`, jsonRequest('PUT', { ...payload, version: form.version }));
        onSaved(`Updated experience "${form.title}".`);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialogRef} className="md05-dialog" aria-labelledby="md05-dialog-title" onCancel={e => { e.preventDefault(); onClose(); }}>
      <div className="md05-toolbar">
        <h2 id="md05-dialog-title">{isNew ? 'Add Extended Experience' : `Edit Experience #${initial.id}`}</h2>
        <Button variant="secondary" onClick={onClose}>Close</Button>
      </div>
      {error && <p className="feedback error" role="alert">{error}</p>}

      <div className="md05-editor-layout" style={{ marginTop: 12 }}>
        <form onSubmit={save}>
          <fieldset disabled={readOnly || busy} style={{ border: 0, padding: 0, margin: 0 }}>
            <div className="md05-form-grid">
              <label className="md05-field">
                Role / Title
                <input required maxLength={255} value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
              </label>
              <label className="md05-field">
                Company
                <input required maxLength={255} value={form.company} onChange={e => setForm(f => ({ ...f, company: e.target.value }))} />
              </label>
              <label className="md05-field">
                Employment type
                <select value={form.employment_type} onChange={e => setForm(f => ({ ...f, employment_type: e.target.value }))}>
                  {Object.entries(EMPLOYMENT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
              <label className="md05-field">
                Location
                <input maxLength={255} value={form.location} onChange={e => setForm(f => ({ ...f, location: e.target.value }))} />
              </label>
              <label className="md05-field">
                Start date
                <input required type="date" value={form.start_date} onChange={e => setForm(f => ({ ...f, start_date: e.target.value }))} />
              </label>
              <label className="md05-field">
                End date
                <input type="date" disabled={form.is_current} value={form.end_date} onChange={e => setForm(f => ({ ...f, end_date: e.target.value }))} />
              </label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input type="checkbox" checked={form.is_current} onChange={e => setForm(f => ({ ...f, is_current: e.target.checked, end_date: e.target.checked ? '' : f.end_date }))} />
                Current role
              </label>
              <label className="md05-field">
                Portfolio presentation state
                <select value={form.portfolio_visibility} onChange={e => setForm(f => ({ ...f, portfolio_visibility: e.target.value }))}>
                  {Object.entries(VISIBILITY_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </label>
              <label className="md05-field">
                Company website
                <input type="url" maxLength={2048} value={form.website} onChange={e => setForm(f => ({ ...f, website: e.target.value }))} />
              </label>
              <label className="md05-field">
                Skills & technologies (comma separated)
                <input value={form.techText} onChange={e => setForm(f => ({ ...f, techText: e.target.value }))} />
              </label>
            </div>
            <label className="md05-field" style={{ marginTop: 8 }}>
              Role description
              <textarea required maxLength={5000} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} />
            </label>
            <label className="md05-field" style={{ marginTop: 8 }}>
              Responsibilities (one per line)
              <textarea value={form.responsibilitiesText} onChange={e => setForm(f => ({ ...f, responsibilitiesText: e.target.value }))} />
            </label>
            <label className="md05-field" style={{ marginTop: 8 }}>
              Highlights (one per line)
              <textarea value={form.highlightsText} onChange={e => setForm(f => ({ ...f, highlightsText: e.target.value }))} />
            </label>
            <label className="md05-field" style={{ marginTop: 8 }}>
              Measurable achievements (metric | outcome | area)
              <textarea placeholder="40% faster API | Optimized SQL indexes | Backend" value={form.achievementsText} onChange={e => setForm(f => ({ ...f, achievementsText: e.target.value }))} />
            </label>
            <label className="md05-field" style={{ marginTop: 8 }}>
              Certifications (name | issuer | YYYY-MM-DD | https://url)
              <textarea value={form.certsText} onChange={e => setForm(f => ({ ...f, certsText: e.target.value }))} />
            </label>
            <label className="md05-field" style={{ marginTop: 8 }}>
              Private supporting references (name | role | relationship | contact note)
              <textarea value={form.refsText} onChange={e => setForm(f => ({ ...f, refsText: e.target.value }))} />
            </label>
          </fieldset>
          <div className="md05-toolbar" style={{ marginTop: 12 }}>
            <small className="su-muted">Public website records remain safe; production is never modified automatically.</small>
            <Button type="submit" variant="primary" disabled={readOnly || busy}>{busy ? 'Saving…' : 'Save Experience'}</Button>
          </div>
        </form>

        <aside className="md05-preview" aria-label="Portfolio presentation preview">
          <strong>Portfolio Card Preview</strong>
          <Status tone="info">{VISIBILITY_LABELS[form.portfolio_visibility]}</Status>
          <h3>{form.title || 'Role title'}</h3>
          <span>{form.company || 'Company'} · {EMPLOYMENT_LABELS[form.employment_type]}</span>
          <small className="su-muted">
            {form.start_date || 'Start'} — {form.is_current ? 'Present' : (form.end_date || 'End')}
            {form.location ? ` · ${form.location}` : ''}
          </small>
          <p>{form.description || 'Description preview appears here.'}</p>
          <div className="md05-skills-grid">
            {form.techText.split(',').map(s => s.trim()).filter(Boolean).map(s => (
              <span className="md05-skill-chip" key={s}>{s}</span>
            ))}
          </div>
        </aside>
      </div>
    </dialog>
  );
}
