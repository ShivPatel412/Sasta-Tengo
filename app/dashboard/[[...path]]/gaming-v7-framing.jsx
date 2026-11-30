'use client';
import {useEffect,useState} from 'react';
const labels={APPROVED:'Approve',REJECTED:'Reject',CHANGES_REQUESTED:'Request changes',REVOKED:'Revoke approval'};
export default function GamingV7Framing(){
 const [data,setData]=useState(null),[error,setError]=useState(''),[cursor,setCursor]=useState(''),[index,setIndex]=useState(0),[alt,setAlt]=useState(''),[ack,setAck]=useState(false),[notes,setNotes]=useState(''),[sourceView,setSourceView]=useState(false),[busy,setBusy]=useState(false);
 async function load(after=cursor){try{const r=await fetch('/api/admin/gaming-v7/framing?after='+encodeURIComponent(after),{cache:'no-store'});if(!r.ok)throw Error(r.status===401?'Sign in to review framing.':'Framing review unavailable ('+r.status+').');setData(await r.json());setIndex(0);setError('');}catch(e){setError(e.message);}}
 useEffect(()=>{load('');},[]);
 const c=data?.candidates?.[index],choice=c?.alternatives?.find(a=>a.id===(alt||c.recommended_alternative_id));
 useEffect(()=>{setAlt('');setAck(false);setNotes('');setSourceView(false);},[c?.candidate_id,c?.dossier_digest]);
 function next(){if(index+1<(data?.candidates?.length||0))setIndex(index+1);else if(data?.has_more){setCursor(data.next_cursor);load(data.next_cursor);}}
 async function act(status){if(!c||!choice||busy)return;setBusy(true);try{const r=await fetch('/api/admin/gaming-v7/framing',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source_sha256:c.source_sha256,candidate_id:c.candidate_id,revision_id:c.revision_id,revision_digest:c.revision_digest,dossier_digest:c.dossier_digest,expected_event_sequence:c.last_event_sequence,idempotency_key:crypto.randomUUID(),alternative_id:choice.id,status,notes,full_interval_reviewed:ack})});if(!r.ok){const e=await r.json();throw Error(e.error||'Decision was not saved. Refresh before retrying.');}await load();}catch(e){setError(e.message);}finally{setBusy(false);}}
 useEffect(()=>{function key(e){if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)||e.ctrlKey||e.metaKey||e.altKey)return;if(e.key==='ArrowRight'){e.preventDefault();next();}}window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[index,data]);
 return <section className="gaming-card"><h2>Candidate framing review</h2>{error&&<p role="alert">{error}</p>}
 {!c?<p>No candidate dossiers available. Fresh audiovisual review and reconciliation remain separate approval gates.</p>:<>
 <div className="gaming-row"><strong>{c.candidate_id}</strong><span>{c.current_status.replaceAll('_',' ')}</span></div>
 <p>Revision {c.revision_id} · {(c.interval.start_ms/1000).toFixed(2)}–{(c.interval.end_ms/1000).toFixed(2)}s · {(c.duration_ms/1000).toFixed(2)}s</p>
 <p>Emotion {c.emotion} · Score {c.quality_score}/100 · Confidence {c.confidence} · Recovery {c.recovery_status} · Duplicates {c.duplicate_status}</p>
 <label>Fixed framing alternative <select value={choice?.id||''} onChange={e=>{setAlt(e.target.value);setAck(false);}}>{c.alternatives.map(a=><option key={a.id} value={a.id}>{a.id.replaceAll('_',' ')}{a.render_supported?'':' (renderer unavailable)'}</option>)}</select></label>
 <p>Crop {choice?.framing.gameplay_crop.join(', ')} · Facecam {choice?.framing.facecam_regions.map(r=>r.side).join(', ')}</p>
 <ul>{[...new Set([...(c.warnings||[]),...(choice?.warnings||[])])].map(w=><li key={w}>{w.replaceAll('_',' ')}</li>)}</ul>
 <button type="button" onClick={()=>setSourceView(!sourceView)}>{sourceView?'Inspect fixed crop':'Inspect original source frames'}</button>
 <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))',gap:12,marginTop:12}}>{c.samples.map(s=><figure key={s.label} style={{margin:0}}><img alt={s.label+' '+(sourceView?'source':'fixed framing')} loading="lazy" style={{width:'100%',height:'auto'}} src={'/api/admin/gaming-v7/framing/assets/'+(sourceView?s.source_asset.asset_id:s.preview_assets[choice.id].asset_id)}/><figcaption>{s.label} · {(s.at_ms/1000).toFixed(2)}s</figcaption></figure>)}</div>
 <p>These four stills do not establish continuous visibility. Watch the entire exact source interval in your authorized player, checking dialogue, subject, HUD, facecam and crop before approving.</p>
 <label><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)}/> I watched the full interval and verified the selected fixed framing.</label>
 <label>Review notes<textarea maxLength={2000} value={notes} onChange={e=>setNotes(e.target.value)} style={{display:'block',width:'100%'}}/></label>
 <div className="gaming-row">{Object.entries(labels).map(([state,label])=><button key={state} type="button" disabled={busy||(state==='APPROVED'&&(!c.approval_eligible||!choice?.render_supported||!ack))} onClick={()=>act(state)}>{label}</button>)}<button type="button" onClick={next} disabled={busy||(!data.has_more&&index+1>=data.candidates.length)}>Next candidate →</button></div>
 {!c.approval_eligible&&<p>Approval is blocked until the current reconciliation revision and mandatory evidence checks pass.</p>}</>}
 <button type="button" disabled={busy} onClick={()=>load()}>Refresh reviews</button></section>;
}

