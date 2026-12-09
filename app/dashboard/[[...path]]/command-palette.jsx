'use client';
import {useState,useEffect,useRef,useId} from 'react';
import {useRouter} from 'next/navigation';
import {searchModules} from '../../../lib/master-search.mjs';
import {adminApi} from '../../../lib/dashboard-client.mjs';
import './command-palette.css';
export default function CommandPalette({enabled=true}){
 const router=useRouter(),dialog=useRef(null),trigger=useRef(null),input=useRef(null),id=useId();
 const [open,setOpen]=useState(false),[q,setQ]=useState(''),[records,setRecords]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[index,setIndex]=useState(0);
 const results=[...searchModules(q),...records];
 function close(){dialog.current?.close();setOpen(false);trigger.current?.focus();}
 useEffect(()=>{function key(e){if(enabled&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();if(document.querySelector('dialog[open]')&&!dialog.current?.open)return;setOpen(true);}}window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[enabled]);
 useEffect(()=>{if(open&&enabled){dialog.current?.showModal();input.current?.focus();}else if(dialog.current?.open)dialog.current.close();},[open,enabled]);
 useEffect(()=>{
  setRecords([]);setIndex(0);setError('');setBusy(false);
  if(!open||!enabled||q.trim().length<2)return;
  const controller=new AbortController();setBusy(true);
  const timer=setTimeout(()=>{adminApi('master-search?q='+encodeURIComponent(q),{signal:controller.signal}).then(r=>{if(!controller.signal.aborted)setRecords(r.data||[]);}).catch(()=>{if(!controller.signal.aborted)setError('Record search unavailable. Module navigation is still available.');}).finally(()=>{if(!controller.signal.aborted)setBusy(false);});},250);
  return()=>{clearTimeout(timer);controller.abort();};
 },[q,open,enabled]);
 function choose(item){if(!item||!/^\/dashboard(?:\/[a-z0-9-]+(?:\/[1-9][0-9]{0,19})?)?$/.test(item.href))return;close();setQ('');router.push(item.href);}
 function keys(e){if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();setIndex(i=>Math.max(0,Math.min(results.length-1,i+(e.key==='ArrowDown'?1:-1))));}else if(e.key==='Enter'){e.preventDefault();choose(results[index]);}}
 return <><button ref={trigger} type="button" className="command-trigger" disabled={!enabled} onClick={()=>setOpen(true)} aria-haspopup="dialog">Search <kbd>Ctrl K</kbd></button>
 <dialog ref={dialog} className="command-dialog" aria-labelledby={id+'-title'} onCancel={e=>{e.preventDefault();close();}} onClose={()=>setOpen(false)}>
 <header><h2 id={id+'-title'}>Search workspace</h2><button type="button" onClick={close}>Close</button></header>
 <label htmlFor={id+'-input'}>Modules, projects, experience and tasks</label><input ref={input} id={id+'-input'} value={q} maxLength={100} onChange={e=>setQ(e.target.value)} onKeyDown={keys} placeholder="Search workspace..." autoComplete="off"/>
 <div className="command-results" aria-label="Search results">{results.map((item,i)=><button key={item.id} type="button" data-selected={i===index} onMouseEnter={()=>setIndex(i)} onClick={()=>choose(item)}><span>{item.label}</span><small>{item.kind}</small></button>)}</div>
 {busy&&<p role="status">Searching records...</p>}{error&&<p role="alert">{error}</p>}{!busy&&!error&&!results.length&&<p role="status">No results.</p>}
 <footer>Arrow keys to select · Enter to open · Esc to close</footer></dialog></>;
}
