import {readFile,lstat} from 'node:fs/promises';
const feed='/home/patelsastatengo/projects/shiv-os-gaming-v7/jobs/cdx-production-v1/dashboard-v71/feed.json';
export async function gamingWorkerState(id,video){
 try{
  const info=await lstat(feed);
  if(info.isSymbolicLink()||!info.isFile()||info.size>2_000_000||info.uid!==process.getuid()||(info.mode&0o077))return null;
  const data=JSON.parse(await readFile(feed,'utf8'));
  if(data.schema!=='v7-dashboard-feed-v1'||!Array.isArray(data.jobs))return null;
  const job=data.jobs.find(j=>j?.id===id&&j.video_id===video);
  return job?{id:job.id,video_id:job.video_id,state:job.state}:null;
 }catch{return null;}
}
