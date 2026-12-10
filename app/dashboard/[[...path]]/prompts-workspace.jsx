'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { adminApi as api, jsonRequest, streamAdminGeneration } from '../../../lib/dashboard-client.mjs';
import './ideas-workspace.css';

const CATEGORIES = ['development', 'business', 'research', 'automation', 'writing', 'personal_productivity'];

function splitCsv(text) {
  return String(text || '').split(',').map(s => s.trim()).filter(Boolean);
}

export default function PromptsWorkspace({ refresh, readOnly }) {
  const [overview, setOverview] = useState(null);
  const [collections, setCollections] = useState([]);
  const [prompts, setPrompts] = useState([]);
  const [total, setTotal] = useState(0);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState(null);
  const [tab, setTab] = useState('template'); // template | test | revisions | links | io
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [filters, setFilters] = useState({ search: '', category: 'all', collection_id: 'all', favorite: false });
  const [showNew, setShowNew] = useState(false);
  const [showCol, setShowCol] = useState(false);

  const [colForm, setColForm] = useState({ name: '', category: 'development', description: '' });
  const [newForm, setNewForm] = useState({ title: '', description: '', content: '', category: 'development', collection_id: '', tagsText: '', intended_use: '', target_model_name: '', is_favorite: false });
  const [editForm, setEditForm] = useState(null);

  const [varInputs, setVarInputs] = useState({});
  const [previewResult, setPreviewResult] = useState(null);
  const [partialOutput, setPartialOutput] = useState('');
  const abortRef = useRef(null);
  useEffect(() => () => abortRef.current?.abort(), []);
  const [evalForm, setEvalForm] = useState({ rating: '5', notes: '', output_text: '' });
  const [linkForm, setLinkForm] = useState({ target_type: 'project_workspace', target_id: '', relation_label: 'used_in' });
  const [importJson, setImportJson] = useState('');

  const loadList = useCallback(async () => {
    setError('');
    try {
      const qs = new URLSearchParams({
        search: filters.search,
        category: filters.category,
        collection_id: filters.collection_id,
        favorite: filters.favorite ? '1' : '0'
      });
      const [ov, cols, list] = await Promise.all([
        api('prompts/overview'),
        api('prompts/collections'),
        api(`prompts?${qs.toString()}`)
      ]);
      setOverview(ov);
      setCollections(cols.data || []);
      setPrompts(list.data || []);
      setTotal(Number(list.count || 0));
      setSelectedId(prev => prev || list.data?.[0]?.id || '');
    } catch (e) {
      setError(e.message);
    }
  }, [filters]);

  const loadDetail = useCallback(async id => {
    if (!id) { setDetail(null); setEditForm(null); return; }
    try {
      const data = await api(`prompts/${id}`);
      setDetail(data);
      const p = data.prompt;
      setEditForm({
        ...p,
        collection_id: p.collection_id || '',
        target_model_id: p.target_model_id || '',
        tagsText: (p.tags || []).join(', '),
        revision_summary: ''
      });
      const initVars = {};
      for (const v of (p.variables || [])) {
        initVars[v.name] = v.default_value || '';
      }
      setVarInputs(initVars);
      setPreviewResult(null);
      setPartialOutput('');
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => { loadList(); }, [loadList, refresh]);
  useEffect(() => { loadDetail(selectedId); }, [selectedId, loadDetail]);

  async function createCollectionSubmit(event) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('prompts/collections', jsonRequest('POST', colForm));
      setColForm({ name: '', category: 'development', description: '' });
      setShowCol(false);
      setNotice('Prompt collection created.');
      await loadList();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function createPromptSubmit(event) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api('prompts', jsonRequest('POST', {
        title: newForm.title,
        description: newForm.description,
        content: newForm.content,
        category: newForm.category,
        collection_id: newForm.collection_id || null,
        tags: splitCsv(newForm.tagsText),
        intended_use: newForm.intended_use,
        target_model_name: newForm.target_model_name,
        is_favorite: newForm.is_favorite
      }));
      setShowNew(false);
      setNewForm({ title: '', description: '', content: '', category: 'development', collection_id: '', tagsText: '', intended_use: '', target_model_name: '', is_favorite: false });
      setNotice('Prompt created with revision v1.');
      await loadList();
      setSelectedId(res.prompt.id);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function savePromptSubmit(event) {
    event.preventDefault();
    if (readOnly || !editForm) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`prompts/${editForm.id}`, jsonRequest('PUT', {
        version: editForm.version,
        collection_id: editForm.collection_id || null,
        title: editForm.title,
        description: editForm.description,
        content: editForm.content,
        category: editForm.category,
        tags: splitCsv(editForm.tagsText),
        target_model_id: editForm.target_model_id || null,
        target_model_name: editForm.target_model_name,
        intended_use: editForm.intended_use,
        is_favorite: Boolean(editForm.is_favorite),
        revision_summary: editForm.revision_summary || 'Edited prompt template'
      }));
      setNotice('Prompt updated and revision saved.');
      await Promise.all([loadList(), loadDetail(editForm.id)]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function restoreRevision(revId) {
    if (readOnly || !editForm) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`prompts/${editForm.id}/restore`, jsonRequest('POST', { revision_id: revId, version: editForm.version }));
      setNotice('Prompt revision restored cleanly.');
      await Promise.all([loadList(), loadDetail(editForm.id)]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function previewOrTest(executeRuntime) {
    if (readOnly || !editForm) return;
    const controller = executeRuntime ? new AbortController() : null;
    abortRef.current = controller;
    setBusy(true); setError(''); setPreviewResult(null); setPartialOutput('');
    try {
      const path = `prompts/${editForm.id}/test`;
      const data = {
        model_id: editForm.target_model_id || null,
        variables: varInputs,
        execute_runtime: executeRuntime
      };
      const res = controller
        ? await streamAdminGeneration(path, data, controller.signal, text => setPartialOutput(current => current + text))
        : await api(path, jsonRequest('POST', data));
      if (executeRuntime) await loadDetail(editForm.id);
      setPreviewResult(res);
    } catch (e) {
      setError(controller?.signal.aborted ? 'Generation cancelled by user.' : e.message);
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  async function saveEvalSubmit(event) {
    event.preventDefault();
    if (readOnly || !editForm) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`prompts/${editForm.id}/evaluations`, jsonRequest('POST', {
        model_id: editForm.target_model_id || null,
        rendered_input: previewResult?.rendered_input || editForm.content,
        variables_used: varInputs,
        output_text: evalForm.output_text,
        rating: evalForm.rating ? Number(evalForm.rating) : null,
        notes: evalForm.notes
      }));
      setEvalForm({ rating: '5', notes: '', output_text: '' });
      setNotice('Prompt evaluation saved.');
      await loadDetail(editForm.id);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function addLinkSubmit(event) {
    event.preventDefault();
    if (readOnly || !editForm || !linkForm.target_id) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`prompts/${editForm.id}/links`, jsonRequest('POST', linkForm));
      setLinkForm(prev => ({ ...prev, target_id: '' }));
      setNotice('Prompt relationship recorded.');
      await loadDetail(editForm.id);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function exportBundle() {
    setBusy(true); setError('');
    try {
      const data = await api('prompts/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `shiv-prompts-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice('Prompt bundle exported.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function importBundle(event) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api('prompts/import', jsonRequest('POST', JSON.parse(importJson)));
      setImportJson('');
      setNotice(`Imported ${res.imported_count} prompt(s).`);
      await loadList();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const m = overview?.metrics;
  const targets = detail?.available_targets || { project_workspaces: [], ideas: [], kb_documents: [] };

  return (
    <section className="md10-wrap" aria-label="Prompt Library workspace">
      {error && <p className="feedback error" role="alert">{error}</p>}
      {notice && <p className="feedback notice" role="status">{notice}</p>}

      {m && (
        <div className="md10-metrics" aria-label="Prompt Library metrics">
          <div className="md10-metric"><span>Prompts</span><strong>{m.total}</strong></div>
          <div className="md10-metric"><span>Favorites</span><strong>{m.favorites}</strong></div>
          <div className="md10-metric"><span>Collections</span><strong>{m.collections}</strong></div>
          <div className="md10-metric"><span>Development</span><strong>{m.development}</strong></div>
          <div className="md10-metric"><span>Research</span><strong>{m.research}</strong></div>
          <div className="md10-metric"><span>Automation</span><strong>{m.automation}</strong></div>
        </div>
      )}

      <div className="md10-toolbar">
        <div className="md10-tabs">
          <button type="button" className="button primary" disabled={readOnly} onClick={() => setShowNew(v => !v)}>{showNew ? 'Close New Prompt' : 'New Prompt'}</button>
          <button type="button" className="button secondary" disabled={readOnly} onClick={() => setShowCol(v => !v)}>New Collection</button>
        </div>
        <span className="su-muted">Showing {prompts.length} of {total} prompts</span>
      </div>

      {showCol && (
        <form className="md10-panel" onSubmit={createCollectionSubmit}>
          <h4>New Collection</h4>
          <div className="md10-grid-2">
            <div className="md10-field"><label htmlFor="pc-name">Collection Name</label><input id="pc-name" required value={colForm.name} onChange={e => setColForm({ ...colForm, name: e.target.value })} /></div>
            <div className="md10-field">
              <label htmlFor="pc-cat">Category</label>
              <select id="pc-cat" value={colForm.category} onChange={e => setColForm({ ...colForm, category: e.target.value })}>
                {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
          </div>
          <button type="submit" className="button primary" disabled={readOnly || busy}>Save Collection</button>
        </form>
      )}

      {showNew && (
        <form className="md10-panel" onSubmit={createPromptSubmit}>
          <h4>Create Prompt Template</h4>
          <div className="md10-grid-2">
            <div className="md10-field"><label htmlFor="pr-title">Title</label><input id="pr-title" required value={newForm.title} onChange={e => setNewForm({ ...newForm, title: e.target.value })} /></div>
            <div className="md10-field">
              <label htmlFor="pr-cat">Category</label>
              <select id="pr-cat" value={newForm.category} onChange={e => setNewForm({ ...newForm, category: e.target.value })}>
                {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div className="md10-field">
              <label htmlFor="pr-col">Collection</label>
              <select id="pr-col" value={newForm.collection_id} onChange={e => setNewForm({ ...newForm, collection_id: e.target.value })}>
                <option value="">Uncategorized</option>
                {collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="md10-field"><label htmlFor="pr-tags">Tags (comma separated)</label><input id="pr-tags" value={newForm.tagsText} onChange={e => setNewForm({ ...newForm, tagsText: e.target.value })} /></div>
          </div>
          <div className="md10-field"><label htmlFor="pr-use">Intended Use</label><input id="pr-use" value={newForm.intended_use} onChange={e => setNewForm({ ...newForm, intended_use: e.target.value })} /></div>
          <div className="md10-field"><label htmlFor="pr-body">Prompt Template (supports safe {'{{variable}}'} placeholders)</label><textarea id="pr-body" rows={5} required value={newForm.content} onChange={e => setNewForm({ ...newForm, content: e.target.value })} /></div>
          <label><input type="checkbox" checked={newForm.is_favorite} onChange={e => setNewForm({ ...newForm, is_favorite: e.target.checked })} /> Favorite prompt</label>
          <button type="submit" className="button primary" disabled={readOnly || busy}>Save Prompt</button>
        </form>
      )}

      <div className="md10-filters" role="search" aria-label="Filter prompts">
        <input aria-label="Search prompts" placeholder="Search prompts..." value={filters.search} onChange={e => setFilters({ ...filters, search: e.target.value })} />
        <select aria-label="Filter category" value={filters.category} onChange={e => setFilters({ ...filters, category: e.target.value })}>
          <option value="all">All categories</option>
          {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
        <select aria-label="Filter collection" value={filters.collection_id} onChange={e => setFilters({ ...filters, collection_id: e.target.value })}>
          <option value="all">All collections</option>
          {collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <button type="button" className={filters.favorite ? 'button primary' : 'button secondary'} onClick={() => setFilters({ ...filters, favorite: !filters.favorite })}>
          {filters.favorite ? 'Favorites Only' : 'All Prompts'}
        </button>
      </div>

      <div className="md10-layout">
        <div className="md10-panel">
          <h3>Saved Prompts</h3>
          <div className="md10-list">
            {prompts.map(p => (
              <button key={p.id} type="button" className="md10-card" aria-pressed={selectedId === p.id} onClick={() => setSelectedId(p.id)}>
                <strong>{p.title}</strong>
                <div className="md10-badges">
                  <span className="md10-badge accent">{p.category}</span>
                  <span className="md10-badge">v{p.current_version}</span>
                  {p.is_favorite && <span className="md10-badge accent">Favorite</span>}
                </div>
              </button>
            ))}
            {prompts.length === 0 && <p className="su-muted">No prompts match your filter.</p>}
          </div>
        </div>

        <div className="md10-panel">
          {!detail || !editForm ? (
            <p className="su-muted">Select a prompt template to edit, substitute variables safely, restore revisions, or evaluate outputs.</p>
          ) : (
            <>
              <div className="md10-toolbar">
                <div>
                  <h3>{detail.prompt.title}</h3>
                  <div className="md10-badges">
                    <span className="md10-badge accent">{detail.prompt.category}</span>
                    <span className="md10-badge">template v{detail.prompt.current_version}</span>
                    <span className="md10-badge">row v{detail.prompt.version}</span>
                  </div>
                </div>
              </div>

              <div className="md10-tabs" role="tablist">
                {[
                  ['template', 'Editor & Safe Template'],
                  ['test', `Test & Evals (${detail.evaluations.length})`],
                  ['revisions', `Revisions (${detail.revisions.length})`],
                  ['links', `Links (${detail.links.length})`],
                  ['io', 'Import & Export']
                ].map(([k, l]) => (
                  <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'button primary' : 'button secondary'} onClick={() => setTab(k)}>{l}</button>
                ))}
              </div>

              {tab === 'template' && (
                <form onSubmit={savePromptSubmit} className="md10-list">
                  <div className="md10-grid-2">
                    <div className="md10-field"><label htmlFor="pe-title">Title</label><input id="pe-title" required value={editForm.title} onChange={e => setEditForm({ ...editForm, title: e.target.value })} /></div>
                    <div className="md10-field">
                      <label htmlFor="pe-model">Target Model (MD-12)</label>
                      <select id="pe-model" value={editForm.target_model_id} onChange={e => setEditForm({ ...editForm, target_model_id: e.target.value })}>
                        <option value="">None assigned</option>
                        {(detail.available_models || []).map(mod => <option key={mod.id} value={mod.id}>{mod.name} ({mod.availability})</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="md10-field"><label htmlFor="pe-desc">Description & Intended Use</label><input id="pe-desc" value={editForm.description} onChange={e => setEditForm({ ...editForm, description: e.target.value })} /></div>
                  <div className="md10-field"><label htmlFor="pe-body">Template Content</label><textarea id="pe-body" rows={6} required value={editForm.content} onChange={e => setEditForm({ ...editForm, content: e.target.value })} /></div>
                  <div className="md10-grid-2">
                    <div className="md10-field"><label htmlFor="pe-sum">Revision Summary</label><input id="pe-sum" value={editForm.revision_summary} onChange={e => setEditForm({ ...editForm, revision_summary: e.target.value })} /></div>
                    <label><input type="checkbox" checked={editForm.is_favorite} onChange={e => setEditForm({ ...editForm, is_favorite: e.target.checked })} /> Favorite</label>
                  </div>
                  <button type="submit" className="button primary" disabled={readOnly || busy}>Save Prompt Revision</button>
                </form>
              )}

              {tab === 'test' && (
                <div className="md10-list">
                  <div className="md10-subitem">
                    <h4>Safe Literal Variable Substitution ({(detail.prompt.variables || []).length} variables)</h4>
                    {(detail.prompt.variables || []).map(v => (
                      <div key={v.name} className="md10-field">
                        <label htmlFor={`var-${v.name}`}>{v.name}</label>
                        <input id={`var-${v.name}`} value={varInputs[v.name] || ''} onChange={e => setVarInputs({ ...varInputs, [v.name]: e.target.value })} />
                      </div>
                    ))}
                    <div className="md10-tabs">
                      <button type="button" className="button secondary" disabled={busy} onClick={() => previewOrTest(false)}>Preview Rendered Input</button>
                      <button type="button" className="button primary" disabled={readOnly || busy || !editForm.target_model_id} onClick={() => previewOrTest(true)}>Test on Local MD-12 Runtime</button>
                      {abortRef.current && <button type="button" className="button secondary" onClick={() => abortRef.current?.abort()}>Cancel Generation</button>}
                    </div>
                    {!previewResult && partialOutput && <pre className="md10-pre">{partialOutput}</pre>}
                    {previewResult && (
                      <div className="md10-list">
                        <small>{previewResult.note || 'Executed cleanly.'}</small>
                        <pre className="md10-pre">{previewResult.rendered_input}</pre>
                        {previewResult.run && <pre className="md10-pre">{previewResult.run.response_text}</pre>}
                      </div>
                    )}
                  </div>

                  <form className="md10-subitem" onSubmit={saveEvalSubmit}>
                    <h4>Log Prompt Evaluation</h4>
                    <div className="md10-grid-2">
                      <div className="md10-field"><label htmlFor="pev-rate">Rating (1-5)</label><input id="pev-rate" type="number" min="1" max="5" value={evalForm.rating} onChange={e => setEvalForm({ ...evalForm, rating: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="pev-notes">Notes</label><input id="pev-notes" value={evalForm.notes} onChange={e => setEvalForm({ ...evalForm, notes: e.target.value })} /></div>
                    </div>
                    <div className="md10-field"><label htmlFor="pev-out">Saved Output Text</label><textarea id="pev-out" rows={3} value={evalForm.output_text} onChange={e => setEvalForm({ ...evalForm, output_text: e.target.value })} /></div>
                    <button type="submit" className="button secondary" disabled={readOnly || busy}>Save Evaluation</button>
                  </form>

                  {detail.evaluations.map(ev => (
                    <div key={ev.id} className="md10-subitem">
                      <strong>Rating {ev.rating ?? 'N/A'}/5</strong>
                      <small>{ev.notes}</small>
                      <pre className="md10-pre">{ev.output_text || ev.rendered_input}</pre>
                    </div>
                  ))}
                </div>
              )}

              {tab === 'revisions' && (
                <div className="md10-list">
                  {detail.revisions.map(rev => (
                    <div key={rev.id} className="md10-subitem">
                      <div className="md10-toolbar">
                        <strong>v{rev.version_num}: {rev.summary}</strong>
                        <button type="button" className="button secondary" disabled={readOnly || busy} onClick={() => restoreRevision(rev.id)}>Restore Version</button>
                      </div>
                      <pre className="md10-pre">{rev.content_snapshot}</pre>
                    </div>
                  ))}
                </div>
              )}

              {tab === 'links' && (
                <div className="md10-list">
                  <form className="md10-subitem" onSubmit={addLinkSubmit}>
                    <h4>Associate Prompt with Project, Idea, KB Doc, or Workflow</h4>
                    <div className="md10-grid-2">
                      <div className="md10-field">
                        <label htmlFor="pl-type">Target Type</label>
                        <select id="pl-type" value={linkForm.target_type} onChange={e => setLinkForm({ ...linkForm, target_type: e.target.value, target_id: '' })}>
                          <option value="project_workspace">Project Workspace</option>
                          <option value="idea">Idea Vault</option>
                          <option value="kb_document">Knowledge Doc</option>
                          <option value="automation_workflow">Automation Workflow ID</option>
                        </select>
                      </div>
                      <div className="md10-field">
                        <label htmlFor="pl-target">Target</label>
                        {linkForm.target_type === 'automation_workflow' ? (
                          <input id="pl-target" required placeholder="workflow-id" value={linkForm.target_id} onChange={e => setLinkForm({ ...linkForm, target_id: e.target.value })} />
                        ) : (
                          <select id="pl-target" required value={linkForm.target_id} onChange={e => setLinkForm({ ...linkForm, target_id: e.target.value })}>
                            <option value="">Choose record...</option>
                            {linkForm.target_type === 'project_workspace' && targets.project_workspaces.map(w => <option key={w.id} value={w.id}>{w.title}</option>)}
                            {linkForm.target_type === 'idea' && targets.ideas.map(i => <option key={i.id} value={i.id}>{i.title}</option>)}
                            {linkForm.target_type === 'kb_document' && targets.kb_documents.map(d => <option key={d.id} value={d.id}>{d.title}</option>)}
                          </select>
                        )}
                      </div>
                    </div>
                    <button type="submit" className="button primary" disabled={readOnly || busy}>Attach Relationship</button>
                  </form>
                  {detail.links.map(l => (
                    <div key={l.id} className="md10-subitem">
                      <small>{l.relation_label} → {l.target_type} #{l.target_id}</small>
                    </div>
                  ))}
                </div>
              )}

              {tab === 'io' && (
                <div className="md10-list">
                  <button type="button" className="button secondary" disabled={busy} onClick={exportBundle}>Export Prompts (JSON)</button>
                  <form onSubmit={importBundle} className="md10-list">
                    <div className="md10-field"><label htmlFor="pr-import">Paste Validated JSON Bundle</label><textarea id="pr-import" rows={5} value={importJson} onChange={e => setImportJson(e.target.value)} /></div>
                    <button type="submit" className="button primary" disabled={readOnly || busy}>Import Prompts</button>
                  </form>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
