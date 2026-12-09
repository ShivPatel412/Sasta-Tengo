'use client';
import { useEffect, useState, useCallback } from 'react';
import { adminApi as api, jsonRequest } from '../../../lib/dashboard-client.mjs';
import SafeMarkdown from './safe-markdown';
import './ideas-workspace.css';

function splitCsv(text) {
  return String(text || '').split(',').map(s => s.trim()).filter(Boolean);
}

export default function KnowledgeBaseWorkspace({ refresh, readOnly }) {
  const [overview, setOverview] = useState(null);
  const [collections, setCollections] = useState([]);
  const [docs, setDocs] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState(null);
  const [mode, setMode] = useState('library'); // library | rag | graph | io
  const [docTab, setDocTab] = useState('preview'); // preview | edit | links | revisions
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [filters, setFilters] = useState({ search: '', collection_id: 'all', doc_kind: 'all', format: 'all', tag: '' });
  const [showNewNote, setShowNewNote] = useState(false);
  const [showNewCol, setShowNewCol] = useState(false);

  const [colForm, setColForm] = useState({ name: '', category: '', description: '' });
  const [noteForm, setNoteForm] = useState({ title: '', collection_id: '', doc_kind: 'markdown_note', format: 'md', filename: '', raw_content: '', base64_data: null, mime_type: 'text/markdown', tagsText: '' });
  const [editDoc, setEditDoc] = useState(null);
  const [linkForm, setLinkForm] = useState({ target_type: 'idea', target_id: '', relation_label: 'references' });

  const [ragQuery, setRagQuery] = useState('');
  const [ragResult, setRagResult] = useState(null);
  const [graph, setGraph] = useState({ nodes: [], edges: [] });
  const [importJson, setImportJson] = useState('');

  const loadLibrary = useCallback(async () => {
    setError('');
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: '15',
        search: filters.search,
        collection_id: filters.collection_id,
        doc_kind: filters.doc_kind,
        format: filters.format,
        tag: filters.tag
      });
      const [ov, cols, list] = await Promise.all([
        api('knowledge/overview'),
        api('knowledge/collections'),
        api(`knowledge?${qs.toString()}`)
      ]);
      setOverview(ov);
      setCollections(cols.data || []);
      setDocs(list.data || []);
      setTotal(Number(list.count || 0));
      setSelectedId(prev => prev || list.data?.[0]?.id || '');
    } catch (e) {
      setError(e.message);
    }
  }, [page, filters]);

  const loadDetail = useCallback(async id => {
    if (!id) { setDetail(null); setEditDoc(null); return; }
    try {
      const data = await api(`knowledge/${id}`);
      setDetail(data);
      const d = data.document;
      setEditDoc({
        ...d,
        collection_id: d.collection_id || '',
        tagsText: (d.tags || []).join(', '),
        revision_summary: ''
      });
    } catch (e) {
      setError(e.message);
    }
  }, []);

  const loadGraph = useCallback(async () => {
    try {
      const g = await api('knowledge/graph');
      setGraph(g);
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => { loadLibrary(); }, [loadLibrary, refresh]);
  useEffect(() => { loadDetail(selectedId); }, [selectedId, loadDetail]);
  useEffect(() => { if (mode === 'graph') loadGraph(); }, [mode, loadGraph]);

  async function createCollectionSubmit(event) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('knowledge/collections', jsonRequest('POST', colForm));
      setColForm({ name: '', category: '', description: '' });
      setShowNewCol(false);
      setNotice('Collection created.');
      await loadLibrary();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function createDocSubmit(event) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api('knowledge', jsonRequest('POST', {
        title: noteForm.title,
        collection_id: noteForm.collection_id || null,
        doc_kind: noteForm.doc_kind,
        format: noteForm.format,
        filename: noteForm.filename,
        mime_type: noteForm.mime_type,
        raw_content: noteForm.raw_content,
        base64_data: noteForm.base64_data,
        tags: splitCsv(noteForm.tagsText)
      }));
      setNoteForm({ title: '', collection_id: '', doc_kind: 'markdown_note', format: 'md', filename: '', raw_content: '', base64_data: null, mime_type: 'text/markdown', tagsText: '' });
      setShowNewNote(false);
      setNotice('Document created safely.');
      await loadLibrary();
      setSelectedId(res.document.id);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function saveDocSubmit(event) {
    event.preventDefault();
    if (readOnly || !editDoc) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`knowledge/${editDoc.id}`, jsonRequest('PUT', {
        version: editDoc.version,
        collection_id: editDoc.collection_id || null,
        title: editDoc.title,
        raw_content: editDoc.raw_content,
        tags: splitCsv(editDoc.tagsText),
        revision_summary: editDoc.revision_summary || 'Edited note'
      }));
      setNotice('Document updated and version snapshot recorded.');
      setDocTab('preview');
      await Promise.all([loadLibrary(), loadDetail(editDoc.id)]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function addLinkSubmit(event) {
    event.preventDefault();
    if (readOnly || !detail?.document?.id || !linkForm.target_id) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`knowledge/${detail.document.id}/links`, jsonRequest('POST', linkForm));
      setLinkForm(prev => ({ ...prev, target_id: '' }));
      setNotice('Knowledge link saved.');
      await Promise.all([loadLibrary(), loadDetail(detail.document.id)]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function removeLink(linkId) {
    if (readOnly || !detail?.document?.id) return;
    setBusy(true); setError('');
    try {
      await api(`knowledge/${detail.document.id}/links/${linkId}`, { method: 'DELETE' });
      await loadDetail(detail.document.id);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function runRagSearch(event) {
    event.preventDefault();
    if (!ragQuery.trim()) return;
    setBusy(true); setError('');
    try {
      const res = await api('knowledge/rag', jsonRequest('POST', { query: ragQuery, limit: 6 }));
      setRagResult(res);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function exportBundle() {
    setBusy(true); setError('');
    try {
      const data = await api('knowledge/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `shiv-knowledge-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice('Knowledge Base bundle exported.');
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
      const parsed = JSON.parse(importJson);
      const res = await api('knowledge/import', jsonRequest('POST', parsed));
      setImportJson('');
      setNotice(`Imported ${res.imported_count} document(s).`);
      await loadLibrary();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  function onFilePick(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) { setError('File exceeds 1 MB limit.'); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const b64 = res.includes(',') ? res.split(',')[1] : '';
      setNoteForm(prev => ({
        ...prev,
        doc_kind: 'uploaded_doc',
        title: prev.title || file.name,
        filename: file.name,
        mime_type: file.type || '',
        base64_data: b64
      }));
    };
    reader.readAsDataURL(file);
    event.target.value = '';
  }

  const m = overview?.metrics;
  const targets = detail?.available_targets || { ideas: [], project_workspaces: [], tasks: [] };

  return (
    <section className="md11-wrap" aria-label="Knowledge Base workspace">
      {error && <p className="feedback error" role="alert">{error}</p>}
      {notice && <p className="feedback notice" role="status">{notice}</p>}

      {overview?.semantic && (
        <div className="md11-badge" role="note">
          Semantic / AI Status: {overview.semantic.status} — {overview.semantic.note}
        </div>
      )}

      {m && (
        <div className="md11-metrics" aria-label="Knowledge Base metrics">
          <div className="md11-metric"><span>Documents</span><strong>{m.total}</strong></div>
          <div className="md11-metric"><span>Markdown Notes</span><strong>{m.notes}</strong></div>
          <div className="md11-metric"><span>Uploaded Docs</span><strong>{m.uploaded_docs}</strong></div>
          <div className="md11-metric"><span>Indexed Text</span><strong>{m.indexed_docs}</strong></div>
          <div className="md11-metric"><span>Collections</span><strong>{m.collections}</strong></div>
          <div className="md11-metric"><span>Graph Links</span><strong>{m.links}</strong></div>
        </div>
      )}

      <div className="md11-toolbar">
        <div className="md11-tabs" role="tablist" aria-label="Knowledge Base views">
          {[
            ['library', 'Library & Notes'],
            ['rag', 'Retrieval & Citations'],
            ['graph', 'Knowledge Graph'],
            ['io', 'Import & Export']
          ].map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={mode === key} className={mode === key ? 'button primary' : 'button secondary'} onClick={() => setMode(key)}>
              {label}
            </button>
          ))}
        </div>
        <div className="md11-tabs">
          <button type="button" className="button secondary" disabled={readOnly} onClick={() => setShowNewCol(v => !v)}>New Collection</button>
          <button type="button" className="button primary" disabled={readOnly} onClick={() => setShowNewNote(v => !v)}>New Note / Upload</button>
        </div>
      </div>

      {showNewCol && (
        <form className="md11-panel" onSubmit={createCollectionSubmit}>
          <h4>Create Collection</h4>
          <div className="md11-grid-2">
            <div className="md11-field"><label htmlFor="kb-col-name">Name</label><input id="kb-col-name" required value={colForm.name} onChange={e => setColForm({ ...colForm, name: e.target.value })} /></div>
            <div className="md11-field"><label htmlFor="kb-col-cat">Category</label><input id="kb-col-cat" value={colForm.category} onChange={e => setColForm({ ...colForm, category: e.target.value })} /></div>
          </div>
          <button type="submit" className="button primary" disabled={readOnly || busy}>Save Collection</button>
        </form>
      )}

      {showNewNote && (
        <form className="md11-panel" onSubmit={createDocSubmit}>
          <h4>Add Markdown Note or Upload Document (.md, .txt, .json, .pdf)</h4>
          <div className="md11-grid-2">
            <div className="md11-field"><label htmlFor="kb-new-title">Title</label><input id="kb-new-title" required value={noteForm.title} onChange={e => setNoteForm({ ...noteForm, title: e.target.value })} /></div>
            <div className="md11-field">
              <label htmlFor="kb-new-col">Collection</label>
              <select id="kb-new-col" value={noteForm.collection_id} onChange={e => setNoteForm({ ...noteForm, collection_id: e.target.value })}>
                <option value="">Uncategorized</option>
                {collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="md11-field"><label htmlFor="kb-new-tags">Tags (comma separated)</label><input id="kb-new-tags" value={noteForm.tagsText} onChange={e => setNoteForm({ ...noteForm, tagsText: e.target.value })} /></div>
            <div className="md11-field"><label htmlFor="kb-new-file">Upload File (optional, max 1 MB)</label><input id="kb-new-file" type="file" accept=".md,.markdown,.txt,.json,.pdf" onChange={onFilePick} /></div>
          </div>
          {!noteForm.base64_data && (
            <div className="md11-field"><label htmlFor="kb-new-body">Markdown Content</label><textarea id="kb-new-body" rows={5} value={noteForm.raw_content} onChange={e => setNoteForm({ ...noteForm, raw_content: e.target.value })} /></div>
          )}
          <button type="submit" className="button primary" disabled={readOnly || busy}>Save Document</button>
        </form>
      )}

      {mode === 'library' && (
        <>
          <div className="md11-filters" role="search" aria-label="Search knowledge base">
            <input aria-label="Keyword search" placeholder="Search titles & extracted text..." value={filters.search} onChange={e => { setPage(1); setFilters({ ...filters, search: e.target.value }); }} />
            <select aria-label="Filter collection" value={filters.collection_id} onChange={e => { setPage(1); setFilters({ ...filters, collection_id: e.target.value }); }}>
              <option value="all">All collections</option>
              {collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select aria-label="Filter document kind" value={filters.doc_kind} onChange={e => { setPage(1); setFilters({ ...filters, doc_kind: e.target.value }); }}>
              <option value="all">All kinds</option>
              <option value="markdown_note">Markdown Notes</option>
              <option value="uploaded_doc">Uploaded Docs</option>
              <option value="reference_summary">Reference Summaries</option>
            </select>
            <input aria-label="Filter tag" placeholder="Tag..." value={filters.tag} onChange={e => { setPage(1); setFilters({ ...filters, tag: e.target.value }); }} />
          </div>

          <div className="md11-layout">
            <div className="md11-panel">
              <h3>Documents ({total})</h3>
              <div className="md11-list">
                {docs.map(d => (
                  <button key={d.id} type="button" className="md11-card" aria-pressed={selectedId === d.id} onClick={() => setSelectedId(d.id)}>
                    <strong>{d.title}</strong>
                    <div className="md11-badges">
                      <span className="md11-badge accent">{d.format}</span>
                      <span className="md11-badge">{d.indexing_status}</span>
                      {d.collection_name && <span className="md11-badge">{d.collection_name}</span>}
                    </div>
                  </button>
                ))}
                {docs.length === 0 && <p className="su-muted">No documents found.</p>}
              </div>
              <div className="md11-toolbar">
                <button type="button" className="button secondary" disabled={page <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>Prev</button>
                <span>Page {page}</span>
                <button type="button" className="button secondary" disabled={docs.length < 15} onClick={() => setPage(p => p + 1)}>Next</button>
              </div>
            </div>

            <div className="md11-panel">
              {!detail || !editDoc ? (
                <p className="su-muted">Select a document to view sanitized Markdown, links, or version history.</p>
              ) : (
                <>
                  <div className="md11-toolbar">
                    <div>
                      <h3>{detail.document.title}</h3>
                      <div className="md11-badges">
                        <span className="md11-badge accent">v{detail.document.version}</span>
                        <span className="md11-badge">{detail.document.format}</span>
                        <span className="md11-badge">{detail.document.indexing_status}</span>
                        <span className="md11-badge">Embedding: {detail.document.embedding_status}</span>
                      </div>
                    </div>
                  </div>
                  <div className="md11-tabs" role="tablist">
                    {[
                      ['preview', 'Sanitized Preview'],
                      ['edit', 'Edit Note'],
                      ['links', `Relationships (${detail.links.length})`],
                      ['revisions', `History (${detail.revisions.length})`]
                    ].map(([k, l]) => (
                      <button key={k} type="button" role="tab" aria-selected={docTab === k} className={docTab === k ? 'button primary' : 'button secondary'} onClick={() => setDocTab(k)}>{l}</button>
                    ))}
                  </div>

                  {docTab === 'preview' && (
                    detail.document.format === 'md'
                      ? <SafeMarkdown content={detail.document.raw_content} />
                      : <pre className="md10-pre">{detail.document.extracted_text || detail.document.raw_content || 'Binary file stored without extractable plain text.'}</pre>
                  )}

                  {docTab === 'edit' && (
                    <form onSubmit={saveDocSubmit} className="md11-list">
                      <div className="md11-grid-2">
                        <div className="md11-field"><label htmlFor="kb-ed-title">Title</label><input id="kb-ed-title" required value={editDoc.title} onChange={e => setEditDoc({ ...editDoc, title: e.target.value })} /></div>
                        <div className="md11-field"><label htmlFor="kb-ed-tags">Tags</label><input id="kb-ed-tags" value={editDoc.tagsText} onChange={e => setEditDoc({ ...editDoc, tagsText: e.target.value })} /></div>
                      </div>
                      <div className="md11-field"><label htmlFor="kb-ed-body">Markdown / Text Content</label><textarea id="kb-ed-body" rows={8} value={editDoc.raw_content} onChange={e => setEditDoc({ ...editDoc, raw_content: e.target.value })} /></div>
                      <div className="md11-field"><label htmlFor="kb-ed-sum">Revision Summary</label><input id="kb-ed-sum" placeholder="What changed?" value={editDoc.revision_summary} onChange={e => setEditDoc({ ...editDoc, revision_summary: e.target.value })} /></div>
                      <button type="submit" className="button primary" disabled={readOnly || busy}>Save Revision</button>
                    </form>
                  )}

                  {docTab === 'links' && (
                    <div className="md11-list">
                      <form onSubmit={addLinkSubmit} className="md11-subitem">
                        <h4>Link Document to Idea, Project, Task or Prompt</h4>
                        <div className="md11-grid-2">
                          <div className="md11-field">
                            <label htmlFor="link-type">Target Type</label>
                            <select id="link-type" value={linkForm.target_type} onChange={e => setLinkForm({ ...linkForm, target_type: e.target.value, target_id: '' })}>
                              <option value="idea">Idea Vault</option>
                              <option value="project_workspace">Project Workspace</option>
                              <option value="task">Workspace Task</option>
                              <option value="prompt_ref">Future Prompt Ref</option>
                            </select>
                          </div>
                          <div className="md11-field">
                            <label htmlFor="link-target">Target Record</label>
                            {linkForm.target_type === 'prompt_ref' ? (
                              <input id="link-target" placeholder="prompt-ref-id" value={linkForm.target_id} onChange={e => setLinkForm({ ...linkForm, target_id: e.target.value })} />
                            ) : (
                              <select id="link-target" required value={linkForm.target_id} onChange={e => setLinkForm({ ...linkForm, target_id: e.target.value })}>
                                <option value="">Choose target...</option>
                                {linkForm.target_type === 'idea' && targets.ideas.map(i => <option key={i.id} value={i.id}>{i.title} ({i.state})</option>)}
                                {linkForm.target_type === 'project_workspace' && targets.project_workspaces.map(w => <option key={w.id} value={w.id}>{w.title} ({w.state})</option>)}
                                {linkForm.target_type === 'task' && targets.tasks.map(t => <option key={t.id} value={t.id}>{t.title} ({t.state})</option>)}
                              </select>
                            )}
                          </div>
                        </div>
                        <div className="md11-field"><label htmlFor="link-rel">Relation Label</label><input id="link-rel" value={linkForm.relation_label} onChange={e => setLinkForm({ ...linkForm, relation_label: e.target.value })} /></div>
                        <button type="submit" className="button primary" disabled={readOnly || busy}>Add Link</button>
                      </form>
                      {detail.links.map(l => (
                        <div key={l.id} className="md11-subitem">
                          <div className="md11-toolbar">
                            <span><strong>{l.relation_label}</strong> → {l.target_type}: {l.target_title}</span>
                            <button type="button" className="button secondary" disabled={readOnly || busy} onClick={() => removeLink(l.id)}>Remove</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {docTab === 'revisions' && (
                    <div className="md11-list">
                      {detail.revisions.map(rev => (
                        <div key={rev.id} className="md11-subitem">
                          <div className="md11-toolbar">
                            <strong>v{rev.version_num}: {rev.summary}</strong>
                            <small>{rev.title_snapshot}</small>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </>
      )}

      {mode === 'rag' && (
        <div className="md11-panel">
          <h3>RAG Retrieval & Source Citations Foundation</h3>
          <form onSubmit={runRagSearch} className="md11-toolbar">
            <input aria-label="Ask knowledge base" style={{ flex: 1, minWidth: 220 }} placeholder="Search knowledge citations..." value={ragQuery} onChange={e => setRagQuery(e.target.value)} />
            <button type="submit" className="button primary" disabled={busy}>Retrieve Citations</button>
          </form>
          {ragResult && (
            <div className="md11-list">
              <div className="md11-badge">Mode: {ragResult.retrieval_mode} · AI runtime configured: {String(ragResult.ai_runtime_configured)}</div>
              <p className="su-muted">{ragResult.note}</p>
              {ragResult.citations.length === 0 ? (
                <p className="su-muted">No matching documents found for “{ragResult.query}”.</p>
              ) : ragResult.citations.map(c => (
                <div key={c.document_id} className="md11-subitem">
                  <div className="md11-toolbar">
                    <strong>{c.title}</strong>
                    <span className="md11-badge accent">score {c.score} · {c.format}</span>
                  </div>
                  <p>{c.excerpt}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {mode === 'graph' && (
        <div className="md11-panel">
          <h3>Knowledge Graph ({graph.nodes.length} nodes · {graph.edges.length} edges)</h3>
          {graph.nodes.length === 0 ? (
            <p className="su-muted">No documents or associations recorded yet.</p>
          ) : (
            <>
              <svg className="md11-graph-svg" viewBox="0 0 640 260" role="img" aria-label="Knowledge graph visualization">
                {(() => {
                  const pos = new Map();
                  const count = Math.max(1, graph.nodes.length);
                  graph.nodes.slice(0, 18).forEach((node, idx) => {
                    const angle = (idx / Math.min(count, 18)) * Math.PI * 2;
                    pos.set(node.id, { x: 320 + Math.cos(angle) * 210, y: 130 + Math.sin(angle) * 90 });
                  });
                  return (
                    <>
                      {graph.edges.map(edge => {
                        const a = pos.get(edge.source);
                        const b = pos.get(edge.target);
                        if (!a || !b) return null;
                        return <line key={edge.id} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="currentColor" strokeOpacity="0.35" strokeWidth="1.5" />;
                      })}
                      {graph.nodes.slice(0, 18).map(node => {
                        const p = pos.get(node.id);
                        return (
                          <g key={node.id} transform={`translate(${p.x},${p.y})`}>
                            <circle r="10" fill={node.kind === 'document' ? '#16a34a' : '#64748b'} />
                            <text y="22" textAnchor="middle" fill="currentColor" fontSize="10">{node.label.slice(0, 22)}</text>
                          </g>
                        );
                      })}
                    </>
                  );
                })()}
              </svg>
              <div className="md11-list">
                {graph.edges.map(edge => (
                  <div key={edge.id} className="md11-subitem"><small>{edge.source} —[{edge.label}]→ {edge.target}</small></div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {mode === 'io' && (
        <div className="md11-panel">
          <h3>Export & Validated Import</h3>
          <div className="md11-toolbar">
            <button type="button" className="button secondary" disabled={busy} onClick={exportBundle}>Export Knowledge Bundle (JSON)</button>
          </div>
          <form onSubmit={importBundle} className="md11-list">
            <div className="md11-field">
              <label htmlFor="kb-import-json">Paste Knowledge Import JSON ({`{ "collection_name": "...", "documents": [...] }`})</label>
              <textarea id="kb-import-json" rows={6} value={importJson} onChange={e => setImportJson(e.target.value)} />
            </div>
            <button type="submit" className="button primary" disabled={readOnly || busy}>Import Validated Bundle</button>
          </form>
        </div>
      )}
    </section>
  );
}
