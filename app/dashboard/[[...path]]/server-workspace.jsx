'use client';
import StorageWorkspace from './storage-workspace';
import { useEffect, useState, useCallback } from 'react';
import { adminApi as api, jsonRequest } from '../../../lib/dashboard-client.mjs';
import './ideas-workspace.css';

const statusLabels = {
  available: 'Available', unavailable: 'Unavailable', unknown: 'Unknown',
  running: 'Service running', stopped: 'Stopped', failed: 'Failed',
  containers_running: 'Containers running', containers_stopped: 'Containers stopped',
  containers_not_all_running: 'Partially running', reported_online: 'Reported online',
  healthy: 'Healthy', unhealthy: 'Unhealthy', exited: 'Exited'
};
const sourceLabels = {
  read_only_app_ping: 'Direct application query', verified_collector: 'Collector reported',
  collector_container_state: 'Container state only', collector_unavailable: 'No fresh telemetry',
  not_reported_by_collector: 'Not reported', collector_systemd_state: 'Systemd service state'
};
const label = (value, labels = statusLabels) => labels[value] || 'Unknown';
const metric = (value, unit) => Number.isFinite(value) ? `${value.toFixed(2)} ${unit}` : 'Unavailable';

export default function ServerWorkspace({ refresh, readOnly }) {
  const [overview, setOverview] = useState(null);
  const [logs, setLogs] = useState(null),[logError,setLogError]=useState(''),[logRevision,setLogRevision]=useState(0);
  const [tab, setTab] = useState('services'); // services | host | containers | logs | backups | ops
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [backupForm, setBackupForm] = useState({ backup_name: '', target_scope: '', storage_location: '', byte_size: '0', checksum_sha256: '' });
  const [opForm, setOpForm] = useState({ service_name: 'PostgreSQL', operation_type: 'inspect_status', confirmed: false, reason: '' });

  const loadAll = useCallback(async () => {
    setError('');
    try {
      setOverview(await api('server/overview'));
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll, refresh]);
  useEffect(()=>{
    if(tab!=='logs')return;
    const controller=new AbortController();
    setLogError('');
    api('server/logs',{signal:controller.signal}).then(result=>{
      if(!controller.signal.aborted)setLogs(result.data||[]);
    }).catch(error=>{
      if(!controller.signal.aborted)setLogError(error.message);
    });
    return ()=>controller.abort();
  },[tab,refresh,logRevision]);


  async function captureNow() {
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api('server/capture', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      setNotice(`Captured read-only health snapshot (${res.status}, ${res.alerts.length} alert(s)).`);
      await loadAll();
      setLogRevision(n=>n+1);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveBackup(event) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('server/backups', jsonRequest('POST', { ...backupForm, byte_size: Number(backupForm.byte_size || 0) }));
      setBackupForm({ backup_name: '', target_scope: '', storage_location: '', byte_size: '0', checksum_sha256: '' });
      setNotice('Backup metadata recorded (fresh restoration remains unverified).');
      await loadAll();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function submitOp(event) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api('server/operations', jsonRequest('POST', opForm));
      setOpForm(p => ({ ...p, confirmed: false, reason: '' }));
      setNotice(`Controlled operation ${res.status}: ${res.service_name} (${res.operation_type}).`);
      await loadAll();
    } catch (e) {
      setError(e.message);
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  if (!overview) {
    return (
      <section className="md10-wrap server-control-workspace" aria-label="Server Control workspace">
        {error ? <p className="feedback error" role="alert">{error}</p> : <p className="su-muted">Loading read-only server diagnostics…</p>}
      </section>
    );
  }

  return (
    <section className="md10-wrap server-control-workspace" aria-label="Server Control workspace">
      {error && <p className="feedback error" role="alert">{error}</p>}
      {notice && <p className="feedback notice" role="status">{notice}</p>}

      <div className="md10-toolbar">
        <div className="md10-badges">
          <span className="md10-badge accent">Read-Only Collector Mode</span>
          <span className="md10-badge">Collector: {overview.collector.fresh ? 'Fresh' : 'Stale / Offline'}</span>
          <span className="md10-badge">Shell/Docker Socket: Disabled</span>
        </div>
        <button type="button" className="button secondary" disabled={readOnly || busy} onClick={captureNow}>Capture Health Snapshot</button>
      </div>

      <div className="md10-metrics" aria-label="Server telemetry overview">
        {['postgres', 'mysql'].map(key => {
          const db = overview.databases[key];
          return <div key={key} className="md10-metric">
            <span>{db.name} ({db.role === 'primary' ? 'Primary' : 'Legacy'})</span>
            <strong>{label(db.status)}</strong>
            <small>{db.role === 'primary' ? (Number.isFinite(db.latency_ms) ? `${db.latency_ms.toFixed(2)} ms · App query` : 'Query latency unavailable') : (db.verified ? (Number.isFinite(db.latency_ms) ? `${db.latency_ms.toFixed(2)} ms · Host probe` : 'Collector reported') : 'Not independently verified')}</small>
          </div>;
        })}
        <div className="md10-metric"><span>Cloudflare Tunnel</span><strong>{label(overview.tunnel.status)}</strong><small>{label(overview.tunnel.source, sourceLabels)}</small></div>
        <div className="md10-metric"><span>GPU VRAM</span><strong>{overview.gpu.available ? `${overview.gpu.used_mib}/${overview.gpu.total_mib} MiB` : 'Stale/Unavailable'}</strong></div>
        <div className="md10-metric"><span>Origin TLS</span><strong>{overview.origin_tls?.verified === true ? 'Verified' : overview.origin_tls?.verified === false ? 'Failed' : 'Unknown'}</strong><small>{metric(overview.origin_tls?.days_remaining, 'days remaining')}</small></div>
        <div className="md10-metric"><span>GPU temperature</span><strong>{metric(overview.gpu.temp_c, '°C')}</strong><small>{metric(overview.gpu.utilization_percent, '% utilization')}</small></div>
        <div className="md10-metric"><span>GPU power draw</span><strong>{metric(overview.gpu.power_w, 'W')}</strong><small>Limit: {metric(overview.gpu.power_limit_w, 'W')}</small></div>
        <div className="md10-metric"><span>App Process RAM</span><strong>{Math.round((overview.ram.process_rss_bytes || 0) / (1024 ** 2))} MiB</strong></div>
        <div className="md10-metric"><span>Active Alerts</span><strong>{overview.alerts.length}</strong></div>
      </div>

      <div className="md10-tabs" role="tablist" aria-label="Server diagnostics sections">
        {[
          ['services', `Services (${overview.services.length})`],
          ['host', 'CPU, RAM & GPU'],
          ['storage', 'Storage & files'],
          ['containers', `Containers (${overview.collector.fresh ? overview.docker_containers.length : 'Unavailable'})`],
          ['logs', `Redacted Logs (${logs?.length??'—'})`],
          ['backups', `Backups (${overview.backups.length})`],
          ['ops', 'Controlled Ops Audit']
        ].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'button primary' : 'button secondary'} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      {tab === 'services' && (
        <div className="md10-metrics">
          {overview.services.map(svc => (
            <div key={svc.name} className="md10-metric">
              <span>{svc.name}{svc.role ? ` (${svc.role === 'primary' ? 'Primary' : 'Legacy'})` : ''}</span>
              <strong>{label(svc.status)}</strong>
              <small>{label(svc.source, sourceLabels)}</small>
            </div>
          ))}
        </div>
      )}

      {tab === 'host' && (
        <div className="md10-list">
          <div className="md10-panel">
            <h4>CPU & Memory Separation (Process vs WSL vs Windows Host)</h4>
            <div className="md10-badges">
              <span className="md10-badge">Process CPU: {overview.cpu.process_percent ?? 'Sampling'}% ({overview.cpu.container_logical_cores} cores)</span>
              <span className="md10-badge">WSL CPU: {overview.cpu.wsl_percent ?? 'Unavailable'}</span>
              <span className="md10-badge">Windows CPU: {overview.cpu.windows_host_percent ?? 'Unavailable'}</span>
              <span className="md10-badge">WSL RAM: {overview.ram.wsl_used_mib !== null ? `${overview.ram.wsl_used_mib}/${overview.ram.wsl_total_mib} MiB` : 'Unavailable'}</span>
              <span className="md10-badge">Windows RAM: {overview.ram.windows_used_mib !== null ? `${overview.ram.windows_used_mib}/${overview.ram.windows_total_mib} MiB` : 'Unavailable'}</span>
            </div>
            <small>{overview.cpu.scope_note}</small>
          </div>

        </div>
      )}

      {tab==='storage'&&<StorageWorkspace volumes={overview.storage_volumes} fresh={overview.collector.fresh}/>}

      {tab === 'containers' && (
        <div className="md10-list">
          {overview.docker_containers.length === 0 ? <p className="su-muted">No collector container telemetry present.</p> : overview.docker_containers.map(c => (
            <div key={c.name} className="md10-subitem">
              <div className="md10-toolbar">
                <strong>{c.name}</strong>
                <span className="md10-badge">{label(c.health)} · {c.status}</span>
              </div>
              <small>{c.image} {c.uptime ? `· ${c.uptime}` : ''}</small>
            </div>
          ))}
        </div>
      )}

      {tab === 'logs' && (
        <div className="md10-list">
          {logError?<p role="alert">{logError}</p>:!logs&&<p role="status">Loading logs…</p>}
          {logs?.map((l, idx) => (
            <div key={idx} className="md10-subitem">
              <div className="md10-toolbar"><strong>{l.source}</strong><span className="md10-badge">{l.level}</span></div>
              <pre className="md10-pre">{l.message}</pre>
            </div>
          ))}
          {logs?.length === 0 && <p className="su-muted">No health logs recorded yet.</p>}
        </div>
      )}

      {tab === 'backups' && (
        <div className="md10-list">
          <div className="md10-badge">Notice: Fresh backup restoration remains unverified.</div>
          <form className="md10-panel" onSubmit={saveBackup}>
            <h4>Record Backup Metadata Ledger (No Overwrite / Delete / Restore)</h4>
            <div className="md10-grid-2">
              <div className="md10-field"><label htmlFor="bk-name">Backup Name</label><input id="bk-name" required value={backupForm.backup_name} onChange={e => setBackupForm({ ...backupForm, backup_name: e.target.value })} /></div>
              <div className="md10-field"><label htmlFor="bk-scope">Target Scope</label><input id="bk-scope" required value={backupForm.target_scope} onChange={e => setBackupForm({ ...backupForm, target_scope: e.target.value })} /></div>
              <div className="md10-field"><label htmlFor="bk-loc">Storage Location</label><input id="bk-loc" value={backupForm.storage_location} onChange={e => setBackupForm({ ...backupForm, storage_location: e.target.value })} /></div>
              <div className="md10-field"><label htmlFor="bk-size">Size (bytes)</label><input id="bk-size" type="number" min="0" value={backupForm.byte_size} onChange={e => setBackupForm({ ...backupForm, byte_size: e.target.value })} /></div>
            </div>
            <button type="submit" className="button primary" disabled={readOnly || busy}>Record Metadata</button>
          </form>
          {overview.backups.map(b => (
            <div key={b.id} className="md10-subitem">
              <strong>{b.backup_name} ({b.target_scope})</strong>
              <small>{b.byte_size} bytes · Verified restore: {String(b.restoration_verified)} — {b.verification_note}</small>
            </div>
          ))}
        </div>
      )}

      {tab === 'ops' && (
        <div className="md10-list">
          <form className="md10-panel" onSubmit={submitOp}>
            <h4>Controlled Service Operation (Restart / Stop / Deploy Disabled)</h4>
            <div className="md10-grid-2">
              <div className="md10-field">
                <label htmlFor="op-svc">Allowlisted Service</label>
                <select id="op-svc" value={opForm.service_name} onChange={e => setOpForm({ ...opForm, service_name: e.target.value })}>
                  {['MySQL', 'PostgreSQL', 'n8n', 'SHIV OS Studio', 'shivpatel.in', 'Gaming V7', 'ServerOS', 'Traefik'].map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <div className="md10-field">
                <label htmlFor="op-type">Action</label>
                <select id="op-type" value={opForm.operation_type} onChange={e => setOpForm({ ...opForm, operation_type: e.target.value })}>
                  <option value="inspect_status">inspect_status (Allowed)</option>
                  <option value="restart">restart (Disabled in Acceptance)</option>
                  <option value="stop">stop (Disabled in Acceptance)</option>
                </select>
              </div>
            </div>
            <div className="md10-field"><label htmlFor="op-rsn">Reason</label><input id="op-rsn" required value={opForm.reason} onChange={e => setOpForm({ ...opForm, reason: e.target.value })} /></div>
            <label><input type="checkbox" checked={opForm.confirmed} onChange={e => setOpForm({ ...opForm, confirmed: e.target.checked })} /> Confirm audited operation</label>
            <button type="submit" className="button primary" disabled={readOnly || busy}>Submit Controlled Action</button>
          </form>
          {overview.service_operations.map(o => (
            <div key={o.id} className="md10-subitem">
              <small>{o.service_name} · {o.operation_type} · {o.status} — {o.reason}</small>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
