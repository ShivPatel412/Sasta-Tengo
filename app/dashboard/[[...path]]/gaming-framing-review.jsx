'use client';

import {useEffect,useRef,useState} from 'react';
import {adminApi,jsonRequest} from '../../../lib/dashboard-client.mjs';

const route='gaming-v7/framing';
const asset=id=>'/api/admin/'+route+'/assets/'+encodeURIComponent(id);

function Candidate({row,readOnly,onChanged}) {
  const [alternative,setAlternative]=useState(row.alternatives[0]?.id||'');
  const [notes,setNotes]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const pending=useRef(null);
  async function decide(status) {
    const input={
      source_sha256:row.source_sha256,candidate_id:row.candidate_id,
      revision_id:row.revision_id,revision_digest:row.revision_digest,
      dossier_digest:row.dossier_digest,expected_event_sequence:row.last_event_sequence,
      status,alternative_id:alternative,notes,full_interval_reviewed:false,
    };
    const key=JSON.stringify(input);
    if(pending.current?.key!==key)pending.current={key,id:crypto.randomUUID()};
    setBusy(true);setError('');
    try {
      await adminApi(route,jsonRequest('POST',{...input,idempotency_key:pending.current.id}));
      await onChanged();
    } catch(failure) {setError(failure.message);}
    finally {setBusy(false);}
  }
  return <article className="gaming-card">
    <h3>Candidate {row.candidate_id}</h3>
    <p>{row.current_status.replaceAll('_',' ')} · Quality score {row.quality_score}</p>
    <label>Framing alternative<select value={alternative} onChange={event=>setAlternative(event.target.value)}>
      {row.alternatives.map(item=><option key={item.id} value={item.id}>{item.id}</option>)}
    </select></label>
    {row.samples.map(sample=>{
      const preview=sample.preview_assets[alternative]?.asset_id;
      return preview?<figure key={sample.label}><img src={asset(preview)} alt={sample.label+' framing preview'} loading="lazy" width={180}/><figcaption>{sample.label}</figcaption></figure>:null;
    })}
    <p>These sampled previews support review feedback. Approval requires reviewing the full interval.</p>
    <label>Review notes<textarea value={notes} maxLength={2000} onChange={event=>setNotes(event.target.value)}/></label>
    <div className="gaming-row">
      <button disabled={busy||readOnly||!alternative||row.current_status==='STALE'} onClick={()=>decide('CHANGES_REQUESTED')}>Request changes</button>
      <button disabled={busy||readOnly||!alternative||row.current_status==='STALE'} onClick={()=>decide('REJECTED')}>Reject framing</button>
    </div>
    {error&&<p role="alert">{error}</p>}
  </article>;
}

export default function FramingReview({readOnly}) {
  const [data,setData]=useState(null);
  const [cursor,setCursor]=useState('');
  const [previous,setPrevious]=useState([]);
  const [error,setError]=useState('');
  const path=route+(cursor?'?after='+encodeURIComponent(cursor):'');
  async function reload() {setData(await adminApi(path));}
  useEffect(()=>{
    const controller=new AbortController();
    setError('');
    setData(null);
    adminApi(path,{signal:controller.signal}).then(setData).catch(failure=>{
      if(!controller.signal.aborted)setError(failure.message);
    });
    return ()=>controller.abort();
  },[path]);
  return <section className="gaming-panel">
    <h2>Framing review</h2>
    {error?<p role="alert">{error}</p>:!data?<p role="status">Loading candidates…</p>:
      data.candidates.length?data.candidates.map(row=><Candidate
        key={row.source_sha256+':'+row.candidate_id+':'+row.dossier_digest+':'+row.last_event_sequence}
        row={row} readOnly={readOnly} onChanged={reload}/>):<p>No framing candidates.</p>}
    {data&&<div className="gaming-row">
      <button disabled={!previous.length} onClick={()=>{setCursor(previous.at(-1));setPrevious(previous.slice(0,-1));}}>Previous candidates</button>
      <button disabled={!data.has_more} onClick={()=>{setPrevious([...previous,cursor]);setCursor(data.next_cursor);}}>Next candidates</button>
    </div>}
  </section>;
}
