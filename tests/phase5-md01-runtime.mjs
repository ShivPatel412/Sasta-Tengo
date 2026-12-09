import assert from 'node:assert/strict';
const base='http://md01-app:3000';let passed=0;
async function call(path,{token='a',method='GET',origin='https://localhost:3443',body}={}){
 return fetch(base+path,{method,headers:{...(token?{cookie:'shiv_admin='+token.repeat(64)}:{}),origin,...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});
}
const paths=['master-kpis','master-search?q=Synthetic','master-activity','master-automation','master-project-overview','master-notifications','backend-health','gaming-status','stats','notifications?view=preferences','categories','session'];
for(const path of paths){
 for(const token of [null,'b','c','d']){const r=await call('/api/admin/'+path,{token});assert.equal(r.status,401,path+' rejects '+token);passed++;}
 const r=await call('/api/admin/'+path);assert.equal(r.status,200,path);assert.match(r.headers.get('cache-control'),/no-store/);
 const text=await r.text();assert(!/synthetic-md01-fixture-only|synthetic-md01-rate-limit-secret/.test(text));passed++;
}
assert.equal((await call('/api/admin/master-project-overview')).headers.get('access-control-allow-origin'),null);passed++;
assert.equal((await call('/api/admin/master-project-overview',{method:'POST',body:{}})).status,405);passed++;
assert.equal((await call('/api/admin/notifications',{method:'POST',body:{action:'preferences',policy:{}}})).status,503);passed++;
assert.equal((await call('/api/admin/projects',{method:'POST',body:{}})).status,503);passed++;
const overview=await (await call('/api/admin/master-project-overview')).json();
assert.equal(overview.published,3);assert.equal(overview.drafts.pending,1);assert.equal(overview.drafts.published,1);assert.equal(overview.drafts.rejected,1);assert.equal(overview.activeDevelopment,null);assert.equal(overview.ideas.count,null);passed++;
assert.equal((await call('/api/admin/master-notifications',{method:'POST',body:{keys:['crm:1']}})).status,503);passed++;
assert.equal((await call('/api/admin/master-notifications',{method:'POST',origin:'https://attacker.invalid',body:{keys:['crm:1']}})).status,403);passed++;
const malicious=await call('/api/admin/master-search?q='+encodeURIComponent("' OR 1=1 --"));
assert.equal(malicious.status,200);assert.deepEqual((await malicious.json()).data,[]);passed++;
const search=await (await call('/api/admin/master-search?q=Synthetic')).json();assert(!JSON.stringify(search).includes('Other owner private task'));passed++;
const ownTasks=await (await call('/api/admin/master-search?q=Owner')).json();assert(!JSON.stringify(ownTasks).includes('Other owner private task'));assert(JSON.stringify(ownTasks).includes('Owner task'));passed++;
const experience=await (await call('/api/admin/master-search?q=engineer')).json();assert(JSON.stringify(experience).includes('Synthetic engineer'));passed++;
const history=await (await call('/api/admin/master-automation?page=2')).json();assert.equal(history.history.page,2);assert.equal(history.history.data.length,5);passed++;
const summary=history.summary;assert.equal(summary.total,15);assert.equal(summary.successRate,66.7);passed++;
const notifications=await (await call('/api/admin/master-notifications')).json();assert.equal(notifications.readStateAvailable,true);assert(notifications.unread>0);passed++;
const login=await call('/api/admin/login',{token:null,method:'POST',body:{email:'owner@md01.invalid',password:'Synthetic-md01-pass'}});
assert.equal(login.status,200);assert.match(login.headers.get('set-cookie'),/HttpOnly/i);assert.match(login.headers.get('set-cookie'),/Secure/i);passed++;
const timings=[],statuses=[];
for(let batch=0;batch<10;batch++)await Promise.all(Array.from({length:6},async()=>{
 const started=performance.now();const r=await call('/api/admin/master-project-overview');await r.arrayBuffer();timings.push(performance.now()-started);statuses.push(r.status);
}));
assert(statuses.every(s=>s===200));passed++;
timings.sort((a,b)=>a-b);
const quantile=q=>Math.round(timings[Math.ceil(q*timings.length)-1]*100)/100;
console.log(JSON.stringify({passed,failed:0,performance:{scope:'isolated synthetic MySQL, 3 projects, 60 reads, concurrency 6',samples:60,p50_ms:quantile(.5),p95_ms:quantile(.95),p99_ms:quantile(.99)}},null,2));
