'use client';
import {useRef,useState} from 'react';
import Link from 'next/link';
import {dayKey,displayDay,monthOf,shiftDay,weekOf} from './shiv-day.mjs';
import {usePersonalRecords} from './shiv-local';
import {Plus} from './dashboard-icons';

const inr=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2});
const amount=v=>inr.format(v/100);
const categories=['Housing','Food','Transport','Health','Utilities','Shopping','Other'];
const kinds={income:'Income',expense:'Expense',bill:'Bill',subscription:'Subscription',goal:'Savings goal'};
const monthLabel=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',month:'long',year:'numeric'});
const weekday=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',weekday:'short'});
const colors=['--shiv-lavender','--shiv-rose','--shiv-sage','--shiv-amber','--accent-ink'];

export default function ShivMoney({user}){
  const today=dayKey(new Date());
  const [period,setPeriod]=useState('month'),[date,setDate]=useState(today),[draft,setDraft]=useState(null);
  const editor=useRef(null);
  const {records,save,error}=usePersonalRecords(user,'money-v1');
  const [first,last]=period==='month'?monthOf(date):[weekOf(date)[0],weekOf(date)[6]];
  const visible=(records??[]).filter(r=>r.date>=first&&r.date<=last);
  const transactions=visible.filter(r=>r.kind!=='goal').sort((a,b)=>b.date.localeCompare(a.date));
  const outgoing=transactions.filter(r=>r.kind!=='income'&&r.paid);
  const sum=rows=>rows.reduce((total,row)=>total+row.cents,0);
  const income=sum(transactions.filter(r=>r.kind==='income'&&r.paid)),expenses=sum(outgoing),balance=income-expenses;
  const bills=transactions.filter(r=>r.kind==='bill'||r.kind==='subscription');
  const due=sum(bills.filter(r=>!r.paid)),saved=Math.max(0,balance),target=sum(visible.filter(r=>r.kind==='goal'));
  const distribution=categories.map((category,index)=>({category,total:sum(outgoing.filter(r=>r.category===category)),color:colors[index%colors.length]})).filter(c=>c.total>0);
  const bars=weekOf(date).map(key=>({date:key,value:sum(outgoing.filter(r=>r.date===key))}));
  const maxBar=Math.max(1,...bars.map(b=>b.value));
  function open(record){
    setDraft(record?{...record,value:(record.cents/100).toFixed(2)}:{title:'',kind:'expense',category:'Other',paid:true,date,value:''});
    editor.current.showModal();
  }
  function submit(event){
    event.preventDefault();
    const title=draft.title.trim(),cents=Math.round(Number(draft.value)*100);
    if(!title||!Number.isSafeInteger(cents)||cents<1||cents>10000000000)return;
    const entry={id:draft.id??crypto.randomUUID(),title,cents,kind:draft.kind,category:draft.category,date:draft.date,paid:draft.paid};
    if(save([...records.filter(r=>r.id!==entry.id),entry])){setDate(entry.date);editor.current.close();}
  }
  function move(offset){setDate(period==='month'?monthOf(date,offset)[0]:shiftDay(date,7*offset));}
  return <section className="shiv-money" aria-label="Personal Money">
    <header className="shiv-page-heading"><div><h1>Money</h1><p>Personal ledger · INR · Saved in this browser</p></div>
      <div><Link href="/dashboard/business" className="button secondary">Business Hub ↗</Link>
        <button className="button primary" type="button" disabled={!records} onClick={()=>open()}><Plus size={16}/> New entry</button></div></header>
    <section className="shiv-card shiv-panel">
      <div className="shiv-planner-toolbar"><div role="group" aria-label="Money period">
        <button type="button" aria-pressed={period==='month'} onClick={()=>setPeriod('month')}>Month</button>
        <button type="button" aria-pressed={period==='week'} onClick={()=>setPeriod('week')}>Week</button></div>
        <div><button type="button" onClick={()=>move(-1)} aria-label="Previous period">‹</button>
          <strong>{period==='month'?monthLabel.format(displayDay(date)):first+' – '+last}</strong>
          <button type="button" onClick={()=>move(1)} aria-label="Next period">›</button>
          <button type="button" onClick={()=>setDate(today)}>Today</button></div></div>
      {!records?<p className="shiv-empty">{error||'Loading your personal ledger…'}</p>:<>
        <div className="shiv-money-stats">
          {[[period==='month'?'Monthly income':'Weekly income',income],['Expenses',expenses],['Balance',balance],['Unpaid bills',due],['Potential savings',saved]].map(([label,value])=>
            <div key={label}><span>{label}</span><strong>{amount(value)}</strong></div>)}
        </div>
        <h2>Spending distribution</h2>
        {distribution.length?<><div className="shiv-spending" aria-hidden="true">{distribution.map(r=><i key={r.category} style={{flex:r.total,background:'var('+r.color+')'}}/>)}</div>
          <ul className="shiv-spending-key">{distribution.map(r=><li key={r.category}>{r.category} <strong>{amount(r.total)}</strong></li>)}</ul></>:<p className="shiv-empty">No paid expenses in this period.</p>}
      </>}
    </section>
    <div className="shiv-day-grid">
      <section className="shiv-card shiv-panel"><h2>Weekly spending</h2><div className="shiv-bars">{bars.map(bar=>
        <div key={bar.date}><strong>{amount(bar.value)}</strong><i style={{height:(bar.value/maxBar)*60+'px'}}/><small>{weekday.format(displayDay(bar.date))}</small></div>)}</div>
        <h2>Savings goals</h2>{target>0?<p>{amount(saved)} of {amount(target)} available toward your goal <progress aria-label="Savings goal progress" max={target} value={Math.min(saved,target)}/></p>:<p className="shiv-empty">Add a savings goal to see progress.</p>}</section>
      <section className="shiv-card shiv-panel"><h2>Bills &amp; subscriptions</h2>{bills.length?<ul>{bills.map(r=><li key={r.id}>
        <span><strong>{r.title}</strong><small>{r.date} · {r.paid?'Paid':'Unpaid'} · {kinds[r.kind]}</small></span><strong>{amount(r.cents)}</strong></li>)}</ul>:<p className="shiv-empty">No bills or subscription entries in this period.</p>}</section>
    </div>
    <section className="shiv-card shiv-panel"><h2>Transaction history</h2>
      {visible.length?<ul>{[...visible].sort((a,b)=>b.date.localeCompare(a.date)).map(r=><li key={r.id}>
        <span><strong>{r.title}</strong><small>{r.date} · {kinds[r.kind]}{r.kind==='goal'?'':' · '+(r.paid?'Paid':'Unpaid')}</small></span>
        <strong>{amount(r.cents)}</strong><button type="button" onClick={()=>open(r)}>Edit</button>
      </li>)}</ul>:<p className="shiv-empty">No personal entries in this period.</p>}
    </section>
    {error&&<p role="alert">{error}</p>}
    <dialog ref={editor} className="shiv-edit" aria-labelledby="shiv-money-title">{draft&&<form onSubmit={submit}>
      <h2 id="shiv-money-title">{draft.id?'Edit entry':'New personal entry'}</h2>
      <label>Title<input required maxLength={100} value={draft.title} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
      <label>Type<select value={draft.kind} onChange={e=>setDraft({...draft,kind:e.target.value})}>{Object.entries(kinds).map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
      <label>Amount (INR)<input required type="number" min="0.01" max="100000000" step="0.01" value={draft.value} onChange={e=>setDraft({...draft,value:e.target.value})}/></label>
      <label>Date<input required type="date" value={draft.date} onChange={e=>setDraft({...draft,date:e.target.value})}/></label>
      {draft.kind!=='goal'&&<><label>Category<select value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value})}>{categories.map(c=><option key={c}>{c}</option>)}</select></label>
        <label><input type="checkbox" checked={draft.paid} onChange={e=>setDraft({...draft,paid:e.target.checked})}/> Paid</label></>}
      {error&&<p role="alert">{error}</p>}
      <div>{draft.id&&<button type="button" onClick={()=>{if(save(records.filter(r=>r.id!==draft.id)))editor.current.close();}}>Delete entry</button>}
        <button type="button" onClick={()=>editor.current.close()}>Cancel</button><button className="button primary" type="submit">Save entry</button></div>
    </form>}</dialog>
  </section>;
}
