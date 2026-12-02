'use client';
import {useState} from 'react';
import {adminApi,jsonRequest} from '../../../lib/dashboard-client.mjs';
export default function GamingVideoIntake(){
  const [url,setUrl]=useState(''),[rights,setRights]=useState(false),[pending,setPending]=useState(false),[message,setMessage]=useState(''),[requestId,setRequestId]=useState(null);
  async function submit(event){
    event.preventDefault();
    if(pending || !rights || !url.trim())return;
    setPending(true);setMessage('');
    const id=requestId||crypto.randomUUID();setRequestId(id);
    try{
      const result=await adminApi('gaming-v7/intake',jsonRequest('POST',{request_id:id,youtube_url:url,rights_confirmed:rights}));
      setMessage(result.duplicate?'This video is already submitted.':'Video submitted. Awaiting analysis approval.');
      setUrl('');setRights(false);setRequestId(null);
    }catch(error){setMessage(error.message||'Unable to submit the video.');}
    finally{setPending(false);}
  }
  return <section className="gaming-card">
    <h2>Add a video</h2>
    <form className="gaming-intake-form" onSubmit={submit}>
      <label htmlFor="gaming-video-url">YouTube video or livestream link</label>
      <input id="gaming-video-url" type="url" required maxLength={500} disabled={pending} value={url} onChange={event=>{setUrl(event.target.value);setRequestId(null);}} placeholder="https://www.youtube.com/watch?v=…" />
      <label className="gaming-intake-rights"><input type="checkbox" checked={rights} disabled={pending} onChange={event=>setRights(event.target.checked)} required /> I have permission to process this video.</label>
      <button type="submit" disabled={pending||!rights||!url.trim()}>{pending?'Submitting…':'Submit for analysis'}</button>
    </form>
    {message&&<p role="status">{message}</p>}
  </section>;
}
