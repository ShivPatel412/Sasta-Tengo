'use client';
import {useEffect,useState} from 'react';
import {adminApi,jsonRequest} from '../../../lib/dashboard-client.mjs';
export function CalibrationReview({readOnly}){
 const [data,setData]=useState(null),[index,setIndex]=useState(0),[scores,setScores]=useState({}),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[reviewId,setReviewId]=useState(null);
 async function load(){try{const result=await adminApi('gaming-calibration');setData(result.calibration);}catch{setMessage('Calibration connection unavailable.');}}
 useEffect(()=>{load();const timer=setInterval(load,15000);return()=>clearInterval(timer);},[]);
 const row=data?.examples?.[index];
 useEffect(()=>{setScores({});setReviewId(null);setMessage('');},[row?.asset_sha256]);
 if(!row)return <p>Calibration previews are being prepared.</p>;
 async function save(event){event.preventDefault();setBusy(true);const id=reviewId??crypto.randomUUID();setReviewId(id);try{await adminApi('gaming-calibration',jsonRequest('POST',{dataset_id:data.dataset_id,asset_sha256:row.asset_sha256,review_id:id,scores:Object.fromEntries(Object.entries(scores).map(([k,v])=>[k,Number(v)]))}));setMessage('Calibration review saved. This does not approve a production reel.');await load();}catch(error){setMessage(error.message);}finally{setBusy(false);}}
 return <section className="gaming-panel"><h2>One-time AI calibration</h2><p>Review the actual audio and video. Ratings establish a benchmark; future reels use automatic quality gates. Unreviewed sampling groups are not ground truth.</p>
 <label>Example <select value={index} onChange={e=>setIndex(Number(e.target.value))}>{data.examples.map((r,i)=><option key={r.asset_sha256} value={i}>{i+1}. {r.id}{r.reviews.length?' — reviewed':''}</option>)}</select></label>
 <video key={row.asset_sha256} src={row.preview} controls preload="metadata" style={{width:'100%',maxWidth:640,maxHeight:540}}/>
 <p>{row.duration_ms/1000}s · Private calibration only · {row.ground_truth_scope??'Awaiting your review'}</p>
 <form onSubmit={save}>{data.criteria.map(key=><label key={key} style={{display:'block',margin:'8px 0'}}>{key.replaceAll('_',' ')} <input type="number" min="0" max="100" required value={scores[key]??''} onChange={e=>setScores({...scores,[key]:e.target.value})}/></label>)}
 <button disabled={busy||readOnly}>{busy?'Saving…':'Save calibration review'}</button></form>{message&&<p role="status">{message}</p>}
 </section>;
}
