const processing=new Set(['RUNNING','CHECKPOINTED','RETRYING']);
const waiting=new Set(['QUEUED','PAUSED','CONFIRMATION_PENDING']);
const priority=['RUNNING','CHECKPOINTED','RETRYING','HOLD','PAUSED'];

export function queueView(jobs,online) {
  const unresolved=priority.flatMap(state=>jobs.filter(job=>job.state===state)).concat(
    jobs.filter(job=>(job.state==='FAILED'&&job.actions.includes('retry'))||
      (job.state==='QUEUED'&&job.started))
  );
  // The owner feed returns newest submissions first.
  let position=0;
  const upcoming=jobs.filter(job=>waiting.has(job.state)).reverse().map(job=>({
    job,position:job.state==='QUEUED'?++position:null
  }));
  const startAvailable=online&&!jobs.some(job=>processing.has(job.state)||
    ['QUEUED','CONFIRMATION_PENDING'].includes(job.state));
  return {unresolved,upcoming,startAvailable,kpis:[
    ['Processing',jobs.filter(job=>processing.has(job.state)).length],
    ['On Hold',jobs.filter(job=>job.state==='HOLD').length],
    ['Queued',position],
    ['Paused',jobs.filter(job=>job.state==='PAUSED').length]
  ]};
}

export function stageCount(job) {
  const states=Object.values(job.stages).filter(state=>state!=='DISABLED');
  return {done:states.filter(state=>['COMPLETED','SKIPPED','RESOLVED_FALLBACK'].includes(state)).length,total:states.length};
}
