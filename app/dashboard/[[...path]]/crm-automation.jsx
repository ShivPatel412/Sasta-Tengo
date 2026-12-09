'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { adminApi, jsonRequest } from '../../../lib/dashboard-client.mjs';
import { dateLabel } from '../../../lib/dashboard.mjs';
import { DesignSurface, Card, Button, Field, State, Status } from '../ui/primitives';
import './crm-automation.css';

function localDatetimeToIso(localValue) {
  if (!localValue) return null;
  const approx = new Date(`${localValue}:00Z`);
  if (Number.isNaN(approx.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', timeZoneName: 'shortOffset' }).formatToParts(approx);
  const gmt = parts.find(p => p.type === 'timeZoneName')?.value || 'GMT+05:30';
  const match = gmt.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/);
  const offset = match ? `${match[1]}${match[2].padStart(2, '0')}:${(match[3] || '00').padStart(2, '0')}` : '+05:30';
  return `${localValue}:00${offset}`;
}

export function CrmRemindersPanel({ refresh, readOnly }) {
  const [status, setStatus] = useState('pending');
  const [search, setSearch] = useState('');
  const [summary, setSummary] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);

  const [entityType, setEntityType] = useState('lead');
  const [entitySearch, setEntitySearch] = useState('');
  const [entityChoices, setEntityChoices] = useState([]);
  const [entityId, setEntityId] = useState('');
  const [title, setTitle] = useState('');
  const [dueLocal, setDueLocal] = useState('');
  const [priority, setPriority] = useState('normal');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    const c = new AbortController();
    adminApi('crm-reminders/summary', { signal: c.signal })
      .then(res => { if (!c.signal.aborted) setSummary(res); })
      .catch(() => {});
    return () => c.abort();
  }, [refresh, revision]);

  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    setError('');
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ status, search });
        const res = await adminApi(`crm-reminders?${params}`, { signal: c.signal });
        if (!c.signal.aborted) setData(res);
      } catch (e) {
        if (!c.signal.aborted) setError(e.message);
      } finally {
        if (!c.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => { clearTimeout(t); c.abort(); };
  }, [status, search, refresh, revision]);

  useEffect(() => {
    const c = new AbortController();
    const t = setTimeout(async () => {
      try {
        const scope = entityType === 'lead' ? 'leads' : entityType === 'contact' ? 'contacts' : 'appointments';
        const res = await adminApi(`crm-search?scope=${scope}&limit=15&search=${encodeURIComponent(entitySearch.trim())}`, { signal: c.signal });
        if (!c.signal.aborted) setEntityChoices(res.data || []);
      } catch {
        if (!c.signal.aborted) setEntityChoices([]);
      }
    }, 200);
    return () => { clearTimeout(t); c.abort(); };
  }, [entityType, entitySearch]);

  async function create(e) {
    e.preventDefault();
    if (busy || readOnly) return;
    setBusy(true);
    setError('');
    try {
      const iso = localDatetimeToIso(dueLocal);
      if (!iso) throw new Error('Choose a valid due date and time.');
      await adminApi('crm-reminders', jsonRequest('POST', {
        entity_type: entityType,
        entity_id: entityId.trim(),
        title: title.trim(),
        notes: notes.trim() || null,
        priority,
        due_at: iso
      }));
      setTitle('');
      setNotes('');
      setDueLocal('');
      setRevision(v => v + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function toggleStatus(row, nextStatus) {
    if (busy || readOnly) return;
    setBusy(true);
    setError('');
    try {
      await adminApi(`crm-reminders/${row.id}`, jsonRequest('PATCH', {
        status: nextStatus,
        version: Number(row.version)
      }));
      setRevision(v => v + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <DesignSurface>
      <Card title="Follow-up reminders" description="Track due follow-ups across sales leads, contacts, and appointments.">
        <div className="crm-auto-metrics">
          {[
            ['Pending', summary?.pending],
            ['Overdue', summary?.overdue],
            ['Due today (UTC)', summary?.due_today],
            ['Completed', summary?.completed]
          ].map(([lbl, val]) => (
            <div className={`crm-auto-metric ${lbl === 'Overdue' && Number(val) > 0 ? 'is-overdue' : ''}`} key={lbl}>
              <span>{lbl}</span>
              <strong>{val ?? '—'}</strong>
            </div>
          ))}
        </div>

        <form className="crm-reminder-create" onSubmit={create}>
          <label className="sales-field">
            <span>Record type</span>
            <select value={entityType} onChange={e => { setEntityType(e.target.value); setEntityId(''); }}>
              <option value="lead">Sales lead</option>
              <option value="contact">Contact</option>
              <option value="appointment">Appointment</option>
            </select>
          </label>
          <Field
            label="Search target record"
            value={entitySearch}
            onChange={e => setEntitySearch(e.target.value)}
            placeholder="Filter records by name or title"
          />
          <label className="sales-field">
            <span>Select target</span>
            <select required value={entityId} onChange={e => setEntityId(e.target.value)}>
              <option value="">Choose {entityType}…</option>
              {entityChoices.map(item => (
                <option key={item.entity_id} value={item.entity_id}>
                  {item.title} ({item.stage_or_status})
                </option>
              ))}
            </select>
          </label>
          <Field label="Reminder title" required maxLength={255} value={title} onChange={e => setTitle(e.target.value)} placeholder="Send proposal follow-up" />
          <Field label="Due date & time (IST)" type="datetime-local" required value={dueLocal} onChange={e => setDueLocal(e.target.value)} />
          <label className="sales-field">
            <span>Priority</span>
            <select value={priority} onChange={e => setPriority(e.target.value)}>
              {['low', 'normal', 'high'].map(p => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <Field label="Notes (optional)" maxLength={2000} value={notes} onChange={e => setNotes(e.target.value)} />
          <Button type="submit" variant="primary" disabled={readOnly || busy}>Add reminder</Button>
        </form>

        <div className="crm-auto-toolbar">
          <div className="appt-tabs" role="tablist" aria-label="Reminder status filter">
            {[['pending', 'Pending'], ['overdue', 'Overdue'], ['completed', 'Completed'], ['all', 'All']].map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                role="tab"
                aria-selected={status === val}
                className={`appt-tab ${status === val ? 'is-active' : ''}`}
                onClick={() => setStatus(val)}
              >
                {lbl}
              </button>
            ))}
          </div>
          <Field label="Filter reminders" value={search} onChange={e => setSearch(e.target.value)} placeholder="Title or target name" />
        </div>

        {error && <State kind="error">{error}</State>}
        {loading ? <State kind="loading">Loading reminders…</State> : !data?.data?.length ? (
          <State>No reminders in this view.</State>
        ) : (
          <div className="su-table-wrap" role="region" aria-label="Follow-up reminders" tabIndex={0}>
            <table className="su-table">
              <caption>Follow-up reminders</caption>
              <thead>
                <tr>
                  <th scope="col">Reminder</th>
                  <th scope="col">Target</th>
                  <th scope="col">Due</th>
                  <th scope="col">State</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.data.map(row => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.title}</strong>
                      {row.notes && <small className="sales-category">{row.notes}</small>}
                    </td>
                    <td>
                      <span>{row.entity_label}</span>
                      <small className="sales-category">{row.entity_type}</small>
                    </td>
                    <td>
                      <strong>{dateLabel(row.due_at, true)}</strong>
                      {row.overdue && <Status tone="danger">Overdue</Status>}
                    </td>
                    <td>
                      <Status tone={row.status === 'completed' ? 'success' : row.overdue ? 'danger' : 'warning'}>
                        {row.status}
                      </Status>
                    </td>
                    <td>
                      <div className="sales-row-actions">
                        {row.status !== 'completed' ? (
                          <Button disabled={readOnly || busy} onClick={() => toggleStatus(row, 'completed')}>Complete</Button>
                        ) : (
                          <Button disabled={readOnly || busy} onClick={() => toggleStatus(row, 'pending')}>Reopen</Button>
                        )}
                        {row.status === 'pending' && (
                          <Button disabled={readOnly || busy} onClick={() => toggleStatus(row, 'cancelled')}>Dismiss</Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </DesignSurface>
  );
}

export function CrmAdvancedSearchPanel({ refresh }) {
  const [scope, setScope] = useState('all');
  const [search, setSearch] = useState('');
  const [stage, setStage] = useState('');
  const [priority, setPriority] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sortBy, setSortBy] = useState('updated_at');
  const [sortDir, setSortDir] = useState('desc');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    setError('');
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ scope, search, stage, priority, from, to, sortBy, sortDir });
        const res = await adminApi(`crm-search?${params}`, { signal: c.signal });
        if (!c.signal.aborted) setData(res);
      } catch (e) {
        if (!c.signal.aborted) setError(e.message);
      } finally {
        if (!c.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => { clearTimeout(t); c.abort(); };
  }, [scope, search, stage, priority, from, to, sortBy, sortDir, refresh]);

  const entityHref = row => {
    if (row.entity_type === 'contact') return `/dashboard/contacts/${row.entity_id}`;
    if (row.entity_type === 'appointment') return `/dashboard/appointments/${row.entity_id}`;
    if (row.entity_type === 'submission') return `/dashboard/${row.entity_id.replace(':', '/')}`;
    return '/dashboard/crm';
  };

  return (
    <DesignSurface>
      <Card title="Advanced CRM search" description="Search, filter, and sort across leads, contacts, appointments, and submissions.">
        <div className="crm-search-grid">
          <Field label="Query" value={search} maxLength={120} onChange={e => setSearch(e.target.value)} placeholder="Name, email, phone, title, ID…" />
          <label className="sales-field">
            <span>Scope</span>
            <select value={scope} onChange={e => setScope(e.target.value)}>
              <option value="all">All CRM records</option>
              <option value="leads">Sales leads</option>
              <option value="contacts">Contacts</option>
              <option value="appointments">Appointments</option>
              <option value="submissions">Submissions</option>
            </select>
          </label>
          <label className="sales-field">
            <span>Lead stage</span>
            <select value={stage} onChange={e => setStage(e.target.value)}>
              <option value="">Any stage</option>
              {['new', 'contacted', 'qualified', 'proposal_sent', 'negotiation', 'won', 'lost', 'on_hold'].map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="sales-field">
            <span>Priority</span>
            <select value={priority} onChange={e => setPriority(e.target.value)}>
              <option value="">Any priority</option>
              {['low', 'normal', 'high', 'urgent'].map(p => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <Field label="From (UTC)" type="date" value={from} onChange={e => setFrom(e.target.value)} />
          <Field label="To (UTC)" type="date" value={to} onChange={e => setTo(e.target.value)} />
          <label className="sales-field">
            <span>Sort by</span>
            <select value={sortBy} onChange={e => setSortBy(e.target.value)}>
              <option value="updated_at">Updated date</option>
              <option value="created_at">Created date</option>
              <option value="title">Name / title</option>
              <option value="value">Estimated value</option>
              <option value="close_date">Close / event date</option>
            </select>
          </label>
          <label className="sales-field">
            <span>Direction</span>
            <select value={sortDir} onChange={e => setSortDir(e.target.value)}>
              <option value="desc">Descending</option>
              <option value="asc">Ascending</option>
            </select>
          </label>
        </div>

        {error && <State kind="error">{error}</State>}
        {loading ? <State kind="loading">Searching CRM…</State> : !data?.data?.length ? (
          <State>No matching CRM records.</State>
        ) : (
          <div className="su-table-wrap" role="region" aria-label="CRM search results" tabIndex={0}>
            <table className="su-table">
              <caption>Search results ({data.count})</caption>
              <thead>
                <tr>
                  <th scope="col">Type</th>
                  <th scope="col">Record</th>
                  <th scope="col">Contact</th>
                  <th scope="col">Stage / status</th>
                  <th scope="col">Value</th>
                  <th scope="col">Updated</th>
                </tr>
              </thead>
              <tbody>
                {data.data.map(row => (
                  <tr key={`${row.entity_type}:${row.entity_id}`}>
                    <td><Status>{row.entity_type}</Status></td>
                    <td>
                      <Link className="sales-detail-link" href={entityHref(row)}>{row.title}</Link>
                      {row.subtitle && <small className="sales-category">{row.subtitle}</small>}
                    </td>
                    <td>
                      <span>{row.contact_name || '—'}</span>
                      {row.contact_email && <small className="sales-category">{row.contact_email}</small>}
                    </td>
                    <td>{row.stage_or_status}</td>
                    <td>{row.numeric_value != null ? `${row.currency || ''} ${row.numeric_value}` : '—'}</td>
                    <td>{dateLabel(row.updated_at, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </DesignSurface>
  );
}

export function CrmNotificationsPanel({ refresh }) {
  const [data, setData] = useState(null);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const c = new AbortController();
    adminApi('crm-notifications', { signal: c.signal })
      .then(res => { if (!c.signal.aborted) setData(res); })
      .catch(e => { if (!c.signal.aborted) setError(e.message); });
    return () => c.abort();
  }, [refresh]);

  async function runPreview(kind) {
    setBusy(true);
    setError('');
    try {
      const res = await adminApi('crm-notifications', jsonRequest('POST', { action: 'preview', kind }));
      setPreview(res);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <DesignSurface>
      <Card title="CRM notifications & email status" description="Inspect mail outbox status and preview synthetic templates safely without dispatching real emails.">
        {error && <State kind="error">{error}</State>}
        {data && (
          <div className="crm-notify-bar">
            <Status tone={data.delivery_enabled ? 'warning' : 'success'}>
              {data.delivery_enabled ? 'Live SMTP delivery enabled' : 'Real email delivery paused (safe mode)'}
            </Status>
            <div className="sales-row-actions">
              <Button disabled={busy} onClick={() => runPreview('contact')}>Preview contact email</Button>
              <Button disabled={busy} onClick={() => runPreview('request')}>Preview appointment email</Button>
              <Link className="sales-detail-link" href="/dashboard/settings">Notification preferences</Link>
            </div>
          </div>
        )}
        {preview && (
          <div className="crm-preview-box" role="region" aria-label="Synthetic notification preview">
            <strong>Dry-run preview ({preview.kind}): {preview.subject}</strong>
            <p>{preview.text}</p>
            <small className="su-muted">sent: {String(preview.sent)} · dry_run: {String(preview.dry_run)}</small>
          </div>
        )}
        {data?.outbox?.length ? (
          <div className="su-table-wrap" role="region" aria-label="Mail outbox queue" tabIndex={0}>
            <table className="su-table">
              <caption>Recent outbox records</caption>
              <thead>
                <tr><th scope="col">ID</th><th scope="col">Kind</th><th scope="col">Record</th><th scope="col">Status</th><th scope="col">Created</th></tr>
              </thead>
              <tbody>
                {data.outbox.map(row => (
                  <tr key={row.id}>
                    <td>#{row.id}</td>
                    <td>{row.kind}</td>
                    <td>#{row.record_id}</td>
                    <td><Status tone={row.status === 'sent' ? 'success' : row.status === 'review_required' ? 'danger' : 'neutral'}>{row.status}</Status></td>
                    <td>{dateLabel(row.created_at, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="su-muted">No queued mail outbox records.</p>
        )}
      </Card>
    </DesignSurface>
  );
}

export function CrmWhatsappPanel({ refresh, readOnly }) {
  const [data, setData] = useState(null);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const c = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await adminApi(`crm-whatsapp?search=${encodeURIComponent(search)}`, { signal: c.signal });
        if (!c.signal.aborted) setData(res);
      } catch (e) {
        if (!c.signal.aborted) setError(e.message);
      }
    }, 200);
    return () => { clearTimeout(t); c.abort(); };
  }, [search, refresh, revision]);

  async function controlInbound(sender, status) {
    if (busy || readOnly) return;
    setBusy(true);
    setError('');
    try {
      await adminApi('crm-whatsapp', jsonRequest('PATCH', { kind: 'inbound', sender, status }));
      setRevision(v => v + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function controlConversation(row, state) {
    if (busy || readOnly) return;
    setBusy(true);
    setError('');
    try {
      await adminApi('crm-whatsapp', jsonRequest('PATCH', { kind: 'conversation', id: row.id, version: Number(row.version), state }));
      setRevision(v => v + 1);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <DesignSurface>
      <Card title="WhatsApp CRM & consent controls" description="Manage opt-out and human takeover states without activating external automation or sending messages.">
        <div className="crm-notify-bar">
          <Status tone="info">
            {data?.automation_enabled ? 'Lead intake flag active · Outbound send disabled in CRM' : 'External WhatsApp automation disabled'}
          </Status>
          <Field label="Search WhatsApp contacts" value={search} onChange={e => setSearch(e.target.value)} placeholder="Name, phone, service" />
        </div>
        {error && <State kind="error">{error}</State>}

        {data?.conversations_available && (
          <div className="crm-wa-section">
            <h3>Website WhatsApp consent records</h3>
            {!data.conversations.length ? <p className="su-muted">No consent conversations recorded.</p> : (
              <div className="su-table-wrap" role="region" aria-label="WhatsApp consent records" tabIndex={0}>
                <table className="su-table">
                  <thead><tr><th scope="col">Phone</th><th scope="col">Source</th><th scope="col">Consent</th><th scope="col">State</th><th scope="col">Controls</th></tr></thead>
                  <tbody>
                    {data.conversations.map(row => (
                      <tr key={row.id}>
                        <td>{row.phone}</td>
                        <td><Link className="sales-detail-link" href={`/dashboard/${row.resource}/${row.record_id}`}>{row.resource} #{row.record_id}</Link></td>
                        <td>{row.consent_version}</td>
                        <td><Status tone={row.state === 'opted_out' ? 'danger' : row.state === 'human_takeover' ? 'warning' : 'neutral'}>{row.state}</Status></td>
                        <td>
                          <div className="sales-row-actions">
                            <Button disabled={readOnly || busy || ['human_takeover', 'opted_out'].includes(row.state)} onClick={() => controlConversation(row, 'human_takeover')}>Take over</Button>
                            <Button variant="danger" disabled={readOnly || busy || row.state === 'opted_out'} onClick={() => controlConversation(row, 'opted_out')}>Opt out</Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {data?.inbound_available && (
          <div className="crm-wa-section">
            <h3>Inbound WhatsApp leads</h3>
            {!data.inbound.length ? <p className="su-muted">No inbound WhatsApp leads recorded.</p> : (
              <div className="su-table-wrap" role="region" aria-label="Inbound WhatsApp leads" tabIndex={0}>
                <table className="su-table">
                  <thead><tr><th scope="col">Sender</th><th scope="col">Service</th><th scope="col">Status</th><th scope="col">Controls</th></tr></thead>
                  <tbody>
                    {data.inbound.map(row => (
                      <tr key={row.sender}>
                        <td><strong>{row.name || row.sender}</strong><small className="sales-category">{row.sender}</small></td>
                        <td>{row.service || 'General enquiry'}</td>
                        <td><Status tone={row.status === 'opted_out' ? 'danger' : row.status === 'human_takeover' ? 'warning' : 'neutral'}>{row.status}</Status></td>
                        <td>
                          <div className="sales-row-actions">
                            <Button disabled={readOnly || busy || ['human_takeover', 'opted_out'].includes(row.status)} onClick={() => controlInbound(row.sender, 'human_takeover')}>Take over</Button>
                            <Button variant="danger" disabled={readOnly || busy || row.status === 'opted_out'} onClick={() => controlInbound(row.sender, 'opted_out')}>Opt out</Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Card>
    </DesignSurface>
  );
}
