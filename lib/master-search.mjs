import {masterModules} from './master-module-registry.mjs';
export function searchModules(input=''){
 const q=String(input).trim().toLowerCase().slice(0,100);
 return masterModules.filter(m=>m.href&&(!q||[m.label,m.group,m.route].some(v=>v.toLowerCase().includes(q)))).map(m=>({id:m.id,label:m.label,kind:'Module',href:m.href}));
}
export async function searchRecords(owner,input,run){
 const q=String(input).trim().slice(0,100);
 if(q.length<2)return [];
 // Escape wildcard characters so queries are literal substrings.
 const pattern='%'+q.replace(/[!%_]/g,c=>'!'+c)+'%';
 const sources=[
  ['Project','projects','SELECT id,title FROM projects WHERE title LIKE ? ESCAPE \'!\' ORDER BY id DESC LIMIT 6',[pattern]],
  ['Experience','experiences','SELECT id,title FROM experience WHERE title LIKE ? ESCAPE \'!\' OR company LIKE ? ESCAPE \'!\' ORDER BY id DESC LIMIT 6',[pattern,pattern]],
  ['Task','tasks','SELECT id,title FROM next_workspace_tasks WHERE owner_id=? AND (title LIKE ? ESCAPE \'!\' OR project_name LIKE ? ESCAPE \'!\') ORDER BY id DESC LIMIT 6',[owner,pattern,pattern]]
 ];
 const results=[];
 for(const [kind,route,sql,params] of sources){
  const rows=await run(sql,params);
  for(const row of rows){const id=String(row.id);if(!/^[1-9][0-9]{0,19}$/.test(id))continue;results.push({id:route+':'+id,label:String(row.title||'Untitled').slice(0,250),kind,href:'/dashboard/'+route+(route==='tasks'?'':'/'+id)});}
 }
 return results;
}
