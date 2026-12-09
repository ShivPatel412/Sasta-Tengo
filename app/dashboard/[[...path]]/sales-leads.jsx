'use client';

import {
  useEffect,
  useState,
  useRef
} from 'react';
import Link from 'next/link';

import {
  adminApi,
  jsonRequest
} from '../../../lib/dashboard-client.mjs';

import {
  dateLabel
} from '../../../lib/dashboard.mjs';

import {
  DesignSurface,
  Card,
  Button,
  Field,
  State,
  Status
} from '../ui/primitives';

import SalesKanbanBoard from './sales-kanban';
import './sales-leads.css';

export const salesStageLabels = {
  new:'New',
  contacted:'Contacted',
  qualified:'Qualified',
  proposal_sent:'Proposal sent',
  negotiation:'Negotiation',
  won:'Won',
  lost:'Lost',
  on_hold:'On hold'
};

export const salesPriorities = [
  'low',
  'normal',
  'high',
  'urgent'
];

const commonCurrencies = [
  'INR',
  'USD',
  'EUR',
  'GBP',
  'AED',
  'SGD',
  'AUD',
  'CAD'
];

const emptyLead = {
  title:'',
  category:'',
  contact_id:'',
  stage:'new',
  priority:'normal',
  estimated_value:'',
  currency:'INR',
  expected_close_date:''
};

export const salesStageTone = stage =>
  stage === 'won' ? 'success' :
  stage === 'lost' ? 'danger' :
  stage === 'on_hold' ? 'warning' :
  ['proposal_sent','negotiation','qualified'].includes(stage) ? 'info' :
  'neutral';

function formatActivityValue(value) {
  if (!value) return '';
  const parsed = typeof value === 'string' ? (() => { try { return JSON.parse(value); } catch { return value; } })() : value;
  if (typeof parsed !== 'object' || parsed === null) return String(parsed);
  return Object.entries(parsed)
    .map(([k, v]) => `${k.replaceAll('_', ' ')}: ${v === null ? 'cleared' : String(v)}`)
    .join(' · ');
}

