'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { adminApi as api, jsonRequest, streamAdminGeneration } from '../../../lib/dashboard-client.mjs';
import ModelUsage from './model-usage';
import './ideas-workspace.css';

const AVAILABILITY = ['installed', 'available_remotely', 'unavailable', 'unknown'];

export default function ModelsWorkspace({ refresh, readOnly }) {
  const [overview, setOverview] = useState(null);
  const [data, setData] = useState({ models: [], runtimes: [], runs: [], benchmarks: [], evaluations: [], available_ideas: [], available_docs: [], hardware: null });
  const [tab, setTab] = useState('registry'); // registry | runtimes | playground | compare | evals
  const [search, setSearch] = useState('');
  const [availFilter, setAvailFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [rtForm, setRtForm] = useState({ name: '', provider_type: 'ollama', endpoint_url: 'http://127.0.0.1:11434', is_enabled: false, allowlisted: true, max_concurrency: 1, timeout_ms: 15000, notes: '' });
  const [modelForm, setModelForm] = useState({ runtime_id: '', name: '', version_tag: '', architecture: '', parameter_size: '', quantization: 'Q4_K_M', license: '', source: '', availability: 'unknown', est_vram_mib: '', est_ram_mib: '', idea_id: '', kb_document_id: '', notes: '' });
  const [playForm, setPlayForm] = useState({ model_id: '', prompt_text: '', temperature: 0.3, max_tokens: 256, top_p: 0.9 });
  const [playOutput, setPlayOutput] = useState(null);
  const abortRef = useRef(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  const [benchForm, setBenchForm] = useState({ model_id: '', name: '', dataset_name: 'synthetic-latency', prompt_count: 3, avg_latency_ms: 420, tokens_per_sec: '', output_chars: 512, peak_vram_mib: '', notes: '' });
  const [evalForm, setEvalForm] = useState({ model_id: '', criteria: '', dataset_label: 'synthetic-eval', input_text: '', expected_answer: '', actual_output: '', score: '4', human_review_notes: '', reviewer_status: 'pending' });
  const [compareIds, setCompareIds] = useState([]);

  const listVersion=useRef(0);
  const loadList=useCallback(async ()=>{
    const version=++listVersion.current;
    setError('');
    try{
      const qs=new URLSearchParams({search,availability:availFilter});
      const list=await api(`models?${qs}`);
      if(version!==listVersion.current)return;
      setData(list);
      if(list.models?.length){
        const firstId=list.models[0].id;
        setPlayForm(form=>form.model_id?form:{...form,model_id:firstId});
        setBenchForm(form=>form.model_id?form:{...form,model_id:firstId});
        setEvalForm(form=>form.model_id?form:{...form,model_id:firstId});
      }
    }catch(error){
      if(version===listVersion.current)setError(error.message);
    }
  },[search,availFilter]);

  const loadOverview=useCallback(async ()=>{
    try{setOverview(await api('models/overview'));}
    catch{setOverview(null);}
  },[]);
  const loadAll=()=>Promise.all([loadList(),loadOverview()]);

  useEffect(()=>{
    void loadList();
    return ()=>{listVersion.current++;};
  },[loadList,refresh]);
  useEffect(()=>{void loadOverview();},[loadOverview,refresh]);

  async function addRuntime(event) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('models/runtimes', jsonRequest('POST', rtForm));
      setRtForm({ name: '', provider_type: 'ollama', endpoint_url: 'http://127.0.0.1:11434', is_enabled: false, allowlisted: true, max_concurrency: 1, timeout_ms: 15000, notes: '' });
      setNotice('Runtime interface saved.');
      await loadAll();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function probeRt(id) {
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const res = await api(`models/runtimes/${id}/probe`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      setNotice(`Probe result (${res.runtime.health_status}): ${res.detail}`);
      await loadAll();
    } catch (e) {
      setError(e.message);
      await loadAll();
    } finally {
      setBusy(false);
    }
  }

  async function addModel(event) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('models', jsonRequest('POST', {
        ...modelForm,
        runtime_id: modelForm.runtime_id || null,
        est_vram_mib: modelForm.est_vram_mib === '' ? null : Number(modelForm.est_vram_mib),
        est_ram_mib: modelForm.est_ram_mib === '' ? null : Number(modelForm.est_ram_mib),
        idea_id: modelForm.idea_id || null,
        kb_document_id: modelForm.kb_document_id || null
      }));
      setModelForm({ runtime_id: '', name: '', version_tag: '', architecture: '', parameter_size: '', quantization: 'Q4_K_M', license: '', source: '', availability: 'unknown', est_vram_mib: '', est_ram_mib: '', idea_id: '', kb_document_id: '', notes: '' });
      setNotice('Model registered in catalog.');
      await loadAll();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function runPlayground(event) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      setPlayOutput({ status: 'generating', response_text: '' });
      const result = await streamAdminGeneration('models/playground', {
        model_id: playForm.model_id,
        prompt_text: playForm.prompt_text,
        temperature: Number(playForm.temperature),
        max_tokens: Number(playForm.max_tokens),
        top_p: Number(playForm.top_p),
        stream: true
      }, ctrl.signal, text => setPlayOutput(current => ({ ...current, response_text: current.response_text + text })));
      setPlayOutput(result.run);
      setNotice('Playground run recorded.');
      await loadAll();
    } catch (e) {
      setPlayOutput(current => ({ ...current, status: ctrl.signal.aborted ? 'cancelled' : 'error' }));
      setError(ctrl.signal.aborted ? 'Generation cancelled by user.' : e.message);
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  async function addBenchmark(event) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('models/benchmarks', jsonRequest('POST', {
        ...benchForm,
        prompt_count: Number(benchForm.prompt_count),
        avg_latency_ms: Number(benchForm.avg_latency_ms),
        tokens_per_sec: benchForm.tokens_per_sec === '' ? null : Number(benchForm.tokens_per_sec),
        output_chars: Number(benchForm.output_chars),
        peak_vram_mib: benchForm.peak_vram_mib === '' ? null : Number(benchForm.peak_vram_mib)
      }));
      setNotice('Benchmark recorded.');
      await loadAll();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function addEvaluation(event) {
    event.preventDefault();
    if (readOnly) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api('models/evaluations', jsonRequest('POST', {
        ...evalForm,
        score: evalForm.score ? Number(evalForm.score) : null
      }));
      setNotice('Evaluation recorded.');
      await loadAll();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  const m = overview?.metrics;
  const u = overview?.usage;
  const hw = data.hardware || overview?.hardware;

  return (
    <section className="md10-wrap" aria-label="AI Model Lab workspace">
      {error && <p className="feedback error" role="alert">{error}</p>}
      {notice && <p className="feedback notice" role="status">{notice}</p>}

      {hw && (
        <div className="md10-subitem" role="status">
          <div className="md10-toolbar">
            <strong>Verified Hardware Telemetry ({hw.source})</strong>
            <div className="md10-badges">
              <span className="md10-badge">
                GPU VRAM: {hw.gpu?.available ? `${hw.gpu.used_mib ?? 0} / ${hw.gpu.total_mib} MiB` : 'Unavailable / stale snapshot'}
              </span>
              <span className="md10-badge">
                RAM: {Math.round((hw.ram?.total_bytes || 0) / (1024 ** 3))} GB container/host reported
              </span>
              {hw.gpu?.busy_guard_triggered && <span className="md10-badge accent">GPU Protection Active (&ge;80% VRAM busy)</span>}
            </div>
          </div>
        </div>
      )}

      {m && (
        <div className="md10-metrics" aria-label="Model Lab metrics">
          <div className="md10-metric"><span>Registered Models</span><strong>{m.total_models}</strong></div>
          <div className="md10-metric"><span>Installed Locally</span><strong>{m.installed}</strong></div>
          <div className="md10-metric"><span>Available Remotely</span><strong>{m.available_remotely}</strong></div>
          <div className="md10-metric"><span>Unavailable</span><strong>{m.unavailable}</strong></div>
          <div className="md10-metric"><span>Playground Runs</span><strong>{u?.total_runs || 0}</strong></div>
          <div className="md10-metric"><span>Recorded Tokens</span><strong>{u?.total_tokens || 0}</strong></div>
        </div>
      )}

      <div className="md10-tabs" role="tablist" aria-label="Model Lab sections">
        {[
          ['registry', `Models (${data.models.length})`],
          ['runtimes', `Runtimes (${data.runtimes.length})`],
          ['playground', 'Playground'],
          ['usage', 'Usage analytics'],
          ['compare', `Compare Runs (${data.runs.length})`],
          ['evals', `Benchmarks & Evals (${data.benchmarks.length + data.evaluations.length})`]
        ].map(([k, label]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'button primary' : 'button secondary'} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {tab==='usage'&&<ModelUsage runs={data.runs}/>}

      {tab === 'registry' && (
        <div className="md10-list">
          <div className="md10-filters" role="search">
            <input aria-label="Search models" placeholder="Search name, architecture, quantization..." value={search} onChange={e => setSearch(e.target.value)} />
            <select aria-label="Filter availability" value={availFilter} onChange={e => setAvailFilter(e.target.value)}>
              <option value="all">All availability states</option>
              {AVAILABILITY.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>

          <form className="md10-panel" onSubmit={addModel}>
            <h3>Register Model & Hardware Estimates</h3>
            <div className="md10-grid-2">
              <div className="md10-field"><label htmlFor="mod-name">Model Name</label><input id="mod-name" required value={modelForm.name} onChange={e => setModelForm({ ...modelForm, name: e.target.value })} /></div>
              <div className="md10-field">
                <label htmlFor="mod-rt">Runtime Adapter</label>
                <select id="mod-rt" value={modelForm.runtime_id} onChange={e => setModelForm({ ...modelForm, runtime_id: e.target.value })}>
                  <option value="">Unassigned</option>
                  {data.runtimes.map(r => <option key={r.id} value={r.id}>{r.name} ({r.provider_type})</option>)}
                </select>
              </div>
              <div className="md10-field"><label htmlFor="mod-arch">Architecture</label><input id="mod-arch" placeholder="llama / qwen2" value={modelForm.architecture} onChange={e => setModelForm({ ...modelForm, architecture: e.target.value })} /></div>
              <div className="md10-field"><label htmlFor="mod-size">Parameter Size</label><input id="mod-size" placeholder="7B / 8B" value={modelForm.parameter_size} onChange={e => setModelForm({ ...modelForm, parameter_size: e.target.value })} /></div>
              <div className="md10-field"><label htmlFor="mod-quant">Quantization</label><input id="mod-quant" value={modelForm.quantization} onChange={e => setModelForm({ ...modelForm, quantization: e.target.value })} /></div>
              <div className="md10-field">
                <label htmlFor="mod-avail">Local Availability</label>
                <select id="mod-avail" value={modelForm.availability} onChange={e => setModelForm({ ...modelForm, availability: e.target.value })}>
                  {AVAILABILITY.map(a => <option key={a} value={a}>{a}</option>)}
                </select>
              </div>
              <div className="md10-field"><label htmlFor="mod-est-vram">Estimated VRAM (MiB — unverified estimate)</label><input id="mod-est-vram" type="number" min="0" value={modelForm.est_vram_mib} onChange={e => setModelForm({ ...modelForm, est_vram_mib: e.target.value })} /></div>
              <div className="md10-field"><label htmlFor="mod-est-ram">Estimated RAM (MiB — unverified estimate)</label><input id="mod-est-ram" type="number" min="0" value={modelForm.est_ram_mib} onChange={e => setModelForm({ ...modelForm, est_ram_mib: e.target.value })} /></div>
              <div className="md10-field">
                <label htmlFor="mod-idea">Linked Idea (MD-10)</label>
                <select id="mod-idea" value={modelForm.idea_id} onChange={e => setModelForm({ ...modelForm, idea_id: e.target.value })}>
                  <option value="">None</option>
                  {data.available_ideas.map(i => <option key={i.id} value={i.id}>{i.title}</option>)}
                </select>
              </div>
              <div className="md10-field">
                <label htmlFor="mod-doc">Linked Knowledge Doc (MD-11)</label>
                <select id="mod-doc" value={modelForm.kb_document_id} onChange={e => setModelForm({ ...modelForm, kb_document_id: e.target.value })}>
                  <option value="">None</option>
                  {data.available_docs.map(d => <option key={d.id} value={d.id}>{d.title}</option>)}
                </select>
              </div>
            </div>
            <button type="submit" className="button primary" disabled={readOnly || busy}>Register Model</button>
          </form>

          {data.models.map(mod => (
            <div key={mod.id} className="md10-panel">
              <div className="md10-toolbar">
                <strong>{mod.name} {mod.version_tag}</strong>
                <div className="md10-badges">
                  <span className="md10-badge accent">{mod.availability}</span>
                  {mod.parameter_size && <span className="md10-badge">{mod.parameter_size}</span>}
                  {mod.quantization && <span className="md10-badge">{mod.quantization}</span>}
                  <span className="md10-badge">{mod.compatibility.evidence_status}</span>
                </div>
              </div>
              <small>{mod.compatibility.warning}</small>
              <div className="md10-badges">
                {mod.est_vram_mib !== null && <span className="md10-badge">Est VRAM: {mod.est_vram_mib} MiB</span>}
                {mod.measured_vram_mib !== null && <span className="md10-badge accent">Measured VRAM: {mod.measured_vram_mib} MiB</span>}
                {mod.idea_title && <span className="md10-badge">Idea: {mod.idea_title}</span>}
                {mod.kb_document_title && <span className="md10-badge">KB Doc: {mod.kb_document_title}</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'runtimes' && (
        <div className="md10-list">
          <form className="md10-panel" onSubmit={addRuntime}>
            <h3>Configure Provider-Independent Runtime Adapter</h3>
            <div className="md10-grid-2">
              <div className="md10-field"><label htmlFor="rt-name">Name</label><input id="rt-name" required value={rtForm.name} onChange={e => setRtForm({ ...rtForm, name: e.target.value })} /></div>
              <div className="md10-field">
                <label htmlFor="rt-prov">Provider Type</label>
                <select id="rt-prov" value={rtForm.provider_type} onChange={e => setRtForm({ ...rtForm, provider_type: e.target.value })}>
                  <option value="ollama">Ollama</option>
                  <option value="llama_cpp">llama.cpp</option>
                  <option value="openai_local">OpenAI-compatible Local</option>
                  <option value="external_optional">Optional External (Disabled)</option>
                </select>
              </div>
              <div className="md10-field"><label htmlFor="rt-url">Allowlisted Local URL</label><input id="rt-url" value={rtForm.endpoint_url} onChange={e => setRtForm({ ...rtForm, endpoint_url: e.target.value })} /></div>
              <div className="md10-field"><label htmlFor="rt-timeout">Timeout (ms)</label><input id="rt-timeout" type="number" min="1000" max="30000" value={rtForm.timeout_ms} onChange={e => setRtForm({ ...rtForm, timeout_ms: Number(e.target.value) })} /></div>
            </div>
            <label><input type="checkbox" checked={rtForm.is_enabled} onChange={e => setRtForm({ ...rtForm, is_enabled: e.target.checked })} /> Enable local execution</label>
            <button type="submit" className="button primary" disabled={readOnly || busy}>Save Runtime</button>
          </form>

          {data.runtimes.map(rt => (
            <div key={rt.id} className="md10-subitem">
              <div className="md10-toolbar">
                <strong>{rt.name} ({rt.provider_type})</strong>
                <div className="md10-badges">
                  <span className="md10-badge">{rt.health_status}</span>
                  <span className="md10-badge">{rt.is_enabled ? 'enabled' : 'disabled'}</span>
                  <button type="button" className="button secondary" disabled={readOnly || busy} onClick={() => probeRt(rt.id)}>Probe Health</button>
                </div>
              </div>
              <small>{rt.endpoint_url || 'No endpoint configured'}</small>
            </div>
          ))}
        </div>
      )}

      {tab === 'playground' && (
        <div className="md10-panel">
          <h3>Local Playground (Explicitly Approved Endpoints Only)</h3>
          <form onSubmit={runPlayground} className="md10-list">
            <div className="md10-grid-2">
              <div className="md10-field">
                <label htmlFor="pg-mod">Model</label>
                <select id="pg-mod" required value={playForm.model_id} onChange={e => setPlayForm({ ...playForm, model_id: e.target.value })}>
                  <option value="">Choose model...</option>
                  {data.models.map(mod => <option key={mod.id} value={mod.id}>{mod.name} ({mod.availability})</option>)}
                </select>
              </div>
              <div className="md10-field"><label htmlFor="pg-max">Max Tokens (cap 2048)</label><input id="pg-max" type="number" min="1" max="2048" value={playForm.max_tokens} onChange={e => setPlayForm({ ...playForm, max_tokens: Number(e.target.value) })} /></div>
            </div>
            <div className="md10-field"><label htmlFor="pg-prompt">Prompt</label><textarea id="pg-prompt" rows={4} required value={playForm.prompt_text} onChange={e => setPlayForm({ ...playForm, prompt_text: e.target.value })} /></div>
            <div className="md10-tabs">
              <button type="submit" className="button primary" disabled={readOnly || busy || !playForm.model_id}>Run on Local Runtime</button>
              {abortRef.current && <button type="button" className="button secondary" onClick={() => abortRef.current?.abort()}>Cancel Generation</button>}
            </div>
          </form>
          {playOutput && (
            <div className="md10-subitem">
              <div className="md10-badges">
                <span className="md10-badge accent">{playOutput.status}</span>
                {playOutput.latency_ms != null && <span className="md10-badge">{playOutput.latency_ms} ms</span>}
                {playOutput.tokens_per_sec && <span className="md10-badge">{playOutput.tokens_per_sec} tok/s</span>}
              </div>
              <pre className="md10-pre">{playOutput.response_text}</pre>
            </div>
          )}
        </div>
      )}

      {tab === 'compare' && (
        <div className="md10-panel">
          <h3>Model Response Comparison</h3>
          <div className="md10-list">
            {data.runs.map(r => {
              const selected = compareIds.includes(r.id);
              return (
                <div key={r.id} className="md10-subitem">
                  <div className="md10-toolbar">
                    <strong>{r.model_name} · Run #{r.id}</strong>
                    <button type="button" className={selected ? 'button primary' : 'button secondary'} onClick={() => setCompareIds(prev => selected ? prev.filter(x => x !== r.id) : [...prev.slice(-2), r.id])}>
                      {selected ? 'Selected for Compare' : 'Compare'}
                    </button>
                  </div>
                  <div className="md10-badges">
                    <span className="md10-badge">{r.status}</span>
                    <span className="md10-badge">{r.latency_ms} ms</span>
                    {r.tokens_per_sec && <span className="md10-badge">{r.tokens_per_sec} tok/s</span>}
                  </div>
                  <pre className="md10-pre">{r.response_text || r.error_message || r.prompt_text}</pre>
                </div>
              );
            })}
            {data.runs.length === 0 && <p className="su-muted">No recorded runs yet.</p>}
          </div>
          {compareIds.length >= 2 && (
            <div className="md10-grid-2">
              {compareIds.map(id => {
                const runItem = data.runs.find(r => r.id === id);
                if (!runItem) return null;
                return (
                  <div key={id} className="md10-panel">
                    <strong>{runItem.model_name} (#{runItem.id})</strong>
                    <small>{runItem.latency_ms} ms · {runItem.completion_tokens} tok</small>
                    <pre className="md10-pre">{runItem.response_text}</pre>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'evals' && (
        <div className="md10-list">
          <form className="md10-panel" onSubmit={addBenchmark}>
            <h3>Record Benchmark Result</h3>
            <div className="md10-grid-2">
              <div className="md10-field">
                <label htmlFor="bn-mod">Model</label>
                <select id="bn-mod" required value={benchForm.model_id} onChange={e => setBenchForm({ ...benchForm, model_id: e.target.value })}>
                  <option value="">Choose model...</option>
                  {data.models.map(mod => <option key={mod.id} value={mod.id}>{mod.name}</option>)}
                </select>
              </div>
              <div className="md10-field"><label htmlFor="bn-name">Benchmark Name</label><input id="bn-name" required value={benchForm.name} onChange={e => setBenchForm({ ...benchForm, name: e.target.value })} /></div>
              <div className="md10-field"><label htmlFor="bn-lat">Avg Latency (ms)</label><input id="bn-lat" type="number" min="0" value={benchForm.avg_latency_ms} onChange={e => setBenchForm({ ...benchForm, avg_latency_ms: e.target.value })} /></div>
              <div className="md10-field"><label htmlFor="bn-tps">Tokens/sec</label><input id="bn-tps" type="number" step="0.1" min="0" value={benchForm.tokens_per_sec} onChange={e => setBenchForm({ ...benchForm, tokens_per_sec: e.target.value })} /></div>
            </div>
            <button type="submit" className="button primary" disabled={readOnly || busy || !benchForm.model_id}>Save Benchmark</button>
          </form>

          <form className="md10-panel" onSubmit={addEvaluation}>
            <h3>Add Human Evaluation</h3>
            <div className="md10-grid-2">
              <div className="md10-field"><label htmlFor="ev-crit">Criteria</label><input id="ev-crit" required value={evalForm.criteria} onChange={e => setEvalForm({ ...evalForm, criteria: e.target.value })} /></div>
              <div className="md10-field"><label htmlFor="ev-score">Score (1-5)</label><input id="ev-score" type="number" min="1" max="5" value={evalForm.score} onChange={e => setEvalForm({ ...evalForm, score: e.target.value })} /></div>
            </div>
            <div className="md10-field"><label htmlFor="ev-in">Input Prompt</label><textarea id="ev-in" rows={2} required value={evalForm.input_text} onChange={e => setEvalForm({ ...evalForm, input_text: e.target.value })} /></div>
            <div className="md10-field"><label htmlFor="ev-exp">Expected Answer</label><textarea id="ev-exp" rows={2} value={evalForm.expected_answer} onChange={e => setEvalForm({ ...evalForm, expected_answer: e.target.value })} /></div>
            <button type="submit" className="button secondary" disabled={readOnly || busy || !evalForm.model_id}>Save Evaluation</button>
          </form>

          {data.benchmarks.map(b => (
            <div key={b.id} className="md10-subitem">
              <strong>{b.model_name}: {b.name}</strong>
              <small>{b.avg_latency_ms} ms · {b.tokens_per_sec ?? 'N/A'} tok/s · {b.dataset_name}</small>
            </div>
          ))}
          {data.evaluations.map(ev => (
            <div key={ev.id} className="md10-subitem">
              <strong>{ev.model_name}: {ev.criteria} (Score {ev.score ?? 'N/A'}/5 · {ev.reviewer_status})</strong>
              <small>{ev.input_text}</small>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
