import assert from 'node:assert/strict';
import test from 'node:test';
import {getProjectInventory} from '../lib/project-inventory.mjs';
import {discoverRepositories} from '../lib/github-discovery.mjs';

test('portfolio totals count distinct repositories and keep all eligible unlinked projects', async ()=>{
  const run=async sql=>sql.includes('FROM projects')?[
    {github_url:'https://github.com/owner/Published.git/'},
    {github_url:'https://github.com/OWNER/published'},
    {github_url:null}
  ]:[{repository:'OWNER/ready',status:'pending'},{repository:'owner/rejected',status:'rejected'}];
  const inventory=await getProjectInventory({run,repositories:async()=>({
    publicRepos:new Set(['owner/published','owner/ready','owner/new','owner/rejected','owner/fork']),
    repositories:['published','ready','new','rejected'].map(name=>({repository:'owner/'+name}))
  })});
  assert.deepEqual(inventory.metrics,{websiteProjects:3,githubRepos:5,added:1,pending:3,withDraft:1,withoutDraft:2});
  assert.deepEqual(inventory.pending.map(r=>r.draftStatus),['pending',null,'rejected']);
});

test('unavailable GitHub preserves the website total without returning misleading zeros', async ()=>{
  const result=await getProjectInventory({run:async sql=>sql.includes('FROM projects')?[{github_url:null}]:[],repositories:async()=>{throw Error('unavailable');}});
  assert.equal(result.metrics.websiteProjects,1);
  assert.equal(result.metrics.githubRepos,null);
  assert.equal(result.metrics.pending,null);
  assert.ok(result.githubError);
});

test('GitHub inventory counts owned public forks and archives while excluding them from import candidates',async()=>{
  const input=[
    {owner:{login:'owner'},name:'project'},
    {owner:{login:'owner'},name:'archive',archived:true},
    {owner:{login:'owner'},name:'fork',fork:true},
    {owner:{login:'owner'},name:'private',private:true},
    {owner:{login:'someone-else'},name:'foreign'}
  ];
  const batch=await discoverRepositories(new URLSearchParams(),{
    env:{PROJECT_GITHUB_OWNER:'owner'},inventory:true,send:async()=>Response.json(input)
  });
  assert.deepEqual(batch.public_repositories,['owner/project','owner/archive','owner/fork']);
  assert.deepEqual(batch.data.map(row=>row.repository),['owner/project']);
});
