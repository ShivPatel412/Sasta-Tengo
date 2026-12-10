'use client';
import { useEffect, useState, useCallback } from 'react';
import { adminApi as api, jsonRequest } from '../../../lib/dashboard-client.mjs';
import './ideas-workspace.css';

const LIFECYCLES = ['ideation', 'validating', 'active', 'scaling', 'paused', 'archived'];

export default function BusinessWorkspace({ refresh, readOnly }) {
  const [overview, setOverview] = useState(null);
  const [businesses, setBusinesses] = useState([]);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState(null);
  const [tab, setTab] = useState('ledger'); // ledger | offerings | goals | links | plan
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [period, setPeriod] = useState({ date_from: '', date_to: '', search: '', lifecycle: 'all' });
  const [showNew, setShowNew] = useState(false);
  const [newForm, setNewForm] = useState({ name: '', industry: '', lifecycle: 'active', website_url: '', description: '', goals_summary: '' });
  const [ledgerForm, setLedgerForm] = useState({ entry_type: 'revenue', title: '', category: 'consulting', amount: '', currency: 'INR', payment_status: 'paid', entry_date: '2026-12-09', reference: '', notes: '' });
  const [offForm, setOffForm] = useState({ kind: 'service', name: '', description: '', estimated_price: '', currency: 'INR', dev_status: 'ready' });
  const [goalForm, setGoalForm] = useState({ goal_type: 'revenue', title: '', target_value: '', current_value: '', target_date: '', status: 'in_progress' });
  const [linkForm, setLinkForm] = useState({ target_type: 'crm_lead', target_id: '', relation_label: 'opportunity' });
  const [planForm, setPlanForm] = useState({ market_research: '', competitor_notes: '', monetization_model: '', pricing_model: '', milestones_summary: '' });

  const loadList = useCallback(async () => {
    setError('');
    try {
      const qs = new URLSearchParams({ search: period.search, lifecycle: period.lifecycle });
      const ovQs = new URLSearchParams({ date_from: period.date_from, date_to: period.date_to });
      const [ov, list] = await Promise.all([api(`business/overview?${ovQs.toString()}`), api(`business?${qs.toString()}`)]);
      setOverview(ov);
      setBusinesses(list.data || []);
      setSelectedId(prev => prev || list.data?.[0]?.id || '');
    } catch (e) {
      setError(e.message);
    }
  }, [period]);

  const loadDetail = useCallback(async id => {
    if (!id) { setDetail(null); return; }
    try {
      const d = await api(`business/${id}`);
      setDetail(d);
      setPlanForm(d.business.startup_plan || { market_research: '', competitor_notes: '', monetization_model: '', pricing_model: '', milestones_summary: '' });
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => { loadList(); }, [loadList, refresh]);
  useEffect(() => { loadDetail(selectedId); }, [selectedId, loadDetail]);

  async function createBiz(event) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api('business', jsonRequest('POST', newForm));
      setShowNew(false);
      setNewForm({ name: '', industry: '', lifecycle: 'active', website_url: '', description: '', goals_summary: '' });
      setNotice('Business workspace created.');
      await loadList();
      setSelectedId(res.business.id);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function savePlan(event) {
    event.preventDefault();
    if (readOnly || !detail?.business) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`business/${detail.business.id}`, jsonRequest('PUT', { version: detail.business.version, startup_plan: planForm }));
      setNotice('Startup plan saved.');
      await Promise.all([loadList(), loadDetail(detail.business.id)]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function postSub(path, payload, resetFn, msg) {
    if (readOnly || !detail?.business?.id) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`business/${detail.business.id}/${path}`, jsonRequest('POST', payload));
      if (resetFn) resetFn();
      setNotice(msg);
      await Promise.all([loadList(), loadDetail(detail.business.id)]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const m = overview?.metrics;
  const finCurrencies = Object.entries(overview?.financials?.currencies || {});
  const targets = detail?.available_targets || { crm_leads: [], contacts: [], project_workspaces: [], tasks: [], ideas: [] };

  return (
    <section className="md10-wrap" aria-label="Business Hub workspace">
      {error && <p className="feedback error" role="alert">{error}</p>}
      {notice && <p className="feedback notice" role="status">{notice}</p>}

      {m && (
        <div className="md10-metrics" aria-label="Business Hub metrics">
          <div className="md10-metric"><span>Businesses</span><strong>{m.total_businesses}</strong></div>
          <div className="md10-metric"><span>Active</span><strong>{m.active_businesses}</strong></div>
          <div className="md10-metric"><span>Projects</span><strong>{m.active_projects}</strong></div>
          <div className="md10-metric"><span>Linked Clients</span><strong>{m.linked_clients}</strong></div>
          <div className="md10-metric"><span>Opportunities</span><strong>{m.linked_opportunities}</strong></div>
          <div className="md10-metric"><span>Ledger Rows</span><strong>{m.ledger_entries}</strong></div>
        </div>
      )}

      {finCurrencies.length > 0 && (
        <div className="md10-panel">
          <div className="md10-toolbar">
            <h3>Financial Summary by Currency (Collected Revenue Separate from Pipeline Estimates)</h3>
            <a className="button secondary" href="/api/admin/business/export?format=csv">Export CSV Report</a>
          </div>
          <div className="md10-metrics">
            {finCurrencies.map(([cur, val]) => (
              <div key={cur} className="md10-metric">
                <span>{cur}</span>
                <strong>Net: {val.net_actual}</strong>
                <small>Collected: {val.collected_revenue} · Exp: {val.expenses}</small>
                <small>Pipeline est (unverified): {val.pipeline_estimate_unverified}</small>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="md10-toolbar">
        <button type="button" className="button primary" disabled={readOnly} onClick={() => setShowNew(v => !v)}>
          {showNew ? 'Close New Business' : 'New Business Workspace'}
        </button>
      </div>

      {showNew && (
        <form className="md10-panel" onSubmit={createBiz}>
          <h4>Create Business Workspace</h4>
          <div className="md10-grid-2">
            <div className="md10-field"><label htmlFor="bz-name">Business Name</label><input id="bz-name" required value={newForm.name} onChange={e => setNewForm({ ...newForm, name: e.target.value })} /></div>
            <div className="md10-field"><label htmlFor="bz-ind">Industry</label><input id="bz-ind" value={newForm.industry} onChange={e => setNewForm({ ...newForm, industry: e.target.value })} /></div>
            <div className="md10-field">
              <label htmlFor="bz-life">Lifecycle</label>
              <select id="bz-life" value={newForm.lifecycle} onChange={e => setNewForm({ ...newForm, lifecycle: e.target.value })}>
                {LIFECYCLES.map(l => <option key={l} value={l}>{l}</option>)}
              </select>
            </div>
            <div className="md10-field"><label htmlFor="bz-url">Website</label><input id="bz-url" placeholder="https://..." value={newForm.website_url} onChange={e => setNewForm({ ...newForm, website_url: e.target.value })} /></div>
          </div>
          <div className="md10-field"><label htmlFor="bz-desc">Description</label><textarea id="bz-desc" rows={2} value={newForm.description} onChange={e => setNewForm({ ...newForm, description: e.target.value })} /></div>
          <button type="submit" className="button primary" disabled={readOnly || busy}>Save Business</button>
        </form>
      )}

      <div className="md10-filters" role="search">
        <input aria-label="Search businesses" placeholder="Search businesses..." value={period.search} onChange={e => setPeriod({ ...period, search: e.target.value })} />
        <select aria-label="Filter lifecycle" value={period.lifecycle} onChange={e => setPeriod({ ...period, lifecycle: e.target.value })}>
          <option value="all">All lifecycles</option>
          {LIFECYCLES.map(l => <option key={l} value={l}>{l}</option>)}
        </select>
        <input aria-label="Period start" type="date" value={period.date_from} onChange={e => setPeriod({ ...period, date_from: e.target.value })} />
        <input aria-label="Period end" type="date" value={period.date_to} onChange={e => setPeriod({ ...period, date_to: e.target.value })} />
      </div>

      <div className="md10-layout">
        <div className="md10-panel">
          <h3>Workspaces</h3>
          <div className="md10-list">
            {businesses.map(b => (
              <button key={b.id} type="button" className="md10-card" aria-pressed={selectedId === b.id} onClick={() => setSelectedId(b.id)}>
                <strong>{b.name}</strong>
                <div className="md10-badges">
                  <span className="md10-badge accent">{b.lifecycle}</span>
                  {b.industry && <span className="md10-badge">{b.industry}</span>}
                </div>
              </button>
            ))}
            {businesses.length === 0 && <p className="su-muted">No business workspaces yet.</p>}
          </div>
        </div>

        <div className="md10-panel">
          {!detail ? (
            <p className="su-muted">Select a business workspace to track financials, offerings, goals, or CRM clients.</p>
          ) : (
            <>
              <h3>{detail.business.name}</h3>
              <div className="md10-tabs" role="tablist">
                {[
                  ['ledger', `Revenue & Expenses (${detail.ledger.length})`],
                  ['offerings', `Products & Services (${detail.offerings.length})`],
                  ['goals', `Goals (${detail.goals.length})`],
                  ['links', `Clients & Opportunities (${detail.links.length})`],
                  ['plan', 'Startup Plan']
                ].map(([k, l]) => (
                  <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'button primary' : 'button secondary'} onClick={() => setTab(k)}>{l}</button>
                ))}
              </div>

              {tab === 'ledger' && (
                <div className="md10-list">
                  <form className="md10-subitem" onSubmit={e => { e.preventDefault(); postSub('ledger', ledgerForm, () => setLedgerForm({ ...ledgerForm, title: '', amount: '', reference: '' }), 'Financial entry recorded.'); }}>
                    <h4>Record Actual Revenue or Business Expense</h4>
                    <div className="md10-grid-2">
                      <div className="md10-field">
                        <label htmlFor="lg-type">Type</label>
                        <select id="lg-type" value={ledgerForm.entry_type} onChange={e => setLedgerForm({ ...ledgerForm, entry_type: e.target.value })}>
                          <option value="revenue">Revenue (Actual)</option>
                          <option value="expense">Expense</option>
                        </select>
                      </div>
                      <div className="md10-field"><label htmlFor="lg-title">Title</label><input id="lg-title" required value={ledgerForm.title} onChange={e => setLedgerForm({ ...ledgerForm, title: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="lg-amt">Amount</label><input id="lg-amt" required placeholder="15000.00" value={ledgerForm.amount} onChange={e => setLedgerForm({ ...ledgerForm, amount: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="lg-cur">Currency (ISO 4217)</label><input id="lg-cur" maxLength={3} value={ledgerForm.currency} onChange={e => setLedgerForm({ ...ledgerForm, currency: e.target.value.toUpperCase() })} /></div>
                      <div className="md10-field">
                        <label htmlFor="lg-stat">Payment Status</label>
                        <select id="lg-stat" value={ledgerForm.payment_status} onChange={e => setLedgerForm({ ...ledgerForm, payment_status: e.target.value })}>
                          <option value="paid">Paid / Collected</option>
                          <option value="pending">Pending</option>
                          <option value="invoiced">Invoiced</option>
                          <option value="recurring">Recurring</option>
                        </select>
                      </div>
                      <div className="md10-field"><label htmlFor="lg-date">Date</label><input id="lg-date" type="date" required value={ledgerForm.entry_date} onChange={e => setLedgerForm({ ...ledgerForm, entry_date: e.target.value })} /></div>
                    </div>
                    <button type="submit" className="button primary" disabled={readOnly || busy}>Record Entry</button>
                  </form>
                  {detail.ledger.map(item => (
                    <div key={item.id} className="md10-subitem">
                      <div className="md10-toolbar">
                        <strong>{item.title}</strong>
                        <span className="md10-badge accent">{item.entry_type} · {item.currency} {item.amount} · {item.payment_status}</span>
                      </div>
                      <small>{item.entry_date} · {item.category}</small>
                    </div>
                  ))}
                </div>
              )}

              {tab === 'offerings' && (
                <div className="md10-list">
                  <form className="md10-subitem" onSubmit={e => { e.preventDefault(); postSub('offerings', { ...offForm, estimated_price: offForm.estimated_price || null }, () => setOffForm({ kind: 'service', name: '', description: '', estimated_price: '', currency: 'INR', dev_status: 'ready' }), 'Offering added.'); }}>
                    <h4>Add Service or Product</h4>
                    <div className="md10-grid-2">
                      <div className="md10-field">
                        <label htmlFor="of-kind">Kind</label>
                        <select id="of-kind" value={offForm.kind} onChange={e => setOffForm({ ...offForm, kind: e.target.value })}>
                          <option value="service">Service</option>
                          <option value="product">Product</option>
                        </select>
                      </div>
                      <div className="md10-field"><label htmlFor="of-name">Name</label><input id="of-name" required value={offForm.name} onChange={e => setOffForm({ ...offForm, name: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="of-price">Estimated Price</label><input id="of-price" placeholder="500.00" value={offForm.estimated_price} onChange={e => setOffForm({ ...offForm, estimated_price: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="of-cur">Currency</label><input id="of-cur" maxLength={3} value={offForm.currency} onChange={e => setOffForm({ ...offForm, currency: e.target.value.toUpperCase() })} /></div>
                    </div>
                    <button type="submit" className="button primary" disabled={readOnly || busy}>Save Offering</button>
                  </form>
                  {detail.offerings.map(o => (
                    <div key={o.id} className="md10-subitem">
                      <strong>{o.name} ({o.kind} · {o.dev_status})</strong>
                      {o.estimated_price && <small>Est: {o.currency} {o.estimated_price}</small>}
                    </div>
                  ))}
                </div>
              )}

              {tab === 'goals' && (
                <div className="md10-list">
                  <form className="md10-subitem" onSubmit={e => { e.preventDefault(); postSub('goals', { ...goalForm, target_date: goalForm.target_date || null }, () => setGoalForm({ goal_type: 'revenue', title: '', target_value: '', current_value: '', target_date: '', status: 'in_progress' }), 'Business goal added.'); }}>
                    <h4>Add Business Goal</h4>
                    <div className="md10-grid-2">
                      <div className="md10-field"><label htmlFor="bg-title">Title</label><input id="bg-title" required value={goalForm.title} onChange={e => setGoalForm({ ...goalForm, title: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="bg-tgt">Target Value</label><input id="bg-tgt" value={goalForm.target_value} onChange={e => setGoalForm({ ...goalForm, target_value: e.target.value })} /></div>
                    </div>
                    <button type="submit" className="button primary" disabled={readOnly || busy}>Save Goal</button>
                  </form>
                  {detail.goals.map(g => (
                    <div key={g.id} className="md10-subitem">
                      <strong>{g.title} ({g.goal_type} · {g.status})</strong>
                      <small>Target: {g.target_value || 'N/A'}</small>
                    </div>
                  ))}
                </div>
              )}

              {tab === 'links' && (
                <div className="md10-list">
                  <form className="md10-subitem" onSubmit={e => { e.preventDefault(); postSub('links', linkForm, () => setLinkForm(p => ({ ...p, target_id: '' })), 'Relationship linked.'); }}>
                    <h4>Link CRM Lead, Client, Project, Task, or Idea</h4>
                    <div className="md10-grid-2">
                      <div className="md10-field">
                        <label htmlFor="bl-type">Record Type</label>
                        <select id="bl-type" value={linkForm.target_type} onChange={e => setLinkForm({ ...linkForm, target_type: e.target.value, target_id: '' })}>
                          <option value="crm_lead">CRM Lead</option>
                          <option value="contact">CRM Contact / Client</option>
                          <option value="project_workspace">Project Workspace</option>
                          <option value="task">Task</option>
                          <option value="idea">Idea Vault</option>
                        </select>
                      </div>
                      <div className="md10-field">
                        <label htmlFor="bl-id">Target</label>
                        <select id="bl-id" required value={linkForm.target_id} onChange={e => setLinkForm({ ...linkForm, target_id: e.target.value })}>
                          <option value="">Select record...</option>
                          {linkForm.target_type === 'crm_lead' && targets.crm_leads.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}
                          {linkForm.target_type === 'contact' && targets.contacts.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}
                          {linkForm.target_type === 'project_workspace' && targets.project_workspaces.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}
                          {linkForm.target_type === 'task' && targets.tasks.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}
                          {linkForm.target_type === 'idea' && targets.ideas.map(x => <option key={x.id} value={x.id}>{x.title}</option>)}
                        </select>
                      </div>
                    </div>
                    <button type="submit" className="button primary" disabled={readOnly || busy}>Attach Link</button>
                  </form>
                  {detail.links.map(l => (
                    <div key={l.id} className="md10-subitem"><small>{l.relation_label} → {l.target_type} #{l.target_id}</small></div>
                  ))}
                </div>
              )}

              {tab === 'plan' && (
                <form onSubmit={savePlan} className="md10-list">
                  <div className="md10-field"><label htmlFor="bp-mkt">Market Research</label><textarea id="bp-mkt" rows={3} value={planForm.market_research} onChange={e => setPlanForm({ ...planForm, market_research: e.target.value })} /></div>
                  <div className="md10-field"><label htmlFor="bp-cmp">Competitor Notes</label><textarea id="bp-cmp" rows={2} value={planForm.competitor_notes} onChange={e => setPlanForm({ ...planForm, competitor_notes: e.target.value })} /></div>
                  <div className="md10-field"><label htmlFor="bp-mon">Monetization Model</label><textarea id="bp-mon" rows={2} value={planForm.monetization_model} onChange={e => setPlanForm({ ...planForm, monetization_model: e.target.value })} /></div>
                  <button type="submit" className="button primary" disabled={readOnly || busy}>Save Startup Plan</button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
