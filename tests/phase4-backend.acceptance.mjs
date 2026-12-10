// Prepared HTTP/SQL smoke coverage. Invoke only through the guarded isolated runner.
import assert from 'node:assert/strict';
import {database} from './lib/db.mjs';
const db=database(),base='http://127.0.0.1:3000';
let cookie,passed=0;
async function request(path,status,{method='GET',data,auth=false}={}){
 const response=await fetch(base+path,{method,headers:{origin:base,...(data?{'content-type':'application/json'}:{}),...(auth?{cookie}:{})},...(data?{body:JSON.stringify(data)}:{}),redirect:'manual',signal:AbortSignal.timeout(15000)});
 assert.equal(response.status,status,path);passed++;return response;
}
try{
 assert.match(process.env.DB_NAME||'',/^phase4_/);
 assert.notEqual(process.env.DB_HOST,'shiv-master-mysql');
 assert.equal(process.env.MAIL_DELIVERY_ENABLED,'0');
 const [[empty]]=await db.query('SELECT (SELECT COUNT(*) FROM projects)+(SELECT COUNT(*) FROM contacts)+(SELECT COUNT(*) FROM appointments) n');
 assert.equal(Number(empty.n),0,'Use a fresh synthetic schema, never existing staging records');
 const [[owner]]=await db.query('SELECT email FROM users WHERE id=1');
 assert.equal(owner.email,'phase4-admin@example.invalid');
 await request('/api/admin/notifications',401);
 const login=await request('/api/admin/login',200,{method:'POST',data:{email:owner.email,password:process.env.PHASE4_SYNTHETIC_PASSWORD}});
 cookie=login.headers.get('set-cookie')?.split(';')[0];assert(cookie);
 for(const path of ['/api/admin/automation-executions','/api/admin/automation-executions?view=health','/api/admin/notifications','/api/admin/notifications?view=preferences'])
  assert.equal(typeof await (await request(path,200,{auth:true})).json(),'object');
 const preview=await (await request('/api/admin/notifications',200,{method:'POST',auth:true,data:{action:'preview'}})).json();
 assert.equal(preview.sent,false);assert.equal(preview.dry_run,true);
 const crossSite=await fetch(base+'/api/admin/notifications',{method:'POST',headers:{cookie,origin:'https://attacker.invalid','content-type':'application/json'},body:JSON.stringify({action:'preview'})});
 assert.equal(crossSite.status,403);passed++;
 await request('/api/admin/types',200,{method:'POST',auth:true,data:{name:'Phase4 synthetic'}});
 const project={title:'Phase4 synthetic project',description:'Synthetic independent acceptance fixture',category:'Phase4 synthetic',is_featured:false,order:1,gallery:[],technologies:['JavaScript'],github_url:'https://github.com/ShivPatel412/synthetic',live_url:null,poster:null,image:null};
 await request('/api/admin/projects',200,{method:'POST',auth:true,data:project});
 const projects=await (await request('/api/v1/projects',200)).json();
 assert.equal(projects.length,1);assert.equal(projects[0].title,project.title);
 await request('/api/admin/projects/'+projects[0].id,200,{method:'PUT',auth:true,data:{...project,title:'Phase4 edited synthetic'}});
 assert.equal((await (await request('/api/v1/projects/'+projects[0].id,200)).json()).title,'Phase4 edited synthetic');
 await request('/api/v1/contacts',201,{method:'POST',data:{name:'Synthetic contact',email:'fixture@example.invalid',subject:'Synthetic request',message:'Synthetic acceptance only'}});
 const [[counts]]=await db.query('SELECT (SELECT COUNT(*) FROM contacts) contacts,(SELECT COUNT(*) FROM next_mail_outbox WHERE sent_at IS NULL) queued');
 assert.equal(Number(counts.contacts),1);assert.equal(Number(counts.queued),1);
 await request('/api/admin/projects/'+projects[0].id,200,{method:'DELETE',auth:true});
 await request('/api/admin/logout',200,{method:'POST',auth:true,data:{}});
 await request('/api/admin/notifications',401,{auth:true});
 console.log('Prepared isolated HTTP/SQL checks completed: '+passed);
}finally{await db.end();}
