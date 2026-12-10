import test from 'node:test';
import assert from 'node:assert/strict';
import {discoverRepositories} from '../lib/github-discovery.mjs';
test('discovery excludes foreign/private/fork/archive repositories and pins owner origin',async()=>{
 const row={name:'synthetic',owner:{login:'ShivPatel412'},default_branch:'main'};
 const result=await discoverRepositories(new URLSearchParams(),{env:{PROJECT_GITHUB_OWNER:'ShivPatel412'},send:async(url,opts)=>{
  assert.equal(url.origin,'https://api.github.com');assert.equal(opts.redirect,'error');
  return Response.json([row,{...row,private:true},{...row,fork:true},{...row,archived:true},{...row,owner:{login:'other'}}]);
 }});
 assert.equal(result.data.length,1);assert.equal(result.manual_approval_required,true);
});
test('missing owner fails before network',async()=>{await assert.rejects(discoverRepositories(new URLSearchParams(),{env:{},send:()=>assert.fail()}),{status:503});});
