import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ideaChat } from '../lib/idea-chat.mjs';
import { jobFromLink } from '../lib/job-hunter-link.mjs';
import { createLocalJobHunter } from '../lib/job-hunter-local.mjs';
import { JOB_GROUPS, jobsQuery } from '../lib/job-hunter-view.mjs';

test('job summary groups are applied in the storage query before pagination', async () => {
  assert.match(jobsQuery({group:'review',page:2}), /group=review/);
  const local = createLocalJobHunter({run:async (sql,values) => {
    assert.match(sql,/j.status=ANY\(\$1::text\[\]\)/);
    assert.deepEqual(values,[['discovered','scored','draft_ready'],6,6]);
    return [{jobs:[],total:9}];
  }});
  assert.equal((await local.list({page:2,limit:6,statuses:JOB_GROUPS.review})).total,9);
});

test('job links fetch official provider endpoints and use a manual fallback elsewhere', async () => {
  const data = await jobFromLink({url:'https://job-boards.greenhouse.io/company/jobs/123?utm_source=test'},async (url,options) => {
    assert.equal(url,'https://boards-api.greenhouse.io/v1/boards/company/jobs/123');
    assert.equal(options.redirect,'error');
    return Response.json({title:'Engineer',content:'&lt;p&gt;Build tools&lt;/p&gt;',company_name:'Company'});
  });
  assert.equal(data.url,'https://boards.greenhouse.io/company/jobs/123');
  assert.equal(data.description,'Build tools');
  const url='https://example.org/jobs/12';
  const fetcher=()=>assert.fail('Unsupported hosts must never be fetched');
  assert.equal(await jobFromLink({url},fetcher),null);
  assert.equal((await jobFromLink({url,title:'Engineer',description:'Build tools'},fetcher)).source,'manual');
  await assert.rejects(jobFromLink({url:'javascript:alert(1)'},fetcher));
});

test('idea chat validates generated notes and reports missing configuration', async () => {
  const messages = [{role:'user',content:'Build a weekly newsletter'}];
  await assert.rejects(ideaChat(messages,false,{env:{}}),{status:503});
  const env = {OPENAI_API_KEY:'fixture-key',OPENAI_IDEA_MODEL:'fixture-model'};
  const notes = {title:'Weekly newsletter',notes:'Decide on the first issue.'};
  const send = async (url,options) => {
    assert.equal(url,'https://api.openai.com/v1/chat/completions');
    const body=JSON.parse(options.body);
    assert.equal(body.store,false);
    assert.equal(body.response_format.type,'json_object');
    return Response.json({choices:[{message:{content:JSON.stringify(notes)}}]});
  };
  assert.deepEqual(await ideaChat(messages,true,{env,send}),notes);
});

test('location and role match separate columns and combine with score, source and job group', async () => {
  const url = new URL(jobsQuery({location:'  India ',role:' Developer ',source:'rss',match:'moderate',group:'review'}),'https://example.invalid');
  assert.deepEqual(Object.fromEntries(url.searchParams), {page:'1',limit:'6',source:'rss',location:'India',role:'Developer',group:'review',score_min:'60',score_max:'79'});
  const local = createLocalJobHunter({run:async (sql,values) => {
    assert.match(sql,/strpos\(lower\(coalesce\(j\.location,/);
    assert.match(sql,/strpos\(lower\(j\.title\)/);
    assert.match(sql,/s\.score>=\$5 AND s\.score<=\$6/);
    assert.deepEqual(values,['rss',JOB_GROUPS.review,'India','Developer',60,79,6,6]);
    return [{jobs:[],total:8}];
  }});
  assert.equal((await local.list({page:2,limit:6,location:'India',role:'Developer',source:'rss',statuses:JOB_GROUPS.review,sMin:60,sMax:79})).total,8);
});
