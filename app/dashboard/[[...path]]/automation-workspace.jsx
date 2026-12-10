'use client';
import { useEffect, useState, useCallback } from 'react';
import { adminApi as api, jsonRequest } from '../../../lib/dashboard-client.mjs';
import './ideas-workspace.css';

export default function AutomationWorkspace({ refresh, readOnly }) {
  const [data, setData] = useState(null);
  const [detail, setDetail] = useState(null);
  const [tab, setTab] = useState('history'); // history | workflows | manual | meta
  const [filters, setFilters] = useState({ search: '', workflow_id: 'all', integration: 'all', status: 'all', page: 1 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [metaForm, setMetaForm] = useState({ workflow_id: '', display_name: '', category: 'general', tagsText: '', schedule_summary: '', allow_synthetic_test: true, project_workspace_id: '', crm_lead_id: '', task_id: '' });
  const [synthForm, setSynthForm] = useState({ workflow_id: 'synth-health-check', workflow_name: 'Synthetic Smoke Inspection', idempotency_key: '', confirm: false, reason: '' });

  const loadAll = useCallback(async () => {
    setError('');
    try {
      const qs = new URLSearchParams({
        search: filters.search,
        workflow_id: filters.workflow_id,
        integration: filters.integration,
        status: filters.status,
        page: String(filters.page),
        limit: '15'
      });
      const res = await api(`automation-center?${qs.toString()}`);
      setData(res);
    } catch (e) {
      setError(e.message);
    }
  }, [filters]);

  useEffect(() => { loadAll(); }, [loadAll, refresh]);

  async function openDetail(id) {
    try {
      const res = await api(`automation-center/executions/${id}`);
      setDetail(res.execution);
    } catch (e) {
      setError(e.message);
    }
  }

  async function queueRetry(id) {
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api(`automation-center/executions/${id}/retry`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      setNotice(`Retry queued safely (#${res.id}, delay ${res.delay_seconds}s, execution_started=${String(res.execution_started)}).`);
      await loadAll();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function syncAlerts() {
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api('automation-center/alerts-sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      setNotice(`Checked ${res.checked_workflows} workflows; queued ${res.notifications_recorded} alert notification(s).`);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveMeta(event) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('automation-center/metadata', jsonRequest('POST', {
        workflow_id: metaForm.workflow_id,
        display_name: metaForm.display_name,
        category: metaForm.category,
        tags: metaForm.tagsText.split(',').map(s => s.trim()).filter(Boolean),
        schedule_summary: metaForm.schedule_summary,
        allow_synthetic_test: Boolean(metaForm.allow_synthetic_test),
        project_workspace_id: metaForm.project_workspace_id || null,
        crm_lead_id: metaForm.crm_lead_id || null,
        task_id: metaForm.task_id || null
      }));
      setNotice('Dashboard workflow metadata saved (production n8n workflow untouched).');
      await loadAll();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function runSynthetic(event) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api('automation-center/manual-run', jsonRequest('POST', {
        ...synthForm,
        idempotency_key: synthForm.idempotency_key || `synth-${Date.now()}`
      }));
      setNotice(`Synthetic test run ${res.duplicate ? 'deduplicated' : 'recorded'} (#${res.execution_id}).`);
      setSynthForm(p => ({ ...p, confirm: false, reason: '' }));
      await loadAll();
    } catch (e) {
      setError(e.message);
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <section className="md10-wrap" aria-label="Automation Center workspace">
        {error ? <p className="feedback error" role="alert">{error}</p> : <p className="su-muted">Loading automation telemetry…</p>}
      </section>
    );
  }

  const ov = data.tracked_overview;
  const targets = data.available_targets || { project_workspaces: [], crm_leads: [], tasks: [] };

  return (
    <section className="md10-wrap" aria-label="Automation Center workspace">
      {error && <p className="feedback error" role="alert">{error}</p>}
      {notice && <p className="feedback notice" role="status">{notice}</p>}

      <div className="md10-toolbar">
        <span className="md10-badge">{data.scope_notice}</span>
        <button type="button" className="button secondary" disabled={readOnly || busy} onClick={syncAlerts}>Sync Automation Alerts</button>
      </div>

      <div className="md10-metrics" aria-label="Automation metrics">
        <div className="md10-metric"><span>Tracked Runs</span><strong>{ov.total}</strong></div>
        <div className="md10-metric"><span>Succeeded</span><strong>{ov.succeeded}</strong></div>
        <div className="md10-metric"><span>Failed</span><strong>{ov.failed}</strong></div>
        <div className="md10-metric"><span>Success Rate</span><strong>{ov.success_rate_percent !== null ? `${ov.success_rate_percent}%` : 'N/A'}</strong></div>
        <div className="md10-metric"><span>Avg Duration</span><strong>{ov.avg_duration_ms !== null ? `${ov.avg_duration_ms} ms` : 'N/A'}</strong></div>
        <div className="md10-metric"><span>n8n Collector Workflows</span><strong>{data.n8n_collector.total_snapshot_workflows}</strong></div>
      </div>

      <div className="md10-tabs" role="tablist">
        {[
          ['history', `Execution History (${data.history.total})`],
          ['workflows', `Workflow Inventory & Health (${data.workflows.length})`],
          ['manual', 'Controlled Manual Synthetic Run'],
          ['meta', `Categories & Links (${data.metadata.length})`]
        ].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'button primary' : 'button secondary'} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {tab === 'history' && (
        <div className="md10-list">
          <div className="md10-filters" role="search">
            <input aria-label="Search executions" placeholder="Search workflow name or correlation ID..." value={filters.search} onChange={e => setFilters({ ...filters, page: 1, search: e.target.value })} />
            <select aria-label="Filter provider" value={filters.integration} onChange={e => setFilters({ ...filters, page: 1, integration: e.target.value })}>
              <option value="all">All integrations</option>
              {['github', 'n8n', 'gaming', 'job_hunter'].map(p => <option key={p} value={p}>{p}</option>)}
            </select>
            <select aria-label="Filter status" value={filters.status} onChange={e => setFilters({ ...filters, page: 1, status: e.target.value })}>
              <option value="all">All statuses</option>
              {['queued', 'running', 'succeeded', 'failed', 'uncertain', 'cancelled'].map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>

          {data.history.data.map(row => (
            <div key={row.id} className="md10-subitem">
              <div className="md10-toolbar">
                <strong>{row.workflow_name} ({row.integration} · {row.operation})</strong>
                <div className="md10-badges">
                  <span className="md10-badge accent">{row.status}</span>
                  {row.stale && <span className="md10-badge">Stale</span>}
                  {row.duration_ms !== null && <span className="md10-badge">{row.duration_ms} ms</span>}
                  <button type="button" className="button secondary" onClick={() => openDetail(row.id)}>Inspect</button>
                  {row.retry?.eligible && <button type="button" className="button primary" disabled={readOnly || busy} onClick={() => queueRetry(row.id)}>Queue Retry</button>}
                </div>
              </div>
              <small>ID #{row.id} · corr {row.correlation_id} {row.error_code ? `· error ${row.error_code}` : ''}</small>
            </div>
          ))}
          {data.history.data.length === 0 && <p className="su-muted">No tracked executions match filter.</p>}
          {detail && (
            <div className="md10-panel">
              <h4>Redacted Execution #{detail.id}: {detail.workflow_name}</h4>
              <small>Status: {detail.status} · Retries: {detail.retry_count} · Eligible: {String(detail.retry?.eligible)}</small>
            </div>
          )}
        </div>
      )}

      {tab === 'workflows' && (
        <div className="md10-list">
          {data.workflows.map(wf => (
            <div key={wf.id} className="md10-subitem">
              <div className="md10-toolbar">
                <strong>{wf.name}</strong>
                <div className="md10-badges">
                  <span className="md10-badge">{wf.source}</span>
                  <span className="md10-badge">{wf.category}</span>
                  <span className="md10-badge accent">{wf.active ? 'active in n8n' : 'inactive/local'}</span>
                </div>
              </div>
              <small>Folder: {wf.folder} {wf.schedule_summary ? `· Schedule: ${wf.schedule_summary}` : ''}</small>
            </div>
          ))}
          {data.workflow_health.map(wh => (
            <div key={wh.workflow_id + wh.integration} className="md10-subitem">
              <strong>Health: {wh.workflow_name} ({wh.integration})</strong>
              <small>Recent failures: {wh.recent_failures} · Stale: {wh.stale_jobs}</small>
            </div>
          ))}
        </div>
      )}

      {tab === 'manual' && (
        <form className="md10-panel" onSubmit={runSynthetic}>
          <h4>Controlled Manual Synthetic Workflow Trigger (Production n8n Blocked)</h4>
          <div className="md10-grid-2">
            <div className="md10-field"><label htmlFor="sy-id">Synthetic Workflow ID (`synth-...`)</label><input id="sy-id" required value={synthForm.workflow_id} onChange={e => setSynthForm({ ...synthForm, workflow_id: e.target.value })} /></div>
            <div className="md10-field"><label htmlFor="sy-name">Name</label><input id="sy-name" required value={synthForm.workflow_name} onChange={e => setSynthForm({ ...synthForm, workflow_name: e.target.value })} /></div>
            <div className="md10-field"><label htmlFor="sy-key">Idempotency Key</label><input id="sy-key" placeholder="auto-generated if empty" value={synthForm.idempotency_key} onChange={e => setSynthForm({ ...synthForm, idempotency_key: e.target.value })} /></div>
            <div className="md10-field"><label htmlFor="sy-rsn">Reason</label><input id="sy-rsn" required value={synthForm.reason} onChange={e => setSynthForm({ ...synthForm, reason: e.target.value })} /></div>
          </div>
          <label><input type="checkbox" checked={synthForm.confirm} onChange={e => setSynthForm({ ...synthForm, confirm: e.target.checked })} /> Confirm synthetic execution (no production side effects)</label>
          <button type="submit" className="button primary" disabled={readOnly || busy}>Run Synthetic Test</button>
        </form>
      )}

      {tab === 'meta' && (
        <form className="md10-panel" onSubmit={saveMeta}>
          <h4>Dashboard Category & Relationship Metadata (n8n Unmodified)</h4>
          <div className="md10-grid-2">
            <div className="md10-field"><label htmlFor="mt-id">Workflow ID</label><input id="mt-id" required value={metaForm.workflow_id} onChange={e => setMetaForm({ ...metaForm, workflow_id: e.target.value })} /></div>
            <div className="md10-field"><label htmlFor="mt-cat">Dashboard Category</label><input id="mt-cat" value={metaForm.category} onChange={e => setMetaForm({ ...metaForm, category: e.target.value })} /></div>
            <div className="md10-field">
              <label htmlFor="mt-ws">Project Workspace</label>
              <select id="mt-ws" value={metaForm.project_workspace_id} onChange={e => setMetaForm({ ...metaForm, project_workspace_id: e.target.value })}>
                <option value="">None</option>
                {targets.project_workspaces.map(w => <option key={w.id} value={w.id}>{w.title}</option>)}
              </select>
            </div>
            <div className="md10-field">
              <label htmlFor="mt-lead">CRM Lead</label>
              <select id="mt-lead" value={metaForm.crm_lead_id} onChange={e => setMetaForm({ ...metaForm, crm_lead_id: e.target.value })}>
                <option value="">None</option>
                {targets.crm_leads.map(l => <option key={l.id} value={l.id}>{l.title}</option>)}
              </select>
            </div>
          </div>
          <button type="submit" className="button primary" disabled={readOnly || busy}>Save Workflow Metadata</button>
        </form>
      )}
    </section>
  );
}
