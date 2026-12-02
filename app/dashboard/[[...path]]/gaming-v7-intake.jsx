'use client';
import {useState} from 'react';
import {adminApi,jsonRequest} from '../../../lib/dashboard-client.mjs';
export default function GamingVideoIntake({onSubmit}){
  const [url,setUrl]=useState(''),[rights,setRights]=useState(false),[pending,setPending]=useState(false),[message,setMessage]=useState(''),[requestId,setRequestId]=useState(null);
  async function submit(event){
    event.preventDefault();
    if(pending || !rights || !url.trim())return;
    setPending(true);setMessage('');
    const id=requestId||crypto.randomUUID();setRequestId(id);
    try{
      const result=await adminApi('funny-reels',jsonRequest('POST',{request_id:id,youtube_url:url,rights_confirmed:rights}));
      onSubmit();
      if(result.state==='QUEUED'||result.state==='ALREADY_IN_QUEUE'){
        setMessage(result.duplicate||result.state==='ALREADY_IN_QUEUE'?'This video already has a queue entry.':'Video queued. It will start when the worker is free.');
        setUrl('');setRights(false);setRequestId(null);
      }else setMessage(result.state==='QUEUE_UNAVAILABLE'?'Queue unavailable. Try again after the connection is restored.':'Queue confirmation pending. Check Execution before submitting again.');
    }catch(error){setMessage(error.message||'Unable to submit the video.');}
    finally{setPending(false);}
  }
  return <section className="gaming-card">
    <h2>Add a video</h2>
    <form className="gaming-intake-form" onSubmit={submit}>
      <label htmlFor="gaming-video-url">YouTube video or livestream link</label>
      <input id="gaming-video-url" type="url" required maxLength={500} disabled={pending} value={url} onChange={event=>{setUrl(event.target.value);setRequestId(null);}} placeholder="https://www.youtube.com/watch?v=…" />
      <label className="gaming-intake-rights"><input type="checkbox" checked={rights} disabled={pending} onChange={event=>setRights(event.target.checked)} required /> I have permission to process this video.</label>
      <button type="submit" disabled={pending||!rights||!url.trim()}>{pending?'Submitting…':'Add to queue'}</button>
    </form>
    {message&&<p role="status">{message}</p>}
  </section>;
}
