'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import { Folder, Plus, X } from './dashboard-icons';
import { adminApi as api, jsonRequest } from '../../../lib/dashboard-client.mjs';
import './ideas-workspace.css';
import IdeaChat from './idea-chat';
import IdeaOverview from './idea-overview';
import IdeaCanvas from './idea-canvas';
import './notebook.css';

const STAGES = ['saved', 'researching', 'on_hold', 'ready', 'converted', 'archived'];
const STAGE_LABELS = { saved: 'Saved', researching: 'Researching', on_hold: 'On hold', ready: 'Ready', converted: 'Converted', archived: 'Archived' };
const PRIORITIES = ['low', 'normal', 'high'];

function splitCsv(text) {
  return String(text || '').split(',').map(s => s.trim()).filter(Boolean);
}

export default function IdeaVaultWorkspace({ refresh, readOnly }) {
  const [ideas, setIdeas] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState(null);
  const [tab, setTab] = useState('workspace');
  const [loadingList, setLoadingList] = useState(true);
  const detailRequest = useRef(0);
  const tabsRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showNew, setShowNew] = useState(false);

  const [editForm, setEditForm] = useState(null);
  const [convForm, setConvForm] = useState({ provider: 'chatgpt', title: '', import_method: 'pasted', share_url: '', source_filename: '', content: '' });
  const [docForm, setDocForm] = useState({ title: '', filename: 'research-note.md', content_text: '', base64_data: null, mime_type: 'text/markdown', notes: '' });
  const [resForm, setResForm] = useState({ kind: 'website', title: '', url: '', collection_name: '', notes: '' });
  const [roadForm, setRoadForm] = useState({ item_kind: 'phase', title: '', description: '', acceptance_criteria: '', status: 'planned', due_date: '', linked_task_id: '' });
  const [remForm, setRemForm] = useState({ title: '', remind_at: '', notes: '' });

  const loadList = useCallback(async () => {
    setError('');
    try {
      const list = await api(`ideas?page=${page}&limit=15`);
      setIdeas(list.data || []);
      setTotal(Number(list.count || 0));
      setSelectedId(prev => list.data?.some(idea => idea.id === prev) ? prev : list.data?.[0]?.id || '');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoadingList(false);
    }
  }, [page]);

  const loadDetail = useCallback(async id => {
    const request = ++detailRequest.current;
    if (!id) { setDetail(null); setEditForm(null); return; }
    try {
      const data = await api(`ideas/${id}`);
      if (request !== detailRequest.current) return;
      setDetail(data);
      const idea = data.idea;
      setEditForm({
        ...idea,
        tagsText: (idea.tags || []).join(', '),
        stacksText: (idea.technical_research?.stacks || []).join(', '),
        modelsText: (idea.technical_research?.models || []).join(', '),
        revisit_at: idea.revisit_at || ''
      });
    } catch (e) {
      if (request === detailRequest.current) setError(e.message);
    }
  }, []);

  useEffect(() => { loadList(); }, [loadList, refresh]);
  useEffect(() => { loadDetail(selectedId); }, [selectedId, loadDetail]);

  function openSection(key) {
    setTab(key);
    tabsRef.current?.querySelector('[data-section="' + key + '"]')?.focus();
  }

  async function saveIdeaSubmit(event) {
    event.preventDefault();
    if (readOnly || !editForm) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const biz = { ...editForm.business_research };
      delete biz.estimate_disclaimer;
      const payload = {
        version: editForm.version,
        title: editForm.title,
        description: editForm.description,
        category: editForm.category,
        collection_name: editForm.collection_name,
        tags: splitCsv(editForm.tagsText),
        priority: editForm.priority,
        stage: editForm.stage,
        problem_statement: editForm.problem_statement,
        target_audience: editForm.target_audience,
        proposed_solution: editForm.proposed_solution,
        business_opportunity: editForm.business_opportunity,
        research_notes: editForm.research_notes,
        business_research: biz,
        technical_research: {
          ...editForm.technical_research,
          stacks: splitCsv(editForm.stacksText),
          models: splitCsv(editForm.modelsText)
        },
        revisit_at: editForm.revisit_at || null
      };
      await api(`ideas/${editForm.id}`, jsonRequest('PUT', payload));
      setNotice('Idea updated and revision saved.');
      await Promise.all([loadList(), loadDetail(editForm.id)]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleConvertToProject() {
    if (readOnly || !editForm) return;
    if (!window.confirm('Convert this idea into a private MD-04 project workspace? Public publication to shivpatel.in remains disabled.')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api(`ideas/${editForm.id}/convert`, jsonRequest('POST', { version: editForm.version }));
      setNotice(`Converted to private Project Workspace #${res.workspace_id}.`);
      await Promise.all([loadList(), loadDetail(editForm.id)]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function postSubResource(path, payload, resetFn, okMsg) {
    if (readOnly || !detail?.idea?.id) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`ideas/${detail.idea.id}/${path}`, jsonRequest('POST', payload));
      resetFn();
      setNotice(okMsg);
      await Promise.all([loadList(), loadDetail(detail.idea.id)]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function updateStep(item, status) {
    if (readOnly || busy || !detail?.idea?.id || status === item.status) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('ideas/' + detail.idea.id + '/roadmap/' + item.id, jsonRequest('PUT', { status, version: item.version }));
      await loadDetail(detail.idea.id);
      setNotice('Implementation step updated.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function onFileSelected(event, target) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      setError('Files must be under 1 MB.');
      return;
    }
    if (target === 'conversation') {
      const reader = new FileReader();
      reader.onload = () => {
        setConvForm(prev => ({
          ...prev,
          import_method: 'file_export',
          source_filename: file.name,
          title: prev.title || file.name,
          content: String(reader.result || '').slice(0, 200000)
        }));
      };
      reader.readAsText(file);
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const b64 = result.includes(',') ? result.split(',')[1] : '';
        setDocForm(prev => ({
          ...prev,
          title: prev.title || file.name,
          filename: file.name,
          mime_type: file.type || '',
          base64_data: b64,
          content_text: ''
        }));
      };
      reader.readAsDataURL(file);
    }
    event.target.value = '';
  }

  return (
    <section className="md10-wrap notebook" aria-label="Idea Vault workspace">
      {error && <p className="feedback error" role="alert">{error}</p>}
      {notice && <p className="feedback notice" role="status">{notice}</p>}
      <div className="notebook-layout">
        <aside className="notebook-folders notebook-panel" aria-labelledby="idea-folders-heading">
          <div className="notebook-section-head">
            <h3 id="idea-folders-heading">Idea folders <small>{total}</small></h3>
            <button type="button" className="notebook-icon-button notebook-create" disabled={readOnly || busy}
              onClick={() => setShowNew(open => !open)} aria-expanded={showNew} aria-controls="notebook-composer"
              aria-label={showNew ? 'Close idea chat' : 'New idea'}>{showNew ? <X /> : <Plus />}</button>
          </div>
          {loadingList ? <p className="notebook-muted" role="status">Loading ideas…</p> : ideas.length ? (
            <ul>
              {ideas.map(item => <li key={item.id}>
                <button type="button" className="notebook-folder" aria-pressed={selectedId === item.id}
                  onClick={() => { setSelectedId(item.id); setTab(current => current === 'canvas' ? current : 'workspace'); setShowNew(false); setError(''); setNotice(''); }}>
                  <Folder /><span>{item.title}</span>
                </button>
              </li>)}
            </ul>
          ) : <p className="notebook-muted">No idea folders yet</p>}
          {total > 15 && <div className="notebook-pagination">
            <button type="button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Previous</button>
            <span>{page} / {Math.ceil(total / 15)}</span>
            <button type="button" disabled={page * 15 >= total} onClick={() => setPage(p => p + 1)}>Next</button>
          </div>}
        </aside>

        <div className="notebook-main">
          {showNew ? <div id="notebook-composer"><IdeaChat onSaved={async idea => {
            setPage(1);
            setSelectedId(idea.id);
            setTab('workspace');
            setShowNew(false);
            setNotice('Idea folder saved.');
            if (page === 1) await loadList();
          }} /></div> : !detail || !editForm || detail.idea.id !== selectedId ? (
            <div className="notebook-panel notebook-empty">
              <h3>{selectedId ? error ? 'Idea unavailable' : 'Opening idea…' : 'Your notebook'}</h3>
              {!selectedId && !loadingList && <><p className="notebook-muted">Start with an idea or import a conversation.</p>
                <button type="button" className="button primary" disabled={readOnly} onClick={() => setShowNew(true)}><Plus /> New idea</button>
              </>}
            </div>
          ) : (
            <>
              <header className="notebook-idea-header">
                <div>
                  <p className="notebook-meta"><span className="notebook-marker" />{STAGE_LABELS[detail.idea.stage] || detail.idea.stage}
                    {detail.idea.collection_name && <span>· {detail.idea.collection_name}</span>}</p>
                  <h2>{detail.idea.title}</h2>
                  {detail.idea.converted_workspace_id && <Link href="/dashboard/projects">Open linked project</Link>}
                </div>
                {!editForm.converted_workspace_id && editForm.stage !== 'archived' && (
                  <button type="button" className="button secondary" disabled={readOnly || busy} onClick={handleConvertToProject}>
                    Convert to Private Project
                  </button>
                )}
              </header>
              <nav className="notebook-tabs" ref={tabsRef} aria-label="Idea sections">
                {[
                  ['workspace', 'Workspace'],
                  ['canvas', 'Canvas'],
                  ['core', 'Idea details'],
                  ['research', 'Research'],
                  ['business', 'Business'],
                  ['conversations', 'Conversations'],
                  ['docs', 'Documents & links'],
                  ['roadmap', 'Implementation']
                ].map(([key, label]) => <button key={key} type="button" aria-pressed={tab === key} data-section={key} onClick={() => setTab(key)}>{label}</button>)}
              </nav>
              <div className={tab === 'workspace' ? undefined : 'notebook-panel notebook-editor'}>
              {tab === 'workspace' && <IdeaOverview detail={detail} onOpen={openSection} />}

              {tab === 'canvas' && <IdeaCanvas idea={detail.idea} roadmap={detail.roadmap} onOpenPlan={() => openSection('roadmap')} />}

              {(tab === 'core' || tab === 'research' || tab === 'business') && (
                <form onSubmit={saveIdeaSubmit} className="md10-list">
                  {tab === 'core' && (
                    <>
                      <div className="md10-grid-2">
                        <div className="md10-field"><label htmlFor="ed-title">Title</label><input id="ed-title" required value={editForm.title} onChange={e => setEditForm({ ...editForm, title: e.target.value })} /></div>
                        <div className="md10-field">
                          <label htmlFor="ed-stage">Stage</label>
                          <select id="ed-stage" value={editForm.stage} disabled={editForm.stage === 'converted'} onChange={e => setEditForm({ ...editForm, stage: e.target.value })}>
                            {STAGES.filter(s => s !== 'converted' || editForm.converted_workspace_id).map(s => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
                          </select>
                        </div>
                        <div className="md10-field">
                          <label htmlFor="ed-prio">Priority</label>
                          <select id="ed-prio" value={editForm.priority} onChange={e => setEditForm({ ...editForm, priority: e.target.value })}>
                            {PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
                          </select>
                        </div>
                        <div className="md10-field"><label htmlFor="ed-revisit">Revisit Date</label><input id="ed-revisit" type="date" value={editForm.revisit_at} onChange={e => setEditForm({ ...editForm, revisit_at: e.target.value })} /></div>
                        <div className="md10-field"><label htmlFor="ed-cat">Category</label><input id="ed-cat" value={editForm.category} onChange={e => setEditForm({ ...editForm, category: e.target.value })} /></div>
                        <div className="md10-field"><label htmlFor="ed-col">Collection</label><input id="ed-col" value={editForm.collection_name} onChange={e => setEditForm({ ...editForm, collection_name: e.target.value })} /></div>
                      </div>
                      <div className="md10-field"><label htmlFor="ed-tags">Tags (comma separated)</label><input id="ed-tags" value={editForm.tagsText} onChange={e => setEditForm({ ...editForm, tagsText: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="ed-desc">Description</label><textarea id="ed-desc" rows={3} value={editForm.description} onChange={e => setEditForm({ ...editForm, description: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="ed-prob">Problem Statement</label><textarea id="ed-prob" rows={2} value={editForm.problem_statement} onChange={e => setEditForm({ ...editForm, problem_statement: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="ed-aud">Target Audience</label><textarea id="ed-aud" rows={2} value={editForm.target_audience} onChange={e => setEditForm({ ...editForm, target_audience: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="ed-sol">Proposed Solution</label><textarea id="ed-sol" rows={2} value={editForm.proposed_solution} onChange={e => setEditForm({ ...editForm, proposed_solution: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="ed-opp">Business Opportunity</label><textarea id="ed-opp" rows={2} value={editForm.business_opportunity} onChange={e => setEditForm({ ...editForm, business_opportunity: e.target.value })} /></div>
                    </>
                  )}

                  {tab === 'research' && (
                    <>
                      <div className="md10-field"><label htmlFor="res-tech">Technical Notes</label><textarea id="res-tech" rows={3} value={editForm.research_notes.technical_notes} onChange={e => setEditForm({ ...editForm, research_notes: { ...editForm.research_notes, technical_notes: e.target.value } })} /></div>
                      <div className="md10-field"><label htmlFor="res-arch">Architecture</label><textarea id="res-arch" rows={3} value={editForm.research_notes.architecture} onChange={e => setEditForm({ ...editForm, research_notes: { ...editForm.research_notes, architecture: e.target.value } })} /></div>
                      <div className="md10-field"><label htmlFor="res-find">Findings</label><textarea id="res-find" rows={2} value={editForm.research_notes.findings} onChange={e => setEditForm({ ...editForm, research_notes: { ...editForm.research_notes, findings: e.target.value } })} /></div>
                      <div className="md10-field"><label htmlFor="res-q">Unresolved Questions</label><textarea id="res-q" rows={2} value={editForm.research_notes.unresolved_questions} onChange={e => setEditForm({ ...editForm, research_notes: { ...editForm.research_notes, unresolved_questions: e.target.value } })} /></div>
                      <div className="md10-field"><label htmlFor="res-feas">Feasibility Analysis</label><textarea id="res-feas" rows={2} value={editForm.research_notes.feasibility} onChange={e => setEditForm({ ...editForm, research_notes: { ...editForm.research_notes, feasibility: e.target.value } })} /></div>
                      <div className="md10-grid-2">
                        <div className="md10-field"><label htmlFor="tech-stacks">Tech Stacks (comma separated)</label><input id="tech-stacks" value={editForm.stacksText} onChange={e => setEditForm({ ...editForm, stacksText: e.target.value })} /></div>
                        <div className="md10-field"><label htmlFor="tech-models">AI Models Required</label><input id="tech-models" value={editForm.modelsText} onChange={e => setEditForm({ ...editForm, modelsText: e.target.value })} /></div>
                        <div className="md10-field"><label htmlFor="tech-infra">Infrastructure</label><input id="tech-infra" value={editForm.technical_research.infrastructure} onChange={e => setEditForm({ ...editForm, technical_research: { ...editForm.technical_research, infrastructure: e.target.value } })} /></div>
                        <div className="md10-field"><label htmlFor="tech-hw">Hardware</label><input id="tech-hw" value={editForm.technical_research.hardware} onChange={e => setEditForm({ ...editForm, technical_research: { ...editForm.technical_research, hardware: e.target.value } })} /></div>
                      </div>
                      <div className="md10-field"><label htmlFor="tech-dep">Dependencies</label><textarea id="tech-dep" rows={2} value={editForm.technical_research.dependencies} onChange={e => setEditForm({ ...editForm, technical_research: { ...editForm.technical_research, dependencies: e.target.value } })} /></div>
                    </>
                  )}

                  {tab === 'business' && (
                    <>
                      <p className="md10-badge">Notice: Financial costs & projections below are labeled as unverified estimates.</p>
                      <div className="md10-field"><label htmlFor="biz-market">Target Market</label><textarea id="biz-market" rows={2} value={editForm.business_research.target_market} onChange={e => setEditForm({ ...editForm, business_research: { ...editForm.business_research, target_market: e.target.value } })} /></div>
                      <div className="md10-field"><label htmlFor="biz-comp">Competitors</label><textarea id="biz-comp" rows={2} value={editForm.business_research.competitors} onChange={e => setEditForm({ ...editForm, business_research: { ...editForm.business_research, competitors: e.target.value } })} /></div>
                      <div className="md10-field"><label htmlFor="biz-cost">Estimated Costs (Unverified Estimate)</label><textarea id="biz-cost" rows={2} value={editForm.business_research.estimated_costs} onChange={e => setEditForm({ ...editForm, business_research: { ...editForm.business_research, estimated_costs: e.target.value } })} /></div>
                      <div className="md10-field"><label htmlFor="biz-assump">Cost Assumptions (Unverified Estimate)</label><textarea id="biz-assump" rows={2} value={editForm.business_research.cost_assumptions} onChange={e => setEditForm({ ...editForm, business_research: { ...editForm.business_research, cost_assumptions: e.target.value } })} /></div>
                      <div className="md10-field"><label htmlFor="biz-mono">Monetization Ideas (Estimate)</label><textarea id="biz-mono" rows={2} value={editForm.business_research.monetization_ideas} onChange={e => setEditForm({ ...editForm, business_research: { ...editForm.business_research, monetization_ideas: e.target.value } })} /></div>
                      <div className="md10-field"><label htmlFor="biz-model">Business Model</label><textarea id="biz-model" rows={2} value={editForm.business_research.business_model} onChange={e => setEditForm({ ...editForm, business_research: { ...editForm.business_research, business_model: e.target.value } })} /></div>
                      <div className="md10-field"><label htmlFor="biz-facts">Verified Market Facts</label><textarea id="biz-facts" rows={2} value={editForm.business_research.verified_facts} onChange={e => setEditForm({ ...editForm, business_research: { ...editForm.business_research, verified_facts: e.target.value } })} /></div>
                    </>
                  )}
                  <button type="submit" className="button primary" disabled={readOnly || busy}>Save changes</button>
                </form>
              )}

              {tab === 'conversations' && (
                <div className="md10-list">
                  <details className="notebook-add"><summary>Attach conversation</summary>
                  <form className="md10-subitem" onSubmit={e => { e.preventDefault(); postSubResource('conversations', convForm, () => setConvForm({ provider: 'chatgpt', title: '', import_method: 'pasted', share_url: '', source_filename: '', content: '' }), 'AI conversation attached as untrusted text.'); }}>
                    <div className="md10-grid-2">
                      <div className="md10-field">
                        <label htmlFor="conv-prov">Provider</label>
                        <select id="conv-prov" value={convForm.provider} onChange={e => setConvForm({ ...convForm, provider: e.target.value })}>
                          {['chatgpt', 'gemini', 'claude', 'other'].map(p => <option key={p} value={p}>{p}</option>)}
                        </select>
                      </div>
                      <div className="md10-field">
                        <label htmlFor="conv-method">Import Method</label>
                        <select id="conv-method" value={convForm.import_method} onChange={e => setConvForm({ ...convForm, import_method: e.target.value })}>
                          <option value="pasted">Pasted Transcript</option>
                          <option value="file_export">Uploaded Export</option>
                          <option value="share_link">Share Link + Transcript</option>
                        </select>
                      </div>
                      <div className="md10-field"><label htmlFor="conv-title">Thread Title</label><input id="conv-title" required value={convForm.title} onChange={e => setConvForm({ ...convForm, title: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="conv-url">Optional Share Link</label><input id="conv-url" placeholder="https://..." value={convForm.share_url} onChange={e => setConvForm({ ...convForm, share_url: e.target.value })} /></div>
                    </div>
                    <div className="md10-field"><label htmlFor="conv-file">Or Load Export File (.txt/.md/.json)</label><input id="conv-file" type="file" accept=".txt,.md,.json" onChange={e => onFileSelected(e, 'conversation')} /></div>
                    <div className="md10-field"><label htmlFor="conv-body">Conversation Content (treated strictly as untrusted data)</label><textarea id="conv-body" rows={4} required value={convForm.content} onChange={e => setConvForm({ ...convForm, content: e.target.value })} /></div>
                    <button type="submit" className="button primary" disabled={readOnly || busy}>Add Conversation</button>
                  </form>
                  </details>
                  {detail.conversations.map(c => (
                    <div key={c.id} className="md10-subitem">
                      <div className="md10-toolbar">
                        <strong>{c.title}</strong>
                        <div className="md10-badges">
                          <span className="md10-badge accent">{c.provider}</span>
                          <span className="md10-badge">{c.import_method}</span>
                          <span className="md10-badge">{c.untrusted_notice}</span>
                        </div>
                      </div>
                      {c.share_url && <a href={c.share_url} target="_blank" rel="noopener noreferrer">{c.share_url}</a>}
                      <pre className="md10-pre">{c.content}</pre>
                    </div>
                  ))}
                </div>
              )}

              {tab === 'docs' && (
                <div className="md10-list">
                  <details className="notebook-add"><summary>Attach document</summary>
                  <form className="md10-subitem" onSubmit={e => { e.preventDefault(); postSubResource('documents', docForm, () => setDocForm({ title: '', filename: 'research-note.md', content_text: '', base64_data: null, mime_type: 'text/markdown', notes: '' }), 'Document uploaded and processed safely.'); }}>
                    <div className="md10-grid-2">
                      <div className="md10-field"><label htmlFor="doc-title">Title</label><input id="doc-title" required value={docForm.title} onChange={e => setDocForm({ ...docForm, title: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="doc-file">Upload File (max 1 MB)</label><input id="doc-file" type="file" accept=".pdf,.md,.markdown,.txt,.json" onChange={e => onFileSelected(e, 'document')} /></div>
                    </div>
                    <div className="md10-field"><label htmlFor="doc-text">Or Paste Document Text ({docForm.filename})</label><textarea id="doc-text" rows={3} value={docForm.content_text} onChange={e => setDocForm({ ...docForm, base64_data: null, content_text: e.target.value })} /></div>
                    <button type="submit" className="button primary" disabled={readOnly || busy}>Attach Document</button>
                  </form>
                  </details>
                  {detail.documents.map(d => (
                    <div key={d.id} className="md10-subitem">
                      <div className="md10-toolbar">
                        <strong>{d.title} ({d.filename})</strong>
                        <span className="md10-badge">{d.doc_type} · {d.byte_size} B · {d.extraction_status}</span>
                      </div>
                      {d.extracted_text && <pre className="md10-pre">{d.extracted_text}</pre>}
                    </div>
                  ))}

                  <details className="notebook-add"><summary>Add saved link</summary>
                  <form className="md10-subitem" onSubmit={e => { e.preventDefault(); postSubResource('resources', resForm, () => setResForm({ kind: 'website', title: '', url: '', collection_name: '', notes: '' }), 'Resource link added.'); }}>
                    <div className="md10-grid-2">
                      <div className="md10-field">
                        <label htmlFor="r-kind">Type</label>
                        <select id="r-kind" value={resForm.kind} onChange={e => setResForm({ ...resForm, kind: e.target.value })}>
                          {['website', 'github', 'tutorial', 'dataset', 'tool', 'reference'].map(k => <option key={k} value={k}>{k}</option>)}
                        </select>
                      </div>
                      <div className="md10-field"><label htmlFor="r-title">Title</label><input id="r-title" required value={resForm.title} onChange={e => setResForm({ ...resForm, title: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="r-url">URL (http/https)</label><input id="r-url" required placeholder="https://..." value={resForm.url} onChange={e => setResForm({ ...resForm, url: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="r-col">Collection</label><input id="r-col" value={resForm.collection_name} onChange={e => setResForm({ ...resForm, collection_name: e.target.value })} /></div>
                    </div>
                    <button type="submit" className="button secondary" disabled={readOnly || busy}>Add Resource</button>
                  </form>
                  </details>
                  {detail.resources.map(r => (
                    <div key={r.id} className="md10-subitem">
                      <div className="md10-toolbar">
                        <a href={r.url} target="_blank" rel="noopener noreferrer">{r.title}</a>
                        <span className="md10-badge">{r.kind}{r.collection_name ? ` · ${r.collection_name}` : ''}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {tab === 'roadmap' && (
                <div className="md10-list">
                  <details className="notebook-add"><summary>Add implementation step</summary>
                  <form className="md10-subitem" onSubmit={e => { e.preventDefault(); postSubResource('roadmap', { ...roadForm, due_date: roadForm.due_date || null, linked_task_id: roadForm.linked_task_id || null }, () => setRoadForm({ item_kind: 'phase', title: '', description: '', acceptance_criteria: '', status: 'planned', due_date: '', linked_task_id: '' }), 'Roadmap item saved.'); }}>
                    <div className="md10-grid-2">
                      <div className="md10-field">
                        <label htmlFor="rm-kind">Kind</label>
                        <select id="rm-kind" value={roadForm.item_kind} onChange={e => setRoadForm({ ...roadForm, item_kind: e.target.value })}>
                          <option value="research_task">Research Task</option>
                          <option value="phase">Phase</option>
                          <option value="milestone">Milestone</option>
                        </select>
                      </div>
                      <div className="md10-field"><label htmlFor="rm-title">Title</label><input id="rm-title" required value={roadForm.title} onChange={e => setRoadForm({ ...roadForm, title: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="rm-due">Due Date</label><input id="rm-due" type="date" value={roadForm.due_date} onChange={e => setRoadForm({ ...roadForm, due_date: e.target.value })} /></div>
                      <div className="md10-field">
                        <label htmlFor="rm-task">Linked Task (MD-03)</label>
                        <select id="rm-task" value={roadForm.linked_task_id} onChange={e => setRoadForm({ ...roadForm, linked_task_id: e.target.value })}>
                          <option value="">None</option>
                          {(detail.available_tasks || []).map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
                        </select>
                      </div>
                    </div>
                    <div className="md10-field"><label htmlFor="rm-ac">Acceptance Criteria</label><input id="rm-ac" value={roadForm.acceptance_criteria} onChange={e => setRoadForm({ ...roadForm, acceptance_criteria: e.target.value })} /></div>
                    <button type="submit" className="button primary" disabled={readOnly || busy}>Add Roadmap Item</button>
                  </form>
                  </details>
                  {detail.roadmap.map(rm => (
                    <div key={rm.id} className="md10-subitem">
                      <div className="md10-toolbar">
                        <strong>{rm.title}</strong>
                        <label className="md10-field">
                          <select aria-label={'Status for ' + rm.title} disabled={readOnly || busy} value={rm.status}
                            onChange={event => updateStep(rm, event.target.value)}>
                            <option value="planned">Planned</option>
                            <option value="in_progress">In progress</option>
                            <option value="completed">Completed</option>
                          </select>
                        </label>
                      </div>
                      {rm.acceptance_criteria && <small>{rm.acceptance_criteria}</small>}
                    </div>
                  ))}

                  <details className="notebook-add"><summary>Schedule reminder</summary>
                  <form className="md10-subitem" onSubmit={e => { e.preventDefault(); postSubResource('reminders', remForm, () => setRemForm({ title: '', remind_at: '', notes: '' }), 'Revisit reminder created.'); }}>
                    <div className="md10-grid-2">
                      <div className="md10-field"><label htmlFor="rem-title">Reminder Title</label><input id="rem-title" required value={remForm.title} onChange={e => setRemForm({ ...remForm, title: e.target.value })} /></div>
                      <div className="md10-field"><label htmlFor="rem-date">Remind At</label><input id="rem-date" type="date" required value={remForm.remind_at} onChange={e => setRemForm({ ...remForm, remind_at: e.target.value })} /></div>
                    </div>
                    <button type="submit" className="button secondary" disabled={readOnly || busy}>Schedule Revisit</button>
                  </form>
                  </details>
                  {detail.reminders.map(r => (
                    <div key={r.id} className="md10-subitem">
                      <div className="md10-toolbar">
                        <strong>{r.title}</strong>
                        <span className="md10-badge">{r.status} · {r.remind_at}</span>
                      </div>
                    </div>
                  ))}

                  <div className="md10-subitem">
                    <h4>Revision History ({detail.revisions.length})</h4>
                    {detail.revisions.map(rev => (
                      <div key={rev.id}><small>v{rev.revision_num}: {rev.summary}</small></div>
                    ))}
                  </div>
                </div>
              )}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