function SearchableContactPicker({
  contactId,
  initialContact,
  disabled,
  onSelect
}) {
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(initialContact || null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!contactId) {
      setSelected(null);
      return;
    }
    if (initialContact && String(initialContact.id) === String(contactId)) {
      setSelected(initialContact);
    }
  }, [contactId, initialContact]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ search: search.trim() });
        const data = await adminApi(`sales-leads/contacts?${params}`, { signal: controller.signal });
        if (!controller.signal.aborted) setResults(data.data || []);
      } catch {
        if (!controller.signal.aborted) setResults([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [search, open]);

  return (
    <div className="sales-picker">
      <div className="sales-picker-head">
        <span>Associated contact (optional)</span>
        {contactId && (
          <button
            type="button"
            className="sales-link-btn"
            disabled={disabled}
            onClick={() => { setSelected(null); onSelect('', null); }}
          >
            Clear contact
          </button>
        )}
      </div>

      {selected ? (
        <div className="sales-selected-chip">
          <div>
            <strong>{selected.name}</strong>
            <small>{selected.email}{selected.phone ? ` · ${selected.phone}` : ''} (ID #{selected.id})</small>
          </div>
          <Button disabled={disabled} onClick={() => setOpen(v => !v)}>
            {open ? 'Hide search' : 'Change'}
          </Button>
        </div>
      ) : (
        <div className="sales-picker-controls">
          <input
            type="search"
            className="su-input"
            aria-label="Search contacts to associate"
            placeholder="Search contacts by name, email, phone or ID…"
            disabled={disabled}
            value={search}
            onFocus={() => setOpen(true)}
            onChange={e => { setSearch(e.target.value); setOpen(true); }}
          />
          {contactId && (
            <small className="su-muted">Selected Contact ID: #{contactId}</small>
          )}
        </div>
      )}

      {open && (
        <div className="sales-picker-panel" role="region" aria-label="Matching contacts">
          {selected && (
            <input
              type="search"
              className="su-input"
              aria-label="Filter contacts"
              placeholder="Search contacts by name, email, phone or ID…"
              disabled={disabled}
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          )}
          {loading ? (
            <small className="su-muted">Searching contacts…</small>
          ) : !results.length ? (
            <small className="su-muted">No matching contacts found.</small>
          ) : (
            <ul className="sales-picker-list">
              {results.map(item => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={`sales-picker-option ${String(contactId) === String(item.id) ? 'is-active' : ''}`}
                    disabled={disabled}
                    onClick={() => {
                      setSelected(item);
                      setOpen(false);
                      onSelect(String(item.id), item);
                    }}
                  >
                    <strong>{item.name}</strong>
                    <small>{item.email}{item.phone ? ` · ${item.phone}` : ''} · #{item.id}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function SearchableSubmissionPicker({
  source,
  sourceId,
  disabled,
  onSelect
}) {
  const [search, setSearch] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!source) return;
    const controller = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ resource: source, search: search.trim() });
        const data = await adminApi(`sales-leads/submissions?${params}`, { signal: controller.signal });
        if (!controller.signal.aborted) setResults(data.data || []);
      } catch {
        if (!controller.signal.aborted) setResults([]);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [source, search]);

  return (
    <div className="sales-picker">
      <Field
        label="Search original submissions"
        type="search"
        value={search}
        disabled={disabled}
        onChange={e => setSearch(e.target.value)}
        placeholder="Search by sender name, email, phone, subject or ID…"
      />

      <div className="sales-picker-panel" role="region" aria-label="Convertible submissions">
        {loading ? (
          <small className="su-muted">Loading submissions…</small>
        ) : !results.length ? (
          <small className="su-muted">No matching submissions found.</small>
        ) : (
          <ul className="sales-picker-list">
            {results.map(item => {
              const linked = Boolean(item.converted_lead_id);
              const active = String(sourceId) === String(item.record_id);
              return (
                <li key={`${item.resource}:${item.record_id}`}>
                  <button
                    type="button"
                    className={`sales-picker-option ${active ? 'is-active' : ''}`}
                    disabled={disabled || linked}
                    onClick={() => onSelect(item)}
                  >
                    <div className="sales-picker-row">
                      <strong>{item.name}</strong>
                      <Status tone={linked ? 'warning' : 'neutral'}>
                        {linked ? 'Already linked' : `#${item.record_id}`}
                      </Status>
                    </div>
                    <small>
                      {item.email} · {item.summary || item.submission_kind} · {dateLabel(item.created_at, true)}
                    </small>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

export function LeadEditor({
  lead,
  initialConversion = null,
  onClose,
  onSaved
}) {
  const dialog = useRef(null);

  const [form,setForm] = useState(
    lead ? {
      title:lead.title || '',
      category:lead.category || '',
      contact_id:String(lead.contact_id ?? ''),
      stage:lead.stage,
      priority:lead.priority,
      estimated_value:String(
        lead.estimated_value ?? ''
      ),
      currency:lead.currency || 'INR',
      expected_close_date:String(
        lead.expected_close_date || ''
      ).slice(0,10)
    } : {
      ...emptyLead,
      title: initialConversion?.title || '',
      category: initialConversion?.category || '',
      contact_id: initialConversion?.contact_id || ''
    }
  );

  const [source,setSource] = useState(initialConversion?.resource || '');
  const [sourceId,setSourceId] = useState(initialConversion?.record_id || '');
  const [duplicateWarning,setDuplicateWarning] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');

  useEffect(()=>{
    const prev = document.activeElement;
    dialog.current?.showModal();
    return () => prev?.focus?.();
  },[]);

  const change = key => event => {
    setDuplicateWarning(false);
    setError('');
    setForm(previous=>({
      ...previous,
      [key]:event.target.value
    }));
  };

  async function save(event) {
    event.preventDefault();
    if(busy)return;

    setBusy(true);
    setError('');

    const payload = {
      ...form,
      title:form.title.trim(),
      category:form.category.trim() || null,
      contact_id:form.contact_id.trim() || null,
      estimated_value:
        form.estimated_value.trim() || null,
      currency:form.currency.trim().toUpperCase(),
      expected_close_date:
        form.expected_close_date || null
    };

    try {
      if(lead) {
        await adminApi(
          `sales-leads/${lead.id}`,
          jsonRequest('PUT',{
            ...payload,
            version:Number(lead.version)
          })
        );
      } else if(source) {
        await adminApi(
          'sales-leads/convert',
          jsonRequest('POST',{
            ...payload,
            resource:source,
            record_id:sourceId.trim()
          })
        );
      } else {
        await adminApi(
          'sales-leads',
          jsonRequest('POST',{
            ...payload,
            confirmDuplicate:duplicateWarning
          })
        );
      }

      onSaved();
    } catch(e) {
      if (!lead && !source && e.message.includes('similar or active sales lead already exists')) {
        setDuplicateWarning(true);
      }
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="sales-dialog"
      aria-labelledby="sales-editor-title"
      onCancel={event=>{
        event.preventDefault();
        if(!busy)onClose();
      }}
    >
      <form
        className="sales-editor"
        onSubmit={save}
      >
        <h2 id="sales-editor-title">
          {lead?'Edit sales lead':source?'Convert submission to lead':'New sales lead'}
        </h2>

        {error&&
          <State kind="error">{error}</State>
        }

        <Field
          label="Lead title"
          value={form.title}
          onChange={change('title')}
          required
          maxLength={255}
        />

        <Field
          label="Service category"
          value={form.category}
          onChange={change('category')}
          maxLength={120}
        />

        <SearchableContactPicker
          contactId={form.contact_id}
          initialContact={lead?.contact_id ? {
            id: lead.contact_id,
            name: lead.contact_name || `Contact #${lead.contact_id}`,
            email: lead.contact_email || '',
            phone: lead.contact_phone || ''
          } : null}
          disabled={busy || source === 'contacts'}
          onSelect={(nextId) => {
            setDuplicateWarning(false);
            setError('');
            setForm(previous => ({ ...previous, contact_id: nextId }));
          }}
        />

        {!lead&&<>
          <label className="sales-field">
            <span>Original submission</span>
            <select
              value={source}
              onChange={e=>{
                setSource(e.target.value);
                setSourceId('');
                setDuplicateWarning(false);
                setError('');
              }}
            >
              <option value="">
                Manual lead
              </option>
              <option value="contacts">
                Contact form submission
              </option>
              <option value="appointments">
                Appointment or project request
              </option>
            </select>
          </label>

          {source&&<>
            <SearchableSubmissionPicker
              source={source}
              sourceId={sourceId}
              disabled={busy}
              onSelect={item => {
                setSourceId(String(item.record_id));
                setForm(previous => ({
                  ...previous,
                  title: previous.title || item.summary || `${item.name} opportunity`,
                  contact_id: source === 'contacts' ? String(item.record_id) : previous.contact_id
                }));
              }}
            />
            <Field
              label="Selected submission ID"
              value={sourceId}
              onChange={e=>setSourceId(e.target.value)}
              required
              inputMode="numeric"
              pattern="[1-9][0-9]{0,19}"
            />
          </>}
        </>}

        <div className="sales-fields">

          <label className="sales-field">
            <span>Pipeline stage</span>
            <select
              value={form.stage}
              onChange={change('stage')}
            >
              {Object.entries(salesStageLabels)
                .map(([value,label])=>
                  <option key={value} value={value}>
                    {label}
                  </option>
                )
              }
            </select>
          </label>

          <label className="sales-field">
            <span>Priority</span>
            <select
              value={form.priority}
              onChange={change('priority')}
            >
              {salesPriorities.map(value=>
                <option key={value} value={value}>
                  {value}
                </option>
              )}
            </select>
          </label>

          <Field
            label="Estimated value"
            value={form.estimated_value}
            onChange={change('estimated_value')}
            inputMode="decimal"
            placeholder="0.00"
            maxLength={16}
          />

          <Field
            label="Currency"
            list="sales-currency-options"
            value={form.currency}
            onChange={event=>{
              setDuplicateWarning(false);
              setError('');
              setForm(previous=>({
                ...previous,
                currency:event.target.value.toUpperCase()
              }));
            }}
            required
            maxLength={3}
            pattern="[A-Za-z]{3}"
          />
          <datalist id="sales-currency-options">
            {commonCurrencies.map(code => <option key={code} value={code} />)}
          </datalist>

        </div>

        <Field
          label="Expected closing date"
          type="date"
          value={form.expected_close_date}
          onChange={change('expected_close_date')}
        />

        <div className="sales-actions">
          <Button
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </Button>

          <Button
            type="submit"
            variant="primary"
            disabled={busy}
          >
            {busy?'Saving...':duplicateWarning?'Confirm & create duplicate lead':'Save lead'}
          </Button>
        </div>
      </form>
    </dialog>
  );
}

export function LeadDetail({
  leadId,
  readOnly,
  onClose,
  onEdit,
  onChanged
}) {
  const dialog = useRef(null);
  const [lead, setLead] = useState(null);
  const [sources, setSources] = useState([]);
  const [activity, setActivity] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const prev = document.activeElement;
    dialog.current?.showModal();
    return () => prev?.focus?.();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    Promise.all([
      adminApi(`sales-leads/${leadId}`, { signal: controller.signal }),
      adminApi(`sales-leads/${leadId}/sources`, { signal: controller.signal }),
      adminApi(`sales-leads/${leadId}/activity`, { signal: controller.signal })
    ]).then(([leadRow, sourceRows, activityRows]) => {
      if (controller.signal.aborted) return;
      setLead(leadRow);
      setSources(sourceRows || []);
      setActivity(activityRows || []);
    }).catch(e => {
      if (!controller.signal.aborted) setError(e.message);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [leadId, revision]);

  async function quickStageChange(nextStage) {
    if (!lead || readOnly || busy || nextStage === lead.stage) return;
    setBusy(true);
    setError('');
    try {
      await adminApi(
        `sales-leads/${lead.id}/stage`,
        jsonRequest('PATCH', { stage: nextStage, version: Number(lead.version) })
      );
      setRevision(v => v + 1);
      onChanged?.();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      className="sales-dialog sales-detail-dialog"
      aria-labelledby="sales-detail-title"
      onCancel={e => { e.preventDefault(); if (!busy) onClose(); }}
    >
      <div className="sales-detail">
        <div className="sales-detail-head">
          <div>
            <h2 id="sales-detail-title">{lead ? lead.title : 'Lead details'}</h2>
            {lead && (
              <p className="su-muted">
                {lead.category || 'Uncategorized'} · Version {lead.version} · Updated {dateLabel(lead.updated_at, true)}
              </p>
            )}
          </div>
          <div className="sales-actions">
            {lead && (
              <Button disabled={readOnly || busy} onClick={() => onEdit(lead)}>
                Edit lead
              </Button>
            )}
            <Button disabled={busy} onClick={onClose}>Close</Button>
          </div>
        </div>

        {error && <State kind="error">{error}</State>}

        {loading ? (
          <State kind="loading">Loading lead details…</State>
        ) : lead ? (
          <>
            <div className="sales-detail-grid">
              <div className="sales-detail-item">
                <span>Stage</span>
                <div>
                  <Status tone={salesStageTone(lead.stage)}>{salesStageLabels[lead.stage]}</Status>
                </div>
              </div>
              <div className="sales-detail-item">
                <span>Priority</span>
                <strong>{lead.priority}</strong>
              </div>
              <div className="sales-detail-item">
                <span>Estimated value</span>
                <strong>
                  {lead.estimated_value === null ? 'Not estimated' : `${lead.currency} ${lead.estimated_value}`}
                </strong>
              </div>
              <div className="sales-detail-item">
                <span>Expected close</span>
                <strong>
                  {lead.expected_close_date ? dateLabel(lead.expected_close_date) : 'Not set'}
                </strong>
              </div>
            </div>

            <label className="sales-field">
              <span>Quick stage change</span>
              <select
                value={lead.stage}
                disabled={readOnly || busy}
                onChange={e => quickStageChange(e.target.value)}
              >
                {Object.entries(salesStageLabels).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>

            <section className="sales-detail-section">
              <h3>Associated contact</h3>
              {lead.contact_id ? (
                <div className="sales-source-card">
                  <div>
                    <strong>{lead.contact_name || `Contact #${lead.contact_id}`}</strong>
                    <small>
                      {lead.contact_email || 'No email'}
                      {lead.contact_phone ? ` · ${lead.contact_phone}` : ''}
                    </small>
                  </div>
                  <Link className="sales-detail-link" href={`/dashboard/contacts/${lead.contact_id}`}>
                    Open contact
                  </Link>
                </div>
              ) : (
                <p className="su-muted">No contact associated with this lead.</p>
              )}
            </section>

            <section className="sales-detail-section">
              <h3>Preserved submission references</h3>
              {sources.length ? (
                <ul className="sales-source-list">
                  {sources.map(src => (
                    <li key={`${src.resource}:${src.record_id}`} className="sales-source-card">
                      <div>
                        <strong>{src.sender_name || `${src.resource} #${src.record_id}`}</strong>
                        <small>
                          {src.resource === 'contacts' ? 'Contact form' : 'Service / booking'} #{src.record_id}
                          {src.summary ? ` · ${src.summary}` : ''}
                          {src.submitted_at ? ` · Received ${dateLabel(src.submitted_at, true)}` : ''}
                        </small>
                      </div>
                      <Link className="sales-detail-link" href={`/dashboard/${src.resource}/${src.record_id}`}>
                        View original
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="su-muted">Created manually (no original submission link).</p>
              )}
            </section>

            <section className="sales-detail-section">
              <h3>Activity history</h3>
              {activity.length ? (
                <ul className="sales-activity-list">
                  {activity.map(item => (
                    <li key={item.id} className="sales-activity-item">
                      <div className="sales-activity-head">
                        <strong>{item.event_type.replaceAll('_', ' ')}</strong>
                        <small className="su-muted">{dateLabel(item.created_at, true)}</small>
                      </div>
                      {(item.previous_value || item.new_value) && (
                        <small className="su-muted">
                          {item.previous_value ? `From ${formatActivityValue(item.previous_value)} ` : ''}
                          {item.new_value ? `→ ${formatActivityValue(item.new_value)}` : ''}
                        </small>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="su-muted">No activity recorded yet.</p>
              )}
            </section>
          </>
        ) : null}
      </div>
    </dialog>
  );
}

export default function SalesLeads({
  refresh,
  readOnly
}) {
  const [search,setSearch] = useState('');
  const [stage,setStage] = useState('');
  const [priority,setPriority] = useState('');
  const [page,setPage] = useState(1);
  const [data,setData] = useState(null);
  const [stats,setStats] = useState(null);
  const [error,setError] = useState('');
  const [statsError,setStatsError] = useState('');
  const [loading,setLoading] = useState(true);
  const [revision,setRevision] = useState(0);
  const [statsRevision,setStatsRevision] = useState(0);
  const [view,setView] = useState('table');
  const [editor,setEditor] = useState(null);
  const [detailId,setDetailId] = useState(null);

  useEffect(()=>{
    const controller = new AbortController();

    setLoading(true);
    setError('');

    const timer = setTimeout(async()=>{
      try {
        const params = new URLSearchParams({
          search,stage,priority,
          page:String(page)
        });

        const result = await adminApi(
          `sales-leads?${params}`,
          {signal:controller.signal}
        );

        if(!controller.signal.aborted)
          setData(result);
      } catch(e) {
        if(!controller.signal.aborted)
          setError(e.message);
      } finally {
        if(!controller.signal.aborted)
          setLoading(false);
      }
    },250);

    return ()=>{
      clearTimeout(timer);
      controller.abort();
    };
  },[
    search,stage,priority,page,
    refresh,revision
  ]);

  useEffect(()=>{
    const controller = new AbortController();

    setStats(null);
    setStatsError('');

    adminApi('sales-leads/stats',{
      signal:controller.signal
    }).then(result=>{
      if(!controller.signal.aborted)
        setStats(result);
    }).catch(e=>{
      if(!controller.signal.aborted)
        setStatsError(e.message);
    });

    return ()=>controller.abort();
  },[refresh,revision,statsRevision]);

  function saved() {
    setEditor(null);
    setPage(1);
    setRevision(value=>value+1);
  }

  return (
    <DesignSurface>
      <Card
        title="Sales pipeline"
        description="Manage project opportunities, contact associations, and conversion progress."
      >
        <div className="sales-actions">
          <Button
            variant={view==='table'?'primary':'secondary'}
            onClick={()=>setView('table')}
          >
            List view
          </Button>

          <Button
            variant={view==='kanban'?'primary':'secondary'}
            onClick={()=>setView('kanban')}
          >
            Kanban board
          </Button>

          <Button
            onClick={()=>setRevision(v=>v+1)}
          >
            Refresh
          </Button>

          <Button
            variant="primary"
            disabled={readOnly}
            onClick={()=>setEditor({lead:null})}
          >
            + New lead
          </Button>
        </div>

        {statsError&&
          <State kind="error">
            Pipeline statistics: {statsError}
          </State>
        }

        <div className="sales-metrics">
          {[
            ['Total leads','total'],
            ['Active leads','active'],
            ['Won','won'],
            ['On hold','on_hold']
          ].map(([label,key])=>
            <div
              className="sales-metric"
              key={key}
            >
              <span>{label}</span>
              <strong>
                {stats?.[key] ?? 'Unavailable'}
              </strong>
            </div>
          )}
        </div>

        {stats?.values?.length>0&&
          <details className="sales-values">
            <summary>Estimated values by currency</summary>
            {stats.values.map(row=>
              <div
                key={`${row.currency}-${row.stage}`}
              >
                {salesStageLabels[row.stage]}:
                {' '}
                {row.estimated_value===null
                  ?'Not estimated'
                  :`${row.currency} ${row.estimated_value}`
                }
              </div>
            )}
          </details>
        }

        <div className="sales-filters">
          <Field
            label="Search leads"
            value={search}
            maxLength={120}
            onChange={event=>{
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Title, category, contact name or email"
          />

          <label className="sales-field">
            <span>Stage</span>
            <select
              value={stage}
              onChange={event=>{
                setStage(event.target.value);
                setPage(1);
              }}
            >
              <option value="">All stages</option>
              {Object.entries(salesStageLabels)
                .map(([value,label])=>
                  <option key={value} value={value}>
                    {label}
                  </option>
                )
              }
            </select>
          </label>

          <label className="sales-field">
            <span>Priority</span>
            <select
              value={priority}
              onChange={event=>{
                setPriority(event.target.value);
                setPage(1);
              }}
            >
              <option value="">All priorities</option>
              {salesPriorities.map(value=>
                <option key={value} value={value}>
                  {value}
                </option>
              )}
            </select>
          </label>
        </div>

        {view === 'kanban' ? (
          <SalesKanbanBoard
            search={search}
            priority={priority}
            refresh={refresh}
            revision={revision}
            readOnly={readOnly}
            onSelectLead={id => setDetailId(id)}
            onEditLead={leadRow => setEditor({ lead: leadRow })}
            onBoardChanged={() => setStatsRevision(v => v + 1)}
          />
        ) : loading?
          <State kind="loading">
            Loading sales leads...
          </State>
        :error?
          <State kind="error">{error}</State>
        :!data?.data?.length?
          <State>
            No matching sales leads.
          </State>
        :
          <div
            className="su-table-wrap"
            role="region"
            aria-label="Sales leads"
            tabIndex={0}
          >
            <table className="su-table">
              <caption>Sales leads</caption>

              <thead>
                <tr>
                  <th scope="col">Lead</th>
                  <th scope="col">Contact</th>
                  <th scope="col">Stage</th>
                  <th scope="col">Estimated value</th>
                  <th scope="col">Close date</th>
                  <th scope="col">Priority</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>

              <tbody>
                {data.data.map(lead=>
                  <tr key={lead.id}>
                    <td>
                      <button
                        type="button"
                        className="sales-title-btn"
                        onClick={()=>setDetailId(lead.id)}
                      >
                        {lead.title}
                      </button>
                      <small className="sales-category">
                        {lead.category || 'Uncategorized'}
                        {lead.source_resource ? ` · Converted (${lead.source_resource} #${lead.source_record_id})` : ''}
                      </small>
                    </td>
                    <td>
                      {lead.contact_id ? (
                        <div>
                          <strong>{lead.contact_name || `Contact #${lead.contact_id}`}</strong>
                          <small className="sales-category">{lead.contact_email || ''}</small>
                        </div>
                      ) : (
                        <span className="su-muted">Unlinked</span>
                      )}
                    </td>
                    <td>
                      <Status tone={salesStageTone(lead.stage)}>
                        {salesStageLabels[lead.stage]}
                      </Status>
                    </td>
                    <td>
                      {lead.estimated_value===null
                        ?'Not estimated'
                        :`${lead.currency} ${lead.estimated_value}`
                      }
                    </td>
                    <td>
                      {lead.expected_close_date
                        ? dateLabel(lead.expected_close_date)
                        : <span className="su-muted">Not set</span>
                      }
                    </td>
                    <td>{lead.priority}</td>
                    <td>
                      <div className="sales-row-actions">
                        <Button onClick={()=>setDetailId(lead.id)}>
                          Details
                        </Button>
                        <Button
                          disabled={readOnly}
                          onClick={()=>setEditor({lead})}
                        >
                          Edit
                        </Button>
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        }

        {view === 'table' && (
          <div className="sales-pagination">
            <Button
              disabled={loading||page<=1}
              onClick={()=>setPage(p=>p-1)}
            >
              Previous
            </Button>

            <span>
              Page {page}
              {data&&!loading&&!error
                ?` · ${data.count} leads`
                :''
              }
            </span>

            <Button
              disabled={
                loading||!!error||
                !data||page*data.limit>=data.count
              }
              onClick={()=>setPage(p=>p+1)}
            >
              Next
            </Button>
          </div>
        )}

        {detailId&&
          <LeadDetail
            leadId={detailId}
            readOnly={readOnly}
            onClose={()=>setDetailId(null)}
            onChanged={()=>setRevision(v=>v+1)}
            onEdit={leadRow=>{
              setDetailId(null);
              setEditor({lead:leadRow});
            }}
          />
        }

        {editor&&
          <LeadEditor
            lead={editor.lead}
            onClose={()=>setEditor(null)}
            onSaved={saved}
          />
        }
      </Card>
    </DesignSurface>
  );
}
