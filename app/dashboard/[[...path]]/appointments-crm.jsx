'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { adminApi, jsonRequest } from '../../../lib/dashboard-client.mjs';
import { safeLink, timestamp } from '../../../lib/dashboard.mjs';
import { DesignSurface, Card, Button, Field, State, Status } from '../ui/primitives';
import './appointments-crm.css';

const timeZones = [
  ['Asia/Kolkata', 'Asia/Kolkata (IST)'],
  ['UTC', 'UTC'],
  ['Asia/Dubai', 'Asia/Dubai (GST)'],
  ['Asia/Singapore', 'Asia/Singapore (SGT)'],
  ['Europe/London', 'Europe/London'],
  ['America/New_York', 'America/New_York']
];

const meetingTypeLabels = {
  video: 'Video call',
  phone: 'Phone call',
  in_person: 'In person',
  discovery: 'Discovery',
  consultation: 'Consultation',
  demo: 'Demo',
  follow_up: 'Follow-up',
  other: 'Other'
};

const statusTone = status =>
  status === 'confirmed' ? 'success' :
  status === 'completed' ? 'info' :
  status === 'cancelled' ? 'danger' :
  'warning';

const tzStorageKey = 'shiv-crm-timezone-v1';

function getOffsetString(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' }).formatToParts(date);
  const gmt = parts.find(p => p.type === 'timeZoneName')?.value || 'GMT+0';
  const match = gmt.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/);
  return match ? `${match[1]}${match[2].padStart(2, '0')}:${(match[3] || '00').padStart(2, '0')}` : '+00:00';
}

function localInputToIso(localValue, timeZone) {
  if (!localValue) return null;
  const approx = new Date(`${localValue}:00Z`);
  if (Number.isNaN(approx.getTime())) return null;
  const offset = getOffsetString(approx, timeZone);
  return `${localValue}:00${offset}`;
}

