'use client';
import {useState} from 'react';
import {adminApi,jsonRequest} from '../../../lib/dashboard-client.mjs';
export default function GamingV7Intake(){
  const [url,setUrl]=useState(''),[rights,setRights]=useState(false),[pending,setPending]=useState(false),[message,setMessage]=useState(''),[requestId,setRequestId]=useState(null);
  async function submit(event){
    event.preventDefault();setPending(true);setMessage('');
    const id=requestId||crypto.randomUUID();setRequestId(id);
    try{
      const result=await adminApi('gaming-v7/intake',jsonRequest('POST',{request_id:id,youtube_url:url,rights_confirmed:rights}));
      setMessage(result.duplicate?'This source is already saved for V7.':'Saved for V7. Waiting for analysis authorization; processing has not started.');
      setUrl('');setRights(false);setRequestId(null);
    }catch(error){setMessage(error.message||'Unable to save V7 source.');}
    finally{setPending(false);}
  }
  return <section className="gaming-card">
    <h2>V7 livestream intake</h2>
    <p>Save a source for review. Existing analysis continues independently.</p>
    <form className="gaming-intake-form" onSubmit={submit}>
      <label htmlFor="v7-source-url">YouTube livestream URL</label>
      <input id="v7-source-url" type="url" required maxLength={500} value={url} onChange={event=>{setUrl(event.target.value);setRequestId(null);}} placeholder="https://www.youtube.com/live/…" />
      <label className="gaming-intake-rights"><input type="checkbox" checked={rights} onChange={event=>setRights(event.target.checked)} required /> I have permission to process this source.</label>
      <button type="submit" disabled={pending||!rights}>{pending?'Saving…':'Save V7 source'}</button>
    </form>
    {message&&<p role="status">{message}</p>}
  </section>;
}
