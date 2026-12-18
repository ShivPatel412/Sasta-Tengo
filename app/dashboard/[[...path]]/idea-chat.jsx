'use client';

import { useEffect, useRef, useState } from 'react';
import { adminApi as api, jsonRequest } from '../../../lib/dashboard-client.mjs';

export default function IdeaChat({onSaved}) {
  const [available,setAvailable] = useState(null);
  const [messages,setMessages] = useState([]);
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const lock = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    api('ideas/chat',{signal:controller.signal}).then(result => setAvailable(result.available)).catch(() => {
      if (!controller.signal.aborted) setAvailable(false);
    });
    return () => controller.abort();
  },[]);

  async function run(payload) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await api('ideas/chat',jsonRequest('POST',payload));
      if (result.reply) {
        setMessages([...payload.messages,result.reply]);
        setMessage('');
      } else {
        await onSaved(result.idea);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  return <section className="md10-panel idea-chat" aria-labelledby="idea-chat-title">
    <div className="md10-toolbar">
      <h3 id="idea-chat-title">Idea chat</h3>
      <a className="button secondary" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">Open ChatGPT</a>
    </div>
    {available===null && <p role="status">Checking chat availability…</p>}
    {available===false && <p className="su-muted">Import a conversation to save it as an idea folder. In-app chat requires an OpenAI connection.</p>}
    {available && <>
      {messages.length>0 && <ol className="idea-chat-thread" aria-label="Conversation">
        {messages.map(({role,content},index)=><li key={index}><strong>{role==='user'?'You':'Assistant'}</strong><p>{content}</p></li>)}
      </ol>}
      <form className="idea-chat-form" onSubmit={e=>{
        e.preventDefault();
        if(message.trim()&&messages.length<24)run({action:'reply',messages:[...messages,{role:'user',content:message.trim()}]});
      }}>
        <label className="md10-field">Your idea<textarea value={message} onChange={e=>setMessage(e.target.value)} maxLength={5000} rows={3} disabled={busy||messages.length>=24} placeholder="What are you thinking about?"/></label>
        <div className="md10-toolbar">
          <button className="button secondary" disabled={busy||!message.trim()||messages.length>=24}>Send</button>
          {messages.length>0&&<button type="button" className="button primary" disabled={busy||!!message.trim()} onClick={()=>run({action:'save',messages})}>Save notes and folder</button>}
        </div>
      </form>
    </>}
    {available!==null && <details open={available===false||undefined}>
      <summary>Import a ChatGPT conversation</summary>
      <form className="idea-chat-form" onSubmit={e=>{
        e.preventDefault();
        run({action:'import',...Object.fromEntries(new FormData(e.currentTarget))});
      }}>
        <label className="md10-field">Idea title<input name="title" required maxLength={255}/></label>
        <label className="md10-field">Conversation<textarea name="content" required rows={4} maxLength={85000}/></label>
        <label className="md10-field">Notes<textarea name="notes" rows={2} maxLength={20000}/></label>
        <button className="button primary" disabled={busy}>Save idea folder</button>
      </form>
    </details>}
    {busy&&<p role="status">Working on your idea…</p>}
    {error&&<p className="feedback error" role="alert">{error}</p>}
  </section>;
}
