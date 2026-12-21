'use client';
import { useEffect, useState } from 'react';
import { adminApi as api, jsonRequest } from '../../../lib/dashboard-client.mjs';

const TERMINAL_STATES = new Set(['Completed', 'Failed', 'Rejected', 'Cancelled', 'Timed out', 'Blocked']);

export default function DesktopAutomation({ readOnly = false, refresh = 0 }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState({
    instruction: '',
    target_app: 'notepad',
    expected_result: '',
    mode: 'dry-run',
    window_mode: 'maximized',
  });

  async function load() {
    try {
      const res = await api('desktop');
      setData(res);
      setError('');
    } catch (e) {
      setError(e.message || 'Failed to load desktop automation status.');
    }
  }

  useEffect(() => {
    load();
    const id = setInterval(load, 3000);
    return () => clearInterval(id);
  }, [refresh]);

  async function submitTask(e) {
    e.preventDefault();
    if (readOnly) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await api('desktop', jsonRequest('POST', { action: 'submit', ...form }));
      setNotice(
        res.task?.mode === 'live'
          ? `Submitted ${res.task.task_id} (${res.task.status}). Approve locally in AutoPilot Control Room (127.0.0.1:8769) before execution.`
          : `Submitted dry-run task ${res.task?.task_id}.`
      );
      setForm(f => ({ ...f, instruction: '', expected_result: '' }));
      await load();
    } catch (err) {
      setError(err.message || 'Submission failed.');
    } finally {
      setBusy(false);
    }
  }

  async function cancelTask(taskId) {
    if (readOnly) return;
    setBusy(true);
    setError('');
    try {
      await api('desktop', jsonRequest('POST', { action: 'cancel', task_id: taskId }));
      setNotice(`Cancelled task ${taskId}.`);
      await load();
    } catch (err) {
      setError(err.message || 'Cancel failed.');
    } finally {
      setBusy(false);
    }
  }

  async function emergencyStop() {
    if (readOnly) return;
    setBusy(true);
    setError('');
    try {
      const res = await api('desktop', jsonRequest('POST', { action: 'emergency_stop' }));
      setNotice(`Emergency stop complete: cancelled ${res.cancelled_count} active task(s).`);
      await load();
    } catch (err) {
      setError(err.message || 'Emergency stop failed.');
    } finally {
      setBusy(false);
    }
  }

  const h = data?.health || {};
  const tasks = data?.tasks || [];
  const bridgeReady = Boolean(h.bridge_online && h.desktop_available && !h.desktop_locked);

  return (
    <div className="desktop-automation-shell" style={{ display: 'grid', gap: '1rem' }}>
      {error && <p className="feedback error" role="alert">{error}</p>}
      {notice && <p className="feedback notice" role="status">{notice}</p>}

      <div className="summary-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem' }}>
        <section className="panel">
          <small>AutoPilot (8769)</small>
          <p><strong>{h.autopilot || '—'}</strong></p>
        </section>
        <section className="panel">
          <small>Windows Bridge</small>
          <p><strong>{h.bridge_online ? 'Connected' : 'Offline (Fail-closed)'}</strong></p>
        </section>
        <section className="panel">
          <small>Desktop Session</small>
          <p><strong>{h.desktop_available ? (h.desktop_locked ? 'Locked' : 'Unlocked') : 'Unavailable'}</strong></p>
        </section>
        <section className="panel">
          <small>Local AI (18081) & Proxy</small>
          <p><strong>{h.llama_status || '—'} · {h.freefall_proxy || '—'}</strong></p>
        </section>
        <section className="panel">
          <small>n8n Instance</small>
          <p><strong>{h.n8n_status || '—'}</strong></p>
        </section>
      </div>

      <section className="panel">
        <div className="section-row" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div>
            <h2>Submit Desktop Task</h2>
            <p className="muted">Live tasks always require local human approval on the host Control Room (<code>127.0.0.1:8769</code>).</p>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button type="button" className="button secondary" disabled={busy} onClick={load}>Refresh</button>
            <button type="button" className="button danger" disabled={readOnly || busy} onClick={emergencyStop}>Emergency Stop</button>
          </div>
        </div>

        <form onSubmit={submitTask} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.75rem', marginTop: '0.75rem' }}>
          <input
            type="text"
            placeholder="Instruction (e.g. Type 'OK' into Notepad)"
            value={form.instruction}
            onChange={e => setForm({ ...form, instruction: e.target.value })}
            required
            maxLength={300}
            disabled={readOnly || busy}
          />
          <select value={form.target_app} onChange={e => setForm({ ...form, target_app: e.target.value })} disabled={readOnly || busy}>
            <option value="notepad">notepad</option>
            <option value="calculator">calculator</option>
          </select>
          <input
            type="text"
            placeholder="Expected result (e.g. OK or 100)"
            value={form.expected_result}
            onChange={e => setForm({ ...form, expected_result: e.target.value })}
            maxLength={200}
            disabled={readOnly || busy}
          />
          <select value={form.mode} onChange={e => setForm({ ...form, mode: e.target.value })} disabled={readOnly || busy}>
            <option value="dry-run">dry-run</option>
            <option value="live" disabled={!bridgeReady}>live {!bridgeReady ? '(bridge/desktop unavailable)' : ''}</option>
          </select>
          <select value={form.window_mode} onChange={e => setForm({ ...form, window_mode: e.target.value })} disabled={readOnly || busy}>
            <option value="maximized">maximized</option>
            <option value="unmaximized">unmaximized</option>
          </select>
          <button type="submit" className="button primary" disabled={readOnly || busy || !h.bridge_online}>
            {busy ? 'Submitting…' : 'Submit Task'}
          </button>
        </form>
      </section>

      <section className="panel" style={{ overflowX: 'auto' }}>
        <h2>Desktop Task Queue &amp; Verification History</h2>
        <table className="data-table" style={{ width: '100%', minWidth: '680px' }}>
          <thead>
            <tr>
              <th>ID</th>
              <th>App</th>
              <th>Mode</th>
              <th>Instruction</th>
              <th>Stage</th>
              <th>Approval</th>
              <th>Verified Result / Error</th>
              <th>Duration</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {tasks.length === 0 && (
              <tr><td colSpan={9}>No desktop tasks recorded yet.</td></tr>
            )}
            {tasks.map(t => (
              <tr key={t.task_id}>
                <td><code>{t.task_id}</code></td>
                <td>{t.target_app}</td>
                <td>{t.mode}</td>
                <td>{t.instruction}</td>
                <td>{t.status}</td>
                <td>{t.approval_status}</td>
                <td>{t.verification_result || t.error || '—'}</td>
                <td>{t.duration_ms ? `${t.duration_ms} ms` : '—'}</td>
                <td>
                  {!TERMINAL_STATES.has(t.status) && !readOnly && (
                    <button type="button" className="button secondary" disabled={busy} onClick={() => cancelTask(t.task_id)}>
                      Cancel
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