function utcToLocalInput(utcValue, timeZone) {
  const date = timestamp(utcValue);
  if (!date) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(date);
  const get = t => parts.find(p => p.type === t)?.value || '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')}T${hour}:${get('minute')}`;
}

function formatInZone(utcValue, timeZone, opts = { dateStyle: 'medium', timeStyle: 'short' }) {
  const date = timestamp(utcValue);
  if (!date) return 'Unscheduled';
  return new Intl.DateTimeFormat('en-IN', { ...opts, timeZone }).format(date);
}

function ymdInZone(utcValue, timeZone) {
  const date = timestamp(utcValue);
  if (!date) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(date);
}

function AppointmentModalPickers({ contactId, leadId, initialContact, initialLead, disabled, onContact, onLead }) {
  const [contactSearch, setContactSearch] = useState('');
  const [contacts, setContacts] = useState([]);
  const [contactOpen, setContactOpen] = useState(false);

  const [leadSearch, setLeadSearch] = useState('');
  const [leads, setLeads] = useState([]);
  const [leadOpen, setLeadOpen] = useState(false);

  useEffect(() => {
    if (!contactOpen) return;
    const c = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await adminApi(`sales-leads/contacts?search=${encodeURIComponent(contactSearch.trim())}`, { signal: c.signal });
        if (!c.signal.aborted) setContacts(res.data || []);
      } catch { if (!c.signal.aborted) setContacts([]); }
    }, 200);
    return () => { clearTimeout(t); c.abort(); };
  }, [contactSearch, contactOpen]);

  useEffect(() => {
    if (!leadOpen) return;
    const c = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await adminApi(`sales-leads?limit=20&search=${encodeURIComponent(leadSearch.trim())}`, { signal: c.signal });
        if (!c.signal.aborted) setLeads(res.data || []);
      } catch { if (!c.signal.aborted) setLeads([]); }
    }, 200);
    return () => { clearTimeout(t); c.abort(); };
  }, [leadSearch, leadOpen]);

  return (
    <div className="appt-pickers">
      <div className="appt-picker-box">
        <div className="appt-picker-head">
          <span>Contact association (optional)</span>
          {contactId && (
            <button type="button" className="appt-link-btn" disabled={disabled} onClick={() => onContact('', null)}>
              Clear
            </button>
          )}
        </div>
        {initialContact && contactId ? (
          <div className="appt-chip">
            <span>{initialContact.name} (#{contactId})</span>
            <Button disabled={disabled} onClick={() => setContactOpen(v => !v)}>{contactOpen ? 'Hide' : 'Change'}</Button>
          </div>
        ) : (
          <input
            type="search"
            className="su-input"
            aria-label="Search contacts for appointment"
            placeholder="Search contacts by name, email or phone…"
            disabled={disabled}
            value={contactSearch}
            onFocus={() => setContactOpen(true)}
            onChange={e => { setContactSearch(e.target.value); setContactOpen(true); }}
          />
        )}
        {contactOpen && (
          <div className="appt-picker-list">
            {contacts.map(c => (
              <button
                type="button"
                key={c.id}
                className="appt-picker-opt"
                disabled={disabled}
                onClick={() => {
                  setContactOpen(false);
                  onContact(String(c.id), c);
                }}
              >
                <strong>{c.name}</strong>
                <small>{c.email}{c.phone ? ` · ${c.phone}` : ''}</small>
              </button>
            ))}
            {!contacts.length && <small className="su-muted">No matching contacts.</small>}
          </div>
        )}
      </div>

      <div className="appt-picker-box">
        <div className="appt-picker-head">
          <span>Sales lead association (optional)</span>
          {leadId && (
            <button type="button" className="appt-link-btn" disabled={disabled} onClick={() => onLead('', null)}>
              Clear
            </button>
          )}
        </div>
        {initialLead && leadId ? (
          <div className="appt-chip">
            <span>{initialLead.title}</span>
            <Button disabled={disabled} onClick={() => setLeadOpen(v => !v)}>{leadOpen ? 'Hide' : 'Change'}</Button>
          </div>
        ) : (
          <input
            type="search"
            className="su-input"
            aria-label="Search sales leads for appointment"
            placeholder="Search sales leads by title or contact…"
            disabled={disabled}
            value={leadSearch}
            onFocus={() => setLeadOpen(true)}
            onChange={e => { setLeadSearch(e.target.value); setLeadOpen(true); }}
          />
        )}
        {leadOpen && (
          <div className="appt-picker-list">
            {leads.map(l => (
              <button
                type="button"
                key={l.id}
                className="appt-picker-opt"
                disabled={disabled}
                onClick={() => {
                  setLeadOpen(false);
                  onLead(l.id, l);
                }}
              >
                <strong>{l.title}</strong>
                <small>{l.stage}{l.contact_name ? ` · ${l.contact_name}` : ''}</small>
              </button>
            ))}
            {!leads.length && <small className="su-muted">No matching sales leads.</small>}
          </div>
        )}
      </div>
    </div>
  );
}

function AppointmentEditor({ appointment, initialDate = '', timeZone, readOnly, onClose, onSaved }) {
  const dialog = useRef(null);
  const [contactMeta, setContactMeta] = useState(
    appointment?.contact_id ? { id: appointment.contact_id, name: appointment.contact_name || `Contact #${appointment.contact_id}` } : null
  );
  const [leadMeta, setLeadMeta] = useState(
    appointment?.lead_id ? { id: appointment.lead_id, title: appointment.lead_title || 'Linked lead' } : null
  );
  const [form, setForm] = useState(() => ({
    client_name: appointment?.client_name || '',
    client_email: appointment?.client_email || '',
    client_phone: appointment?.client_phone || '',
    contact_id: String(appointment?.contact_id ?? ''),
    lead_id: appointment?.lead_id || '',
    local_datetime: appointment?.appointment_date
      ? utcToLocalInput(appointment.appointment_date, timeZone)
      : (initialDate ? `${initialDate}T10:00` : ''),
    duration_minutes: String(appointment?.duration_minutes ?? 30),
    meeting_type: appointment?.meeting_type || 'video',
    meeting_location: appointment?.meeting_location || '',
    meeting_url: appointment?.meeting_url || '',
    status: appointment?.status || 'confirmed',
    notes: appointment?.notes || '',
    admin_notes: appointment?.admin_notes || ''
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const prev = document.activeElement;
    dialog.current?.showModal();
    return () => prev?.focus?.();
  }, []);

  const setField = key => e => setForm(prev => ({ ...prev, [key]: e.target.value }));

  async function submit(e) {
    e.preventDefault();
    if (busy || readOnly) return;
    setBusy(true);
    setError('');
    try {
      const isoDate = form.local_datetime ? localInputToIso(form.local_datetime, timeZone) : null;
      if (!appointment && !isoDate) throw new Error('Select a date and time.');
      const payload = {
        client_name: form.client_name.trim(),
        client_email: form.client_email.trim(),
        client_phone: form.client_phone.trim(),
        contact_id: form.contact_id || null,
        lead_id: form.lead_id || null,
        appointment_date: isoDate,
        duration_minutes: Number(form.duration_minutes || 30),
        meeting_type: form.meeting_type || null,
        meeting_location: form.meeting_location.trim() || null,
        meeting_url: form.meeting_url.trim() || null,
        status: form.status,
        notes: form.notes.trim() || null,
        admin_notes: form.admin_notes.trim() || null
      };
      if (appointment) {
        await adminApi(`crm-appointments/${appointment.id}`, jsonRequest('PUT', { ...payload, version: Number(appointment.version || 1) }));
      } else {
        await adminApi('crm-appointments', jsonRequest('POST', payload));
      }
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="sales-dialog" aria-labelledby="appt-editor-title" onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}>
      <form className="sales-editor" onSubmit={submit}>
        <h2 id="appt-editor-title">{appointment ? 'Edit appointment' : 'New appointment'}</h2>
        <p className="su-muted">Times use {timeZone} and are saved in UTC. No automatic email invitations are sent.</p>
        {error && <State kind="error">{error}</State>}

        <AppointmentModalPickers
          contactId={form.contact_id}
          leadId={form.lead_id}
          initialContact={contactMeta}
          initialLead={leadMeta}
          disabled={busy || readOnly}
          onContact={(id, item) => {
            setContactMeta(item);
            setForm(prev => ({
              ...prev,
              contact_id: id,
              client_name: prev.client_name || item?.name || '',
              client_email: prev.client_email || item?.email || '',
              client_phone: prev.client_phone || item?.phone || ''
            }));
          }}
          onLead={(id, item) => {
            setLeadMeta(item);
            setForm(prev => ({ ...prev, lead_id: id }));
          }}
        />

        <div className="sales-fields">
          <Field label="Client name" required maxLength={255} value={form.client_name} onChange={setField('client_name')} />
          <Field label="Client email" type="email" required maxLength={255} value={form.client_email} onChange={setField('client_email')} />
          <Field label="Client phone" required maxLength={20} value={form.client_phone} onChange={setField('client_phone')} />
          <Field
            label={`Date & time (${timeZone})`}
            type="datetime-local"
            required={!appointment}
            value={form.local_datetime}
            onChange={setField('local_datetime')}
          />
          <label className="sales-field">
            <span>Duration</span>
            <select value={form.duration_minutes} onChange={setField('duration_minutes')}>
              {[15, 30, 45, 60, 90, 120].map(m => <option key={m} value={m}>{m} minutes</option>)}
            </select>
          </label>
          <label className="sales-field">
            <span>Meeting type</span>
            <select value={form.meeting_type} onChange={setField('meeting_type')}>
              {Object.entries(meetingTypeLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <Field label="Meeting location" maxLength={255} placeholder="Office, Google Meet, Phone" value={form.meeting_location} onChange={setField('meeting_location')} />
          <Field label="Online meeting URL" type="url" maxLength={2048} placeholder="https://meet.example.com/room" value={form.meeting_url} onChange={setField('meeting_url')} />
        </div>

        <label className="sales-field">
          <span>Status</span>
          <select value={form.status} onChange={setField('status')}>
            {['pending', 'confirmed', 'completed', 'cancelled'].map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>

        <label className="sales-field">
          <span>Agenda / client notes</span>
          <textarea className="su-input" rows={3} maxLength={5000} value={form.notes} onChange={setField('notes')} />
        </label>

        <label className="sales-field">
          <span>Internal private notes</span>
          <textarea className="su-input" rows={3} maxLength={5000} value={form.admin_notes} onChange={setField('admin_notes')} />
        </label>

        <div className="sales-actions">
          <Button disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || readOnly}>{busy ? 'Saving…' : 'Save appointment'}</Button>
        </div>
      </form>
    </dialog>
  );
}

function AppointmentDetailModal({ appointmentId, timeZone, readOnly, onClose, onEdit, onChanged }) {
  const dialog = useRef(null);
  const [appt, setAppt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [rescheduleInput, setRescheduleInput] = useState('');
  const [rescheduleDuration, setRescheduleDuration] = useState('30');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [cancelReason, setCancelReason] = useState('');

  useEffect(() => {
    const prev = document.activeElement;
    dialog.current?.showModal();
    return () => prev?.focus?.();
  }, []);

  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    setError('');
    adminApi(`crm-appointments/${appointmentId}`, { signal: c.signal })
      .then(row => {
        if (c.signal.aborted) return;
        setAppt(row);
        setRescheduleInput(utcToLocalInput(row.appointment_date, timeZone));
        setRescheduleDuration(String(row.duration_minutes ?? 30));
      })
      .catch(e => { if (!c.signal.aborted) setError(e.message); })
      .finally(() => { if (!c.signal.aborted) setLoading(false); });
    return () => c.abort();
  }, [appointmentId, revision, timeZone]);

  async function doReschedule(e) {
    e.preventDefault();
    if (!appt || busy || readOnly) return;
    setBusy(true);
    setError('');
    try {
      const iso = localInputToIso(rescheduleInput, timeZone);
      if (!iso) throw new Error('Choose a valid date and time.');
      await adminApi(`crm-appointments/${appt.id}/reschedule`, jsonRequest('PATCH', {
        appointment_date: iso,
        duration_minutes: Number(rescheduleDuration || 30),
        reason: rescheduleReason.trim() || null,
        version: Number(appt.version)
      }));
      setRescheduleReason('');
      setRevision(v => v + 1);
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function doCancel() {
    if (!appt || busy || readOnly) return;
    setBusy(true);
    setError('');
    try {
      await adminApi(`crm-appointments/${appt.id}/cancel`, jsonRequest('PATCH', {
        reason: cancelReason.trim() || null,
        version: Number(appt.version)
      }));
      setCancelReason('');
      setRevision(v => v + 1);
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="sales-dialog sales-detail-dialog" aria-labelledby="appt-detail-title" onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}>
      <div className="sales-detail">
        <div className="sales-detail-head">
          <div>
            <h2 id="appt-detail-title">{appt ? appt.client_name : 'Appointment details'}</h2>
            {appt && (
              <p className="su-muted">
                {appt.client_email} · {appt.client_phone} · Version {appt.version}
              </p>
            )}
          </div>
          <div className="sales-actions">
            {appt && <Button disabled={readOnly || busy} onClick={() => onEdit(appt)}>Edit</Button>}
            <Button disabled={busy} onClick={onClose}>Close</Button>
          </div>
        </div>

        {error && <State kind="error">{error}</State>}
        {loading ? <State kind="loading">Loading appointment…</State> : appt && (
          <>
            <div className="sales-detail-grid">
              <div className="sales-detail-item">
                <span>Scheduled ({timeZone})</span>
                <strong>{formatInZone(appt.appointment_date, timeZone)}</strong>
              </div>
              <div className="sales-detail-item">
                <span>Status</span>
                <div><Status tone={statusTone(appt.status)}>{appt.status}</Status></div>
              </div>
              <div className="sales-detail-item">
                <span>Meeting type & duration</span>
                <strong>{meetingTypeLabels[appt.meeting_type] || 'Standard'} · {appt.duration_minutes ?? 30} min</strong>
              </div>
              <div className="sales-detail-item">
                <span>Location / URL</span>
                <strong>
                  {appt.meeting_location || 'Not set'}
                  {safeLink(appt.meeting_url) && (
                    <> · <a className="sales-detail-link" href={appt.meeting_url} target="_blank" rel="noopener noreferrer">Join link</a></>
                  )}
                </strong>
              </div>
            </div>

            <div className="sales-detail-grid">
              <div className="sales-detail-item">
                <span>Associated contact</span>
                {appt.contact_id ? (
                  <Link className="sales-detail-link" href={`/dashboard/contacts/${appt.contact_id}`}>
                    {appt.contact_name || `Contact #${appt.contact_id}`}
                  </Link>
                ) : <span className="su-muted">None</span>}
              </div>
              <div className="sales-detail-item">
                <span>Associated sales lead</span>
                {appt.lead_id ? (
                  <strong>{appt.lead_title || appt.lead_id} ({appt.lead_stage})</strong>
                ) : <span className="su-muted">None</span>}
              </div>
            </div>

            {appt.notes && (
              <section className="sales-detail-section">
                <h3>Agenda / notes</h3>
                <p>{appt.notes}</p>
              </section>
            )}

            {appt.admin_notes && (
              <section className="sales-detail-section">
                <h3>Internal appointment notes</h3>
                <p>{appt.admin_notes}</p>
              </section>
            )}

            {appt.status !== 'completed' && (
              <section className="sales-detail-section">
                <h3>Reschedule appointment</h3>
                <form className="appt-inline-form" onSubmit={doReschedule}>
                  <Field
                    label={`New date & time (${timeZone})`}
                    type="datetime-local"
                    required
                    value={rescheduleInput}
                    onChange={e => setRescheduleInput(e.target.value)}
                  />
                  <label className="sales-field">
                    <span>Duration</span>
                    <select value={rescheduleDuration} onChange={e => setRescheduleDuration(e.target.value)}>
                      {[15, 30, 45, 60, 90, 120].map(m => <option key={m} value={m}>{m} min</option>)}
                    </select>
                  </label>
                  <Field label="Reason (optional)" maxLength={500} value={rescheduleReason} onChange={e => setRescheduleReason(e.target.value)} />
                  <Button type="submit" variant="primary" disabled={readOnly || busy}>Reschedule</Button>
                </form>
              </section>
            )}

            {!['cancelled', 'completed'].includes(appt.status) && (
              <section className="sales-detail-section">
                <h3>Cancel appointment</h3>
                <div className="appt-inline-form">
                  <Field label="Cancellation reason (optional)" maxLength={500} value={cancelReason} onChange={e => setCancelReason(e.target.value)} />
                  <Button variant="danger" disabled={readOnly || busy} onClick={doCancel}>Cancel appointment</Button>
                </div>
              </section>
            )}

            <section className="sales-detail-section">
              <h3>Appointment history</h3>
              {appt.history?.length ? (
                <ul className="sales-activity-list">
                  {appt.history.map(item => (
                    <li key={item.id} className="sales-activity-item">
                      <div className="sales-activity-head">
                        <strong>{item.event_type.replaceAll('_', ' ')}</strong>
                        <small className="su-muted">{formatInZone(item.created_at, timeZone)}</small>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="su-muted">No recorded appointment events yet.</p>
              )}
            </section>
          </>
        )}
      </div>
    </dialog>
  );
}

function CalendarView({ rows, timeZone, readOnly, onSelect, onCreateForDay }) {
  const [monthCursor, setMonthCursor] = useState(() => {
    const today = ymdInZone(new Date().toISOString(), timeZone);
    return today.slice(0, 7);
  });

  const [year, month] = monthCursor.split('-').map(Number);
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  const startWeekday = firstDay.getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cells = [];
  for (let i = 0; i < startWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }

  const byDay = useMemo(() => {
    const map = new Map();
    for (const row of rows) {
      if (!row.appointment_date) continue;
      const key = ymdInZone(row.appointment_date, timeZone);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    }
    return map;
  }, [rows, timeZone]);

  function shiftMonth(delta) {
    const d = new Date(Date.UTC(year, month - 1 + delta, 1));
    setMonthCursor(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }

  return (
    <div className="appt-calendar-wrap">
      <div className="appt-calendar-bar">
        <Button onClick={() => shiftMonth(-1)}>Previous month</Button>
        <strong>{new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(firstDay)} ({timeZone})</strong>
        <Button onClick={() => shiftMonth(1)}>Next month</Button>
      </div>
      <div className="appt-calendar-scroll">
        <div className="appt-calendar-grid" role="grid" aria-label="Appointment calendar">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day => (
            <div className="appt-cal-head" key={day}>{day}</div>
          ))}
          {cells.map((ymd, idx) => {
            if (!ymd) return <div className="appt-cal-cell is-empty" key={`empty-${idx}`} />;
            const items = byDay.get(ymd) || [];
            return (
              <div className="appt-cal-cell" key={ymd}>
                <div className="appt-cal-day">
                  <span>{Number(ymd.slice(8))}</span>
                  {!readOnly && (
                    <button type="button" className="appt-cal-add" aria-label={`Schedule on ${ymd}`} onClick={() => onCreateForDay(ymd)}>+</button>
                  )}
                </div>
                <div className="appt-cal-events">
                  {items.map(item => (
                    <button
                      type="button"
                      key={item.id}
                      className={`appt-cal-event tone-${statusTone(item.status)}`}
                      onClick={() => onSelect(item.id)}
                    >
                      <span>{formatInZone(item.appointment_date, timeZone, { hour: '2-digit', minute: '2-digit' })}</span>
                      <strong>{item.client_name}</strong>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default function AppointmentsWorkspace({ refresh, readOnly }) {
  const [timeZone, setTimeZone] = useState('Asia/Kolkata');
  const [view, setView] = useState('list');
  const [scope, setScope] = useState('upcoming');
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const [overview, setOverview] = useState(null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState(null);
  const [detailId, setDetailId] = useState(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(tzStorageKey);
      if (saved) setTimeZone(saved);
    } catch {}
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('kind') === 'bookings') {
      setKind('bookings');
    }
  }, []);

  function updateTimeZone(next) {
    setTimeZone(next);
    try { localStorage.setItem(tzStorageKey, next); } catch {}
  }

  useEffect(() => {
    const c = new AbortController();
    adminApi(`crm-appointments/overview?tz=${encodeURIComponent(timeZone)}`, { signal: c.signal })
      .then(res => { if (!c.signal.aborted) setOverview(res); })
      .catch(() => {});
    return () => c.abort();
  }, [timeZone, refresh, revision]);

  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    setError('');
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          scope: view === 'calendar' ? 'all' : scope,
          status,
          kind,
          from,
          to,
          search,
          page: String(view === 'calendar' ? 1 : page),
          limit: String(view === 'calendar' ? 200 : 50)
        });
        const res = await adminApi(`crm-appointments?${params}`, { signal: c.signal });
        if (!c.signal.aborted) setData(res);
      } catch (err) {
        if (!c.signal.aborted) setError(err.message);
      } finally {
        if (!c.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => { clearTimeout(t); c.abort(); };
  }, [view, scope, status, kind, from, to, search, page, refresh, revision]);

  return (
    <DesignSurface>
      <Card title="Appointment management" description="Schedule, reschedule, and track client appointments with conflict detection.">
        <div className="appt-toolbar">
          <div className="appt-tabs" role="tablist" aria-label="Appointment scope">
            {[['upcoming', 'Upcoming'], ['history', 'History'], ['all', 'All records']].map(([val, label]) => (
              <button
                key={val}
                type="button"
                role="tab"
                aria-selected={scope === val}
                className={`appt-tab ${scope === val ? 'is-active' : ''}`}
                onClick={() => { setScope(val); setView('list'); setPage(1); }}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="appt-view-actions">
            <Button variant={view === 'list' ? 'primary' : 'secondary'} onClick={() => setView('list')}>List view</Button>
            <Button variant={view === 'calendar' ? 'primary' : 'secondary'} onClick={() => setView('calendar')}>Calendar view</Button>
            <Button onClick={() => setRevision(v => v + 1)}>Refresh</Button>
            <Button variant="primary" disabled={readOnly} onClick={() => setEditor({ appointment: null })}>+ New appointment</Button>
          </div>
        </div>

        <div className="appt-metrics">
          {[
            ['Upcoming', overview?.upcoming],
            ['Today', overview?.today],
            ['Confirmed', overview?.confirmed],
            ['Completed', overview?.completed],
            ['Cancelled', overview?.cancelled]
          ].map(([label, val]) => (
            <div className="appt-metric" key={label}>
              <span>{label}</span>
              <strong>{val ?? '—'}</strong>
            </div>
          ))}
        </div>

        <div className="appt-filters">
          <Field
            label="Search appointments"
            value={search}
            maxLength={120}
            placeholder="Client, email, phone, location or lead"
            onChange={e => { setSearch(e.target.value); setPage(1); }}
          />
          <label className="sales-field">
            <span>Status</span>
            <select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All statuses</option>
              {['pending', 'confirmed', 'completed', 'cancelled'].map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label className="sales-field">
            <span>Type</span>
            <select value={kind} onChange={e => { setKind(e.target.value); setPage(1); }}>
              <option value="">Bookings & requests</option>
              <option value="bookings">Bookings</option>
              <option value="requests">Project requests</option>
            </select>
          </label>
          <Field label="From date" type="date" value={from} onChange={e => { setFrom(e.target.value); setPage(1); }} />
          <Field label="Through date" type="date" value={to} onChange={e => { setTo(e.target.value); setPage(1); }} />
          <label className="sales-field">
            <span>Dashboard time zone</span>
            <select value={timeZone} onChange={e => updateTimeZone(e.target.value)}>
              {timeZones.map(([tz, label]) => <option key={tz} value={tz}>{label}</option>)}
            </select>
          </label>
        </div>

        {loading ? (
          <State kind="loading">Loading appointments…</State>
        ) : error ? (
          <State kind="error">{error}</State>
        ) : view === 'calendar' ? (
          <CalendarView
            rows={data?.data || []}
            timeZone={timeZone}
            readOnly={readOnly}
            onSelect={id => setDetailId(id)}
            onCreateForDay={ymd => setEditor({ appointment: null, initialDate: ymd })}
          />
        ) : !data?.data?.length ? (
          <State>No matching appointments.</State>
        ) : (
          <div className="su-table-wrap" role="region" aria-label="Appointments" tabIndex={0}>
            <table className="su-table">
              <caption>Appointments ({timeZone})</caption>
              <thead>
                <tr>
                  <th scope="col">Date & time</th>
                  <th scope="col">Client</th>
                  <th scope="col">Meeting</th>
                  <th scope="col">Associations</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.data.map(row => (
                  <tr key={row.id}>
                    <td>
                      <strong>{formatInZone(row.appointment_date, timeZone)}</strong>
                      <small className="sales-category">{row.duration_minutes ?? 30} min</small>
                    </td>
                    <td>
                      <strong>{row.client_name}</strong>
                      <small className="sales-category">{row.client_email}{row.client_phone ? ` · ${row.client_phone}` : ''}</small>
                    </td>
                    <td>
                      <span>{meetingTypeLabels[row.meeting_type] || row.service_title || (row.request_data ? 'Project request' : 'Appointment')}</span>
                      {(row.meeting_location || row.meeting_url) && (
                        <small className="sales-category">
                          {row.meeting_location || ''}
                          {safeLink(row.meeting_url) ? (row.meeting_location ? ' · Online link' : 'Online link') : ''}
                        </small>
                      )}
                    </td>
                    <td>
                      {row.contact_id && <small className="sales-category">Contact: {row.contact_name || `#${row.contact_id}`}</small>}
                      {row.lead_id && <small className="sales-category">Lead: {row.lead_title || 'Linked'}</small>}
                      {!row.contact_id && !row.lead_id && <span className="su-muted">None</span>}
                    </td>
                    <td><Status tone={statusTone(row.status)}>{row.status}</Status></td>
                    <td>
                      <div className="sales-row-actions">
                        <Button onClick={() => setDetailId(row.id)}>Manage</Button>
                        <Button disabled={readOnly} onClick={() => setEditor({ appointment: row })}>Edit</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {view === 'list' && data && (
          <div className="sales-pagination">
            <Button disabled={loading || page <= 1} onClick={() => setPage(p => p - 1)}>Previous</Button>
            <span>Page {page} · {data.count} appointments</span>
            <Button disabled={loading || !!error || page * data.limit >= data.count} onClick={() => setPage(p => p + 1)}>Next</Button>
          </div>
        )}

        {detailId && (
          <AppointmentDetailModal
            appointmentId={detailId}
            timeZone={timeZone}
            readOnly={readOnly}
            onClose={() => setDetailId(null)}
            onChanged={() => setRevision(v => v + 1)}
            onEdit={row => { setDetailId(null); setEditor({ appointment: row }); }}
          />
        )}

        {editor && (
          <AppointmentEditor
            appointment={editor.appointment}
            initialDate={editor.initialDate || ''}
            timeZone={timeZone}
            readOnly={readOnly}
            onClose={() => setEditor(null)}
            onSaved={() => { setEditor(null); setRevision(v => v + 1); }}
          />
        )}
      </Card>
    </DesignSurface>
  );
}
