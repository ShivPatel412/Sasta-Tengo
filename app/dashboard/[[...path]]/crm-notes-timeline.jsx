'use client';

import { useEffect, useState } from 'react';
import { adminApi, jsonRequest } from '../../../lib/dashboard-client.mjs';
import { dateLabel } from '../../../lib/dashboard.mjs';
import { Button, State, Status } from '../ui/primitives';

const filterOptions = [
  ['all', 'All activity'],
  ['notes', 'Private notes'],
  ['system', 'System events'],
  ['stage', 'Stage history'],
  ['reschedule', 'Rescheduling'],
  ['contact', 'Associations']
];

function summarizeDiff(value) {
  if (!value || typeof value !== 'object') return value ? String(value) : '';
  return Object.entries(value)
    .map(([k, v]) => `${k.replaceAll('_', ' ')}: ${v === null ? 'cleared' : String(v)}`)
    .join(' · ');
}

export default function CrmNotesTimeline({ entityType, entityId, readOnly, externalRevision = 0 }) {
  const [filter, setFilter] = useState('all');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editVersion, setEditVersion] = useState(1);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    const params = new URLSearchParams({
      entity_type: entityType,
      entity_id: String(entityId),
      filter
    });
    adminApi(`crm-notes/timeline?${params}`, { signal: controller.signal })
      .then(res => { if (!controller.signal.aborted) setData(res); })
      .catch(err => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [entityType, entityId, filter, revision, externalRevision]);

  async function addNote(e) {
    e.preventDefault();
    if (busy || readOnly || !draft.trim()) return;
    setBusy(true);
    setError('');
    try {
      await adminApi('crm-notes', jsonRequest('POST', {
        entity_type: entityType,
        entity_id: String(entityId),
        body: draft.trim()
      }));
      setDraft('');
      setRevision(v => v + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveEdit(e) {
    e.preventDefault();
    if (busy || readOnly || !editBody.trim() || !editingId) return;
    setBusy(true);
    setError('');
    try {
      await adminApi(`crm-notes/${editingId}`, jsonRequest('PUT', {
        body: editBody.trim(),
        version: Number(editVersion)
      }));
      setEditingId('');
      setEditBody('');
      setRevision(v => v + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="crm-timeline-box" aria-label="Internal notes and activity timeline">
      <div className="crm-timeline-head">
        <div>
          <h3>Private notes &amp; activity timeline</h3>
          <small className="su-muted">
            Internal notes are private to your dashboard and never exposed to public APIs. System events are immutable.
          </small>
        </div>
        <label className="sales-field">
          <span className="sr-only">Filter timeline activity</span>
          <select
            aria-label="Filter timeline activity"
            value={filter}
            onChange={e => setFilter(e.target.value)}
          >
            {filterOptions.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
          </select>
        </label>
      </div>

      <form className="crm-note-form" onSubmit={addNote}>
        <label className="sales-field">
          <span>Add private note</span>
          <textarea
            className="su-input"
            rows={2}
            maxLength={5000}
            disabled={readOnly || busy}
            placeholder="Record call outcomes, internal context, or next steps…"
            value={draft}
            onChange={e => setDraft(e.target.value)}
          />
        </label>
        <div className="sales-actions">
          <Button type="submit" variant="primary" disabled={readOnly || busy || !draft.trim()}>
            {busy ? 'Saving…' : 'Add private note'}
          </Button>
        </div>
      </form>

      {error && <State kind="error">{error}</State>}

      {loading ? (
        <State kind="loading">Loading timeline…</State>
      ) : !data?.items?.length ? (
        <State>No matching notes or activity events.</State>
      ) : (
        <ul className="sales-activity-list">
          {data.items.map(item => (
            <li key={item.key} className="sales-activity-item">
              <div className="sales-activity-head">
                <div className="crm-timeline-badges">
                  <Status tone={item.kind === 'note' ? 'info' : 'neutral'}>
                    {item.kind === 'note' ? 'Private note' : 'System event'}
                  </Status>
                  <strong>
                    {item.kind === 'note'
                      ? item.author_name
                      : `${item.event_type.replaceAll('_', ' ')}${item.context_label ? ` (${item.context_label})` : ''}`}
                  </strong>
                  {item.kind === 'system' && item.actor_name && (
                    <small className="su-muted">by {item.actor_name}</small>
                  )}
                </div>
                <small className="su-muted">
                  {dateLabel(item.created_at, true)}
                  {item.edited ? ` · Edited ${dateLabel(item.updated_at, true)}` : ''}
                </small>
              </div>

              {item.kind === 'note' ? (
                editingId === item.id ? (
                  <form className="crm-note-edit" onSubmit={saveEdit}>
                    <textarea
                      className="su-input"
                      rows={3}
                      maxLength={5000}
                      required
                      aria-label="Edit private note"
                      disabled={busy || readOnly}
                      value={editBody}
                      onChange={e => setEditBody(e.target.value)}
                    />
                    <div className="sales-actions">
                      <Button disabled={busy} onClick={() => setEditingId('')}>Cancel</Button>
                      <Button type="submit" variant="primary" disabled={busy || readOnly || !editBody.trim()}>Save note</Button>
                    </div>
                  </form>
                ) : (
                  <div className="crm-note-body">
                    <p>{item.body}</p>
                    {!readOnly && (
                      <Button
                        onClick={() => {
                          setEditingId(item.id);
                          setEditBody(item.body);
                          setEditVersion(item.version);
                        }}
                      >
                        Edit note
                      </Button>
                    )}
                  </div>
                )
              ) : (
                (item.previous_value || item.new_value) && (
                  <small className="su-muted">
                    {item.previous_value ? `From ${summarizeDiff(item.previous_value)} ` : ''}
                    {item.new_value ? `→ ${summarizeDiff(item.new_value)}` : ''}
                  </small>
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
