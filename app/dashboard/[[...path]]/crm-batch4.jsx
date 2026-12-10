'use client';

import { useEffect, useState } from 'react';
import { adminApi, jsonRequest } from '../../../lib/dashboard-client.mjs';
import { DesignSurface, Card, Button, Field, State, Status } from '../ui/primitives';
import './crm-batch4.css';

const leadTargetFields = [
  ['title', 'Title (required)'],
  ['category', 'Category'],
  ['stage', 'Stage'],
  ['priority', 'Priority'],
  ['estimated_value', 'Estimated value'],
  ['currency', 'Currency'],
  ['expected_close_date', 'Expected close date']
];

const contactTargetFields = [
  ['name', 'Name (required)'],
  ['email', 'Email (required)'],
  ['phone', 'Phone']
];

function detectHeaders(text) {
  const firstLine = String(text || '').split(/\r?\n/).find(l => l.trim());
  if (!firstLine) return [];
  return firstLine.split(',').map(h => h.trim().replace(/^"|"$/g, '')).filter(Boolean);
}

export function CrmAnalyticsPanel({ refresh }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const c = new AbortController();
    setLoading(true);
    setError('');
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    adminApi(`crm-analytics?${params}`, { signal: c.signal })
      .then(res => { if (!c.signal.aborted) setData(res); })
      .catch(e => { if (!c.signal.aborted) setError(e.message); })
      .finally(() => { if (!c.signal.aborted) setLoading(false); });
    return () => c.abort();
  }, [from, to, refresh]);

  return (
    <DesignSurface>
      <Card title="CRM analytics & reports" description="Real-database pipeline conversion, deal value estimates, appointment breakdowns, and submission trends.">
        <div className="crm-b4-filters">
          <Field label="From date (UTC)" type="date" value={from} onChange={e => setFrom(e.target.value)} />
          <Field label="To date (UTC)" type="date" value={to} onChange={e => setTo(e.target.value)} />
          {(from || to) && <Button onClick={() => { setFrom(''); setTo(''); }}>Clear dates</Button>}
        </div>

        {loading ? <State kind="loading">Loading CRM analytics…</State> : error ? <State kind="error">{error}</State> : data && (
          <div className="crm-b4-stack">
            <div className="crm-b4-kpis">
              {[
                ['Total leads', data.leads.total],
                ['Active leads', data.leads.active],
                ['Won / Lost', `${data.leads.won} / ${data.leads.lost}`],
                ['Win rate (decided)', data.leads.win_rate_percent == null ? 'N/A' : `${data.leads.win_rate_percent}%`],
                ['Submissions', data.conversion.total_submissions],
                ['Converted to leads', `${data.conversion.converted_submissions} (${data.conversion.submission_to_lead_percent ?? 0}%)`]
              ].map(([lbl, val]) => (
                <div className="crm-b4-kpi" key={lbl}>
                  <span>{lbl}</span>
                  <strong>{val}</strong>
                </div>
              ))}
            </div>

            <div className="crm-b4-notice" role="note">
              <Status tone="info">Estimated pipeline values</Status>
              <span>{data.revenue_disclaimer}</span>
            </div>

            <div className="crm-b4-grid">
              <section className="crm-b4-panel">
                <h3>Estimated deal values by currency</h3>
                {data.estimated_deal_values.length ? (
                  <div className="su-table-wrap" tabIndex={0}>
                    <table className="su-table">
                      <thead><tr><th>Currency</th><th>Active est.</th><th>Won est.</th><th>Lost est.</th><th>Total est.</th></tr></thead>
                      <tbody>
                        {data.estimated_deal_values.map(row => (
                          <tr key={row.currency}>
                            <td><strong>{row.currency}</strong></td>
                            <td>{row.active_estimated}</td>
                            <td>{row.won_estimated}</td>
                            <td>{row.lost_estimated}</td>
                            <td>{row.total_estimated}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="su-muted">No estimated values recorded in this range.</p>}
              </section>

              <section className="crm-b4-panel">
                <h3>Pipeline distribution &amp; lead sources</h3>
                <div className="crm-b4-lists">
                  <div>
                    <strong>By stage</strong>
                    <ul>
                      {Object.entries(data.leads.stages).map(([stage, total]) => (
                        <li key={stage}><span>{stage.replaceAll('_', ' ')}</span><strong>{total}</strong></li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <strong>By origin source</strong>
                    {data.sources.length ? (
                      <ul>
                        {data.sources.map(src => (
                          <li key={src.source_type}>
                            <span>{src.source_type}</span>
                            <strong>{src.lead_count} ({src.won_count} won)</strong>
                          </li>
                        ))}
                      </ul>
                    ) : <p className="su-muted">No leads in range.</p>}
                  </div>
                </div>
              </section>

              <section className="crm-b4-panel">
                <h3>Appointment analytics ({data.appointments.total} total)</h3>
                <div className="crm-b4-lists">
                  <div>
                    <strong>By status</strong>
                    <ul>
                      {Object.entries(data.appointments.by_status).map(([st, total]) => (
                        <li key={st}><span>{st}</span><strong>{total}</strong></li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <strong>By meeting type</strong>
                    {data.appointments.by_meeting_type.length ? (
                      <ul>
                        {data.appointments.by_meeting_type.map(m => (
                          <li key={m.meeting_type}><span>{m.meeting_type.replaceAll('_', ' ')}</span><strong>{m.total}</strong></li>
                        ))}
                      </ul>
                    ) : <p className="su-muted">No appointments in range.</p>}
                  </div>
                </div>
              </section>

              <section className="crm-b4-panel">
                <h3>Submission trends</h3>
                {data.submission_trends.length ? (
                  <div className="su-table-wrap" tabIndex={0}>
                    <table className="su-table">
                      <thead><tr><th>Date (UTC)</th><th>Type</th><th>Count</th></tr></thead>
                      <tbody>
                        {data.submission_trends.slice(0, 15).map((t, idx) => (
                          <tr key={`${t.day}-${t.submission_kind}-${idx}`}>
                            <td>{t.day}</td>
                            <td>{t.submission_kind}</td>
                            <td><strong>{t.total}</strong></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="su-muted">No submissions recorded in range.</p>}
              </section>
            </div>
          </div>
        )}
      </Card>
    </DesignSurface>
  );
}

export function CrmCsvPanel({ readOnly, onImported }) {
  const [entity, setEntity] = useState('leads');
  const [csvText, setCsvText] = useState('');
  const [mapping, setMapping] = useState({});
  const [preview, setPreview] = useState(null);
  const [confirmImport, setConfirmImport] = useState(false);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [skipInvalid, setSkipInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const headers = detectHeaders(csvText);
  const targetFields = entity === 'leads' ? leadTargetFields : contactTargetFields;

  function onFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setNotice('');
    setPreview(null);
    setConfirmImport(false);
    if (file.size > 262144) {
      setError('CSV file exceeds 256 KB limit.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setCsvText(String(reader.result || ''));
    };
    reader.readAsText(file);
  }

  async function runPreview() {
    if (busy || !csvText.trim()) return;
    setBusy(true);
    setError('');
    setNotice('');
    setConfirmImport(false);
    try {
      const res = await adminApi('crm-csv/import', jsonRequest('POST', {
        entity,
        csvText,
        mapping,
        mode: 'preview'
      }));
      setPreview(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function commit() {
    if (busy || readOnly || !confirmImport || !preview) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await adminApi('crm-csv/import', jsonRequest('POST', {
        entity,
        csvText,
        mapping,
        mode: 'commit',
        confirmImport: true,
        skipDuplicates,
        skipInvalid
      }));
      setNotice(`Imported ${res.importedCount} ${entity} (skipped ${res.skippedDuplicates} duplicates, ${res.skippedInvalid} invalid).`);
      setPreview(null);
      setConfirmImport(false);
      onImported?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <DesignSurface>
      <Card title="CSV import & export" description="Export sanitized CRM data or import synthetic/validated CSV batches with field mapping and duplicate checks.">
        <div className="crm-b4-export">
          <a className="su-button" href="/api/admin/crm-csv/export?entity=leads" download="crm-sales-leads.csv">
            Export sales leads CSV
          </a>
          <a className="su-button" href="/api/admin/crm-csv/export?entity=contacts" download="crm-contacts.csv">
            Export contacts CSV
          </a>
        </div>

        <div className="crm-b4-import-box">
          <div className="crm-b4-filters">
            <label className="sales-field">
              <span>Import target</span>
              <select value={entity} onChange={e => { setEntity(e.target.value); setPreview(null); setMapping({}); setConfirmImport(false); }}>
                <option value="leads">Sales leads</option>
                <option value="contacts">Manual contacts</option>
              </select>
            </label>
            <label className="sales-field">
              <span>Upload CSV file (max 256 KB / 500 rows)</span>
              <input className="su-input" type="file" accept=".csv,text/csv" disabled={readOnly || busy} onChange={onFile} />
            </label>
          </div>

          <label className="sales-field">
            <span>Or paste CSV content</span>
            <textarea
              className="su-input"
              rows={4}
              disabled={readOnly || busy}
              placeholder={entity === 'leads' ? 'title,category,stage,priority,estimated_value,currency\nSample Deal,Web,new,normal,25000,INR' : 'name,email,phone\nJane Doe,jane@example.invalid,+919999000111'}
              value={csvText}
              onChange={e => { setCsvText(e.target.value); setPreview(null); setConfirmImport(false); }}
            />
          </label>

          {headers.length > 0 && (
            <div className="crm-b4-mapping">
              <strong>Field mapping</strong>
              <div className="crm-b4-map-grid">
                {targetFields.map(([field, label]) => (
                  <label className="sales-field" key={field}>
                    <span>{label}</span>
                    <select
                      value={mapping[field] || (headers.includes(field) ? field : '')}
                      onChange={e => setMapping(prev => ({ ...prev, [field]: e.target.value }))}
                    >
                      <option value="">(Auto / Unmapped)</option>
                      {headers.map(h => <option key={h} value={h}>{h}</option>)}
                    </select>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="sales-actions">
            <Button disabled={busy || !csvText.trim()} onClick={runPreview}>Preview import</Button>
          </div>

          {error && <State kind="error">{error}</State>}
          {notice && <State>{notice}</State>}

          {preview && (
            <div className="crm-b4-preview" role="region" aria-label="CSV import preview">
              <div className="crm-b4-kpis">
                <div className="crm-b4-kpi"><span>Total rows</span><strong>{preview.totalRows}</strong></div>
                <div className="crm-b4-kpi"><span>Valid</span><strong>{preview.validCount}</strong></div>
                <div className="crm-b4-kpi"><span>Errors</span><strong>{preview.invalidCount}</strong></div>
                <div className="crm-b4-kpi"><span>Duplicate warnings</span><strong>{preview.duplicateCount}</strong></div>
              </div>

              {preview.errors.length > 0 && (
                <div className="crm-b4-warnings" role="alert">
                  <strong>Validation errors</strong>
                  <ul>{preview.errors.map(err => <li key={err.row}>Row {err.row}: {err.message}</li>)}</ul>
                </div>
              )}

              {preview.duplicates.length > 0 && (
                <div className="crm-b4-warnings">
                  <strong>Duplicate warnings</strong>
                  <ul>{preview.duplicates.map(d => <li key={`${d.row}-${d.value}`}>Row {d.row} ({d.value}): {d.reason}</li>)}</ul>
                </div>
              )}

              <div className="crm-b4-confirm-controls">
                <label className="crm-b4-check">
                  <input type="checkbox" checked={skipDuplicates} onChange={e => setSkipDuplicates(e.target.checked)} />
                  <span>Skip duplicate rows</span>
                </label>
                <label className="crm-b4-check">
                  <input type="checkbox" checked={skipInvalid} onChange={e => setSkipInvalid(e.target.checked)} />
                  <span>Skip invalid rows</span>
                </label>
                <label className="crm-b4-check">
                  <input type="checkbox" checked={confirmImport} onChange={e => setConfirmImport(e.target.checked)} />
                  <span>I have reviewed the preview and confirm importing these records</span>
                </label>
                <Button variant="primary" disabled={readOnly || busy || !confirmImport} onClick={commit}>
                  Confirm &amp; import CSV
                </Button>
              </div>
            </div>
          )}
        </div>
      </Card>
    </DesignSurface>
  );
}
