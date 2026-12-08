import {publicProjectMediaFilename} from './local-media-storage.mjs';
const origins=new Set(['https://shivpatel.in','https://studio.shivpatel.in']);
function filename(value){
 if(typeof value!=='string')return null;
 if(value.startsWith('/api/'))return publicProjectMediaFilename(value);
 try{const url=new URL(value);return origins.has(url.origin)&&!url.search&&!url.hash?publicProjectMediaFilename(url.pathname):null;}catch{return null;}
}
export function buildMediaUsage({projects=[],experience=[],drafts=[]}={}){
 const index=new Map();
 let complete=true;
 function add(value,kind,id,field){
  const name=filename(value);if(!name)return;
  const refs=index.get(name)||[];
  if(!refs.some(r=>r.kind===kind&&r.id===String(id)&&r.field===field))refs.push({kind,id:String(id),field});
  index.set(name,refs);
 }
 function parse(value){if(typeof value!=='string')return value;try{return JSON.parse(value);}catch{complete=false;return null;}}
 function project(row,kind,id){
  if(!row||typeof row!=='object'||Array.isArray(row)){complete=false;return;}
  add(row.image,kind,id,'image');add(row.poster,kind,id,'poster');
  const gallery=parse(row.gallery);
  if(gallery!=null&&!Array.isArray(gallery))complete=false;
  if(Array.isArray(gallery))for(const value of gallery)add(value,kind,id,'gallery');
 }
 for(const row of projects)project(row,'project',row.id);
 for(const row of experience)add(row.logo,'experience',row.id,'logo');
 for(const row of drafts)project(parse(row.payload),'draft',row.id);
 return {index,complete};
}
export async function loadMediaUsage(run){
 const [projects,experience,drafts]=await Promise.all([
  run('SELECT id,image,poster,gallery FROM projects ORDER BY id LIMIT 10001'),
  run('SELECT id,logo FROM experience ORDER BY id LIMIT 10001'),
  run("SELECT id,payload FROM project_automation_drafts WHERE status IN ('new','pending') ORDER BY id LIMIT 10001")
 ]);
 const result=buildMediaUsage({projects,experience,drafts});
 return {...result,complete:result.complete&&[projects,experience,drafts].every(r=>r.length<=10000)};
}
export function annotateMedia(row,usage){
 const references=usage.index.get(row.filename)||[];
 return {...row,references,usageStatus:references.some(r=>r.kind!=='draft')?'used':references.length?'draft':usage.complete?'potentially-unused':'unknown'};
}
