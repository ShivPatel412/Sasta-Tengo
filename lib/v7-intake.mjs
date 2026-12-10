import {z} from 'zod';
import {query,HttpError} from './db.mjs';
import {affectedCount,dialectSql,isPg} from './dialect-sql.mjs';

const schema=z.object({request_id:z.uuid(),youtube_url:z.string().max(500),rights_confirmed:z.literal(true)}).strict();
export function v7Source(input) {
  const data=schema.parse(input);
  let url;
  try{url=new URL(data.youtube_url.trim());}catch{throw new HttpError(422,'Enter a valid HTTPS YouTube video link.');}
  if(url.protocol!=='https:'||url.username||url.password||url.port)throw new HttpError(422,'Enter a valid HTTPS YouTube video link.');
  const parts=url.pathname.replace(/^\/|\/$/g,'').split('/');
  let id='';
  if(url.hostname==='youtu.be'&&parts.length===1)id=parts[0];
  if(['youtube.com','www.youtube.com','m.youtube.com'].includes(url.hostname)){
    if(url.pathname==='/watch'&&url.searchParams.getAll('v').length===1)id=url.searchParams.get('v');
    if(parts.length===2&&['live','shorts'].includes(parts[0]))id=parts[1];
  }
  if(!/^[A-Za-z0-9_-]{11}$/.test(id))throw new HttpError(422,'Enter a valid HTTPS YouTube video link.');
  return {...data,video_id:id,source_url:'https://www.youtube.com/watch?v='+id};
}
export async function saveV7Intake(owner,input,{run=query}={}){
  const pg=isPg();
  const data=v7Source(input);
  const result=await run(dialectSql("INSERT IGNORE INTO next_v7_source_requests (request_id,owner_id,video_id,source_url,rights_confirmed,state,created_at) VALUES (?,?,?,?,1,'WAITING_ANALYSIS_AUTHORIZATION',UTC_TIMESTAMP())", "INSERT INTO next_v7_source_requests (request_id,owner_id,video_id,source_url,rights_confirmed,state,created_at) VALUES ($1,$2,$3,$4,true,'WAITING_ANALYSIS_AUTHORIZATION',CURRENT_TIMESTAMP) ON CONFLICT DO NOTHING RETURNING request_id"),
    [data.request_id,owner,data.video_id,data.source_url]);
  if(!affectedCount(result,pg)){
    const rows=await run(dialectSql('SELECT request_id,video_id,state FROM next_v7_source_requests WHERE owner_id=? AND (request_id=? OR video_id=?)', 'SELECT request_id,video_id,state FROM next_v7_source_requests WHERE owner_id=$1 AND (request_id=$2 OR video_id=$3)'),[owner,data.request_id,data.video_id]);
    if(rows.some(row=>row.request_id===data.request_id&&row.video_id!==data.video_id))throw new HttpError(409,'This request ID belongs to another source.');
    const previous=rows.find(row=>row.video_id===data.video_id);
    if(!previous)throw new HttpError(409,'This request ID is already in use.');
    return {request_id:previous.request_id,video_id:previous.video_id,state:previous.state,duplicate:true,automatic_processing:false,public_release_enabled:false};
  }
  return {request_id:data.request_id,video_id:data.video_id,state:'WAITING_ANALYSIS_AUTHORIZATION',duplicate:false,automatic_processing:false,public_release_enabled:false};
}
export async function v7Requests(owner,{run=query}={}){
  return run(dialectSql('SELECT request_id,video_id,source_url,state,created_at FROM next_v7_source_requests WHERE owner_id=? ORDER BY created_at DESC LIMIT 30', 'SELECT request_id,video_id,source_url,state,created_at FROM next_v7_source_requests WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 30'),[owner]);
}
