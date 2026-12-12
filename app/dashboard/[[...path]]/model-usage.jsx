'use client';

import {useState} from 'react';
import './workspace-panels.css';

const ranges=[['24h','24 hours',24,4],['7d','7 days',168,24],['30d','30 days',720,24]];
const stampDay=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short'});
const stampHour=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',hour:'numeric',hour12:true});
const count=new Intl.NumberFormat('en-IN');
const hourMs=3600000;
const istOffset=5.5*hourMs;

export default function ModelUsage({runs}) {
  const [range,setRange]=useState('7d');
  const [, ,hours,step]=ranges.find(([key])=>key===range);
  const now=Date.now();
  const recent=runs.filter(run=>{
    const timestamp=Date.parse(run.created_at);
    return timestamp>=now-hours*hourMs&&timestamp<=now;
  });
  const period=step*hourMs;
  const bucketStart=time=>Math.floor((time+istOffset)/period)*period-istOffset;
  const first=bucketStart(now-hours*hourMs);
  const buckets=Array.from({length:Math.round((bucketStart(now)-first)/period)+1},(_,index)=>({
    time:first+index*period,input:0,output:0
  }));
  const modelTokens=new Map();
  let input=0,output=0,completed=0;
  for(const run of recent){
    const prompt=run.prompt_tokens||0, completion=run.completion_tokens||0;
    const bucket=buckets[Math.round((bucketStart(Date.parse(run.created_at))-first)/period)];
    bucket.input+=prompt;
    bucket.output+=completion;
    input+=prompt;
    output+=completion;
    if(run.status==='completed')completed++;
    const name=run.model_name||'Unknown model';
    modelTokens.set(name,(modelTokens.get(name)||0)+prompt+completion);
  }
  const max=Math.max(1,...buckets.map(bucket=>bucket.input+bucket.output));
  const models=[...modelTokens].sort((a,b)=>b[1]-a[1]);
  const values=[['Recorded runs',recent.length],['Input tokens',input],['Output tokens',output],['Completed runs',completed]];
  return <section className="sw-usage" aria-label="AI usage analytics">
    <div className="sw-panel sw-usage-toolbar">
      <div><h3>Playground usage</h3><p>Based on the latest {runs.length} recorded runs.</p></div>
      <div className="sw-segments" role="group" aria-label="Usage period">
        {ranges.map(([key,label])=><button key={key} type="button" aria-pressed={range===key} onClick={()=>setRange(key)}>{label}</button>)}
      </div>
    </div>
    <div className="sw-stat-grid">{values.map(([label,value])=><div className="sw-panel sw-stat" key={label}>
      <span>{label}</span><strong>{count.format(value)}</strong>
    </div>)}</div>
    {recent.length===0?<p className="sw-panel">No recorded runs in this period.</p>:
      <div className="sw-analysis-grid">
        <section className="sw-panel">
          <h3>Tokens over time</h3>
          <div className="sw-chart-key"><span>Input</span><span>Output</span></div>
          <div className="sw-chart-scroll" tabIndex={0} role="region" aria-label="Token chart">
            <div className="sw-bars" style={{gridTemplateColumns:`repeat(${buckets.length}, minmax(30px, 1fr))`}}>
              {buckets.map(bucket=>{
                const label=(step===24?stampDay:stampHour).format(bucket.time);
                return <div className="sw-bar" key={bucket.time} title={`${label} · Input ${count.format(bucket.input)} · Output ${count.format(bucket.output)}`}>
                  <div className="sw-bar-stack"><i style={{height:`${bucket.output/max*100}%`}}/><i style={{height:`${bucket.input/max*100}%`}}/></div>
                  <small>{label}</small>
                </div>;
              })}
            </div>
          </div>
          <details className="sw-filters"><summary>Token data</summary>
            <div className="sw-table-scroll"><table className="sw-table">
              <thead><tr><th scope="col">Period (IST)</th><th scope="col">Input</th><th scope="col">Output</th></tr></thead>
              <tbody>{buckets.filter(b=>b.input||b.output).map(b=><tr key={b.time}>
                <td>{stampDay.format(b.time)} {step!==24&&stampHour.format(b.time)}</td><td>{count.format(b.input)}</td><td>{count.format(b.output)}</td>
              </tr>)}</tbody>
            </table></div>
          </details>
        </section>
        <section className="sw-panel">
          <h3>Usage by model</h3>
          {models.map(([name,value])=><div className="sw-model-bar" key={name}>
            <div className="sw-meter-label"><span>{name}</span><strong>{count.format(value)}</strong></div>
            <progress aria-label={`${name} recorded tokens`} value={value} max={Math.max(1,models[0][1])}/>
          </div>)}
        </section>
      </div>}
  </section>;
}
