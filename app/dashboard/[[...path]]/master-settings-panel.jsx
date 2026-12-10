'use client';
import { useEffect, useState } from 'react';
import { adminApi as api, jsonRequest } from '../../../lib/dashboard-client.mjs';
import { Button, Card, DesignSurface, State, Status } from '../ui/primitives';
import './master-settings-panel.css';

export default function MasterSettingsPanel({ refresh = 0, readOnly = false }) {
  const [tab, setTab] = useState('profile');
  const [payload, setPayload] = useState(null);
  const [form, setForm] = useState(null);
  const [exportScopes, setExportScopes] = useState(['settings', 'tasks', 'projects', 'experiences', 'jobs']);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);

  const reload = () => setRevision(n => n + 1);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api('master-settings')
      .then(res => {
        if (!active) return;
        setPayload(res);
        setForm(res.settings);
      })
      .catch(err => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refresh, revision]);

  async function save(e) {
    if (e) e.preventDefault();
    if (readOnly || busy || !form) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api('master-settings', jsonRequest('PUT', form));
      setNotice(`Saved Master Settings (revision v${res.version}).`);
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function revokeSessionId(id) {
    if (readOnly || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`master-settings/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setNotice('Revoked selected session.');
      reload();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function toggleArrayItem(key, item) {
    setForm(f => {
      const cur = new Set(f[key] || []);
      if (cur.has(item)) cur.delete(item);
      else cur.add(item);
      return { ...f, [key]: [...cur] };
    });
  }

  if (loading && !payload) return <State kind="loading">Loading Master Settings…</State>;

  return (
    <DesignSurface>
      <div className="md09-wrap">
        <div className="md09-tabs" role="tablist" aria-label="Master Settings sections">
          {[
            ['profile', 'Profile, Localization & Modules'],
            ['security', `Sessions & Integrations (${payload?.sessions?.length || 0})`],
            ['data', 'Selective Data Export & System']
          ].map(([id, label]) => (
            <Button key={id} role="tab" aria-selected={tab === id} variant={tab === id ? 'primary' : 'secondary'} onClick={() => setTab(id)}>
              {label}
            </Button>
          ))}
        </div>

        {error && <p className="feedback error" role="alert">{error}</p>}
        {notice && <p className="feedback notice" role="status">{notice}</p>}

        {form && tab === 'profile' && (
          <Card title="Profile, Localization, Appearance Mode & Notifications" description="Centralized SHIV OS workspace configuration. Authorization rules and disabled mail gates cannot be weakened here.">
            <form onSubmit={save}>
              <fieldset disabled={readOnly || busy} style={{ border: 0, padding: 0, margin: 0 }}>
                <div className="md09-grid">
                  <label className="md09-field">Display title<input value={form.display_title} maxLength={120} placeholder="e.g. Principal Engineer" onChange={e => setForm(f => ({ ...f, display_title: e.target.value }))} /></label>
                  <label className="md09-field">Theme preference<select value={form.theme_mode} onChange={e => setForm(f => ({ ...f, theme_mode: e.target.value }))}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
                  <label className="md09-field">Density<select value={form.density} onChange={e => setForm(f => ({ ...f, density: e.target.value }))}><option value="comfortable">Comfortable</option><option value="compact">Compact</option></select></label>
                  <label className="md09-field">Timezone<select value={form.timezone} onChange={e => setForm(f => ({ ...f, timezone: e.target.value }))}>{['Asia/Kolkata', 'UTC', 'America/New_York', 'Europe/London', 'Asia/Singapore'].map(tz => <option key={tz} value={tz}>{tz}</option>)}</select></label>
                  <label className="md09-field">Date format<select value={form.date_format} onChange={e => setForm(f => ({ ...f, date_format: e.target.value }))}>{['DD MMM YYYY', 'YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY'].map(df => <option key={df} value={df}>{df}</option>)}</select></label>
                  <label className="md09-field">Default currency<select value={form.currency} onChange={e => setForm(f => ({ ...f, currency: e.target.value }))}>{['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD'].map(c => <option key={c} value={c}>{c}</option>)}</select></label>
                  <label className="md09-field">Language<select value={form.language} onChange={e => setForm(f => ({ ...f, language: e.target.value }))}>{['en-IN', 'en-US', 'en-GB', 'hi-IN'].map(l => <option key={l} value={l}>{l}</option>)}</select></label>
                  <label className="md09-field">Min Notification Severity<select value={form.min_severity} onChange={e => setForm(f => ({ ...f, min_severity: e.target.value }))}><option value="info">Info</option><option value="warning">Warning</option><option value="critical">Critical</option></select></label>
                  <label className="md09-field">Quiet hours start<input type="time" value={form.quiet_hours_start} onChange={e => setForm(f => ({ ...f, quiet_hours_start: e.target.value }))} /></label>
                  <label className="md09-field">Quiet hours end<input type="time" value={form.quiet_hours_end} onChange={e => setForm(f => ({ ...f, quiet_hours_end: e.target.value }))} /></label>
                </div>

                <label className="md09-field" style={{ marginTop: 10 }}>
                  Bio note
                  <textarea rows={2} maxLength={500} value={form.bio_note} onChange={e => setForm(f => ({ ...f, bio_note: e.target.value }))} />
                </label>

                <div className="md09-box" style={{ marginTop: 12 }}>
                  <strong>Reduced motion & UI Accessibility</strong>
                  <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                    <input type="checkbox" checked={form.reduced_motion} onChange={e => setForm(f => ({ ...f, reduced_motion: e.target.checked }))} />
                    Prefer reduced motion animations
                  </label>
                </div>

                <div className="md09-box" style={{ marginTop: 12 }}>
                  <strong>Notification Categories</strong>
                  <div className="md09-checks">
                    {['crm', 'tasks', 'projects', 'jobs', 'gaming', 'system'].map(cat => (
                      <label key={cat}>
                        <input type="checkbox" checked={(form.notification_categories || []).includes(cat)} onChange={() => toggleArrayItem('notification_categories', cat)} />
                        {cat}
                      </label>
                    ))}
                  </div>
                </div>

                <div className="md09-box" style={{ marginTop: 12 }}>
                  <strong>Hidden Navigation Modules (UI visibility only — admin routes stay guarded)</strong>
                  <div className="md09-checks">
                    {(payload?.available_modules || []).map(mod => (
                      <label key={mod}>
                        <input type="checkbox" checked={(form.hidden_modules || []).includes(mod)} onChange={() => toggleArrayItem('hidden_modules', mod)} />
                        Hide {mod}
                      </label>
                    ))}
                  </div>
                </div>
              </fieldset>
              <div className="md09-toolbar" style={{ marginTop: 12 }}>
                <small className="su-muted">Signed in as {payload?.profile?.name} ({payload?.profile?.email})</small>
                <Button type="submit" variant="primary" disabled={readOnly || busy}>{busy ? 'Saving…' : 'Save Master Settings'}</Button>
              </div>
            </form>
          </Card>
        )}

        {payload && tab === 'security' && (
          <div className="md09-grid">
            <Card title="Active Sessions" description="Derived SHA session references only. Current session revocation is blocked here (use Sign out).">
              {payload.sessions.length === 0 ? <State kind="empty">No active sessions listed.</State> : payload.sessions.map(s => (
                <div className="md09-box" key={s.id} style={{ marginBottom: 8 }}>
                  <div className="md09-toolbar">
                    <strong>{s.id.slice(0, 12)}…</strong>
                    <Status tone={s.current ? 'success' : 'neutral'}>{s.current ? 'Current session' : 'Other device'}</Status>
                  </div>
                  <small>Expires: {String(s.expiresAt).slice(0, 19)}</small>
                  {!s.current && !readOnly && (
                    <Button variant="danger" disabled={busy} onClick={() => revokeSessionId(s.id)}>Revoke Session</Button>
                  )}
                </div>
              ))}
            </Card>
            <Card title="Configured Integrations (Redacted)" description="Displays integration configuration presence without exposing keys, tokens, or passwords.">
              {Object.entries(payload.integrations).map(([k, v]) => (
                <div className="md09-toolbar" key={k} style={{ padding: '6px 0', borderBottom: '1px solid var(--su-line)' }}>
                  <span>{k}</span>
                  <Status tone={v === true || v === 'Enabled' ? 'success' : 'neutral'}>{typeof v === 'boolean' ? (v ? 'Configured' : 'Not configured') : String(v)}</Status>
                </div>
              ))}
            </Card>
          </div>
        )}

        {payload && tab === 'data' && (
          <div className="md09-grid">
            <Card title="Selective Private Data Export" description="Export explicitly selected workspace records cleanly. Global destructive reset is intentionally disallowed.">
              <div className="md09-checks" style={{ marginBottom: 12 }}>
                {['settings', 'tasks', 'projects', 'experiences', 'jobs'].map(sc => (
                  <label key={sc}>
                    <input
                      type="checkbox"
                      checked={exportScopes.includes(sc)}
                      onChange={() => setExportScopes(cur => cur.includes(sc) ? cur.filter(x => x !== sc) : [...cur, sc])}
                    />
                    {sc}
                  </label>
                ))}
              </div>
              <a
                className="button primary"
                href={`/api/admin/master-settings/export?scopes=${encodeURIComponent(exportScopes.join(',') || 'settings')}`}
              >
                Export Selected JSON
              </a>
            </Card>
            <Card title="System & Runtime Information" description="Verified server version, runtime, and safety flags.">
              <div className="md09-toolbar"><span>Application</span><strong>{payload.system_info.app_name} v{payload.system_info.app_version}</strong></div>
              <div className="md09-toolbar"><span>Node.js</span><strong>{payload.system_info.node_version}</strong></div>
              <div className="md09-toolbar"><span>Revision</span><strong>{payload.system_info.revision}</strong></div>
              <div className="md09-toolbar"><span>Read-only guard</span><strong>{payload.system_info.read_only ? 'Enabled (Review Mode)' : 'Disabled (Writable)'}</strong></div>
              <div className="md09-toolbar"><span>Mail delivery</span><strong>{payload.system_info.mail_delivery_enabled ? 'Enabled' : 'Disabled'}</strong></div>
            </Card>
          </div>
        )}
      </div>
    </DesignSurface>
  );
}
