import test from 'node:test';import assert from 'node:assert/strict';
import {masterProjectOverview,ideaOverview} from '../lib/master-project-overview.mjs';
test('project aggregates distinguish zero, unavailable and unsupported lifecycle',async()=>{
 const empty=await masterProjectOverview(async sql=>sql.includes('COUNT(*) total FROM projects')?[{total:0}]:[]);
 assert.equal(empty.published,0);assert.equal(empty.drafts.pending,0);assert.equal(empty.activeDevelopment,null);
 const missing=await masterProjectOverview(async()=>{throw Error('missing')});assert.equal(missing.published,null);assert.equal(missing.drafts,null);
 assert.equal(ideaOverview.count,null);assert.equal(ideaOverview.privateAccessAssumed,false);
});
test('manual approval states stay separate and recent queries are bounded',async()=>{
 const data=await masterProjectOverview(async sql=>sql.includes('GROUP BY status')?[{status:'new',total:2},{status:'pending',total:3},{status:'published',total:1},{status:'rejected',total:4}]:sql.includes('LIMIT 5')?[{id:1,title:'<script>alert(1)</script>',category:'Synthetic',updated_at:'2026-12-09'}]:[]);
 assert.equal(data.drafts.pending,3);assert.equal(data.drafts.new,2);assert.equal(data.recent[0].title,'<script>alert(1)</script>');
});
