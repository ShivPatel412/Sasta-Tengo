import assert from 'node:assert/strict';
let checks=0;
async function request(path,status,{mode='write',auth=true,origin='https://localhost:3443',method='GET',data}={}){
 const response=await fetch('http://md02-'+mode+':3000/api/admin/'+path,{
  method,headers:{origin,...(auth?{cookie:'shiv_admin='+'a'.repeat(64)}:{}),...(data?{'content-type':'application/json'}:{})},
  ...(data?{body:JSON.stringify(data)}:{}),signal:AbortSignal.timeout(10000)
 });
 assert.equal(response.status,status,path);checks++;
 return response.json();
}
for(const path of ['forms','crm','crm/overview','crm/contacts/1','contacts/1','appointments/1'])await request(path,401,{auth:false});
const original=await request('forms',200);
assert.equal(original.count,4);
assert.equal(new Set(original.data.map(r=>r.resource+':'+r.id)).size,4);
checks+=2;
assert.deepEqual(new Set(original.data.map(r=>r.submission_kind)),new Set(['contact','landing','project','booking']));checks++;
const day=await request('forms?from=2026-12-09&to=2026-12-09',200);assert.equal(day.count,2);checks++;
const booking=await request('forms?kind=booking',200);assert.equal(booking.data[0].resource,'appointments');checks++;
await request('forms?from=2026-02-30',422);
assert.equal((await request('forms?search='+encodeURIComponent("' OR 1=1 --"),200)).count,0);checks++;
const overview=await request('crm/overview',200);
assert.equal(Number(overview.counts.contacts),2);assert.equal(Number(overview.counts.upcoming),1);assert.equal(Number(overview.counts.submissions),4);checks+=3;
await request('crm/contacts/1',200);
await request('crm/contacts/0',404);
const profile={name:'Test contact',email:'fixture@md02.invalid',phone:''};
await request('crm/contacts',401,{auth:false,method:'POST',data:profile});
await request('crm/contacts',403,{origin:'https://unrelated.invalid',method:'POST',data:profile});
await request('crm/contacts',503,{mode:'review',method:'POST',data:profile});
await request('crm/contacts',422,{method:'POST',data:{...profile,phone:'bad'}});
await request('crm/contacts',409,{method:'POST',data:profile});
const created=await request('crm/contacts',200,{method:'POST',data:{...profile,confirmDuplicate:true}});
const updated=await request('crm/contacts/'+created.id,200,{method:'PUT',data:{...profile,name:'Updated fixture',email:'edited@md02.invalid',phone:'555-010-1234',confirmDuplicate:true}});
assert.equal(updated.id,created.id);checks++;
const related=await request('crm/contacts/'+created.id,200);
assert.equal(related.originalSubmission,false);
assert(related.submissions.some(r=>String(r.id)==='1'));
assert(related.appointments.some(r=>String(r.id)==='1'));
checks+=3;
assert.equal((await request('forms',200)).count,4);checks++;
assert.equal((await request('contacts/'+created.id,200)).data[0].name,'Updated fixture');checks++;
await request('crm/contacts/1',200,{method:'PATCH',data:{lead_status:'qualified'}});
assert.equal((await request('forms?stage=qualified',200)).count,1);checks++;
assert.equal((await request('contacts/1',200)).data[0].message,'Original answer');checks++;
const privateResponse=await fetch('http://md02-write:3000/api/admin/crm/overview',{headers:{cookie:'shiv_admin='+'a'.repeat(64)}});
assert.match(privateResponse.headers.get('cache-control'),/private.*no-store/);checks++;
console.log(checks+' API assertions passed');
