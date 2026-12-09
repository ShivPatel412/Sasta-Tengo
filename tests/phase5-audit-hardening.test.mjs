import test from 'node:test';
import assert from 'node:assert/strict';
import {extractPdfTextFromBuffer,MAX_UPLOAD_BYTES} from '../lib/knowledge-text.mjs';
import {addTaskDependency} from '../lib/md03-tasks.mjs';
import {probeRuntime} from '../lib/md12-models.mjs';

test('PDF extraction refuses oversized input and leaves encrypted bytes unindexed',()=>{
 assert.equal(extractPdfTextFromBuffer(Buffer.alloc(MAX_UPLOAD_BYTES+1)).status,'unsupported');
 const encrypted=Buffer.from('%PDF-1.4\n/Encrypt 5 0 R\nBT (Hidden) Tj ET');
 assert.equal(extractPdfTextFromBuffer(encrypted).status,'stored_unindexed');
 assert.equal(extractPdfTextFromBuffer(encrypted).text,'');
});
test('dependency mutations take the owner graph lock before reading edges',async()=>{
 const calls=[];
 await addTaskDependency('1','2',{depends_on_task_id:'3'},work=>work({execute:async sql=>{
  calls.push(sql);return sql.includes('id IN')?[[{id:2},{id:3}]]:[[]];
 }}));
 assert.match(calls[0],/FROM users WHERE id = \? FOR UPDATE/);
 assert.match(calls[2],/next_task_dependencies/);
});
test('runtime probe pins localhost and forbids redirects',async()=>{
 const row={id:1,allowlisted:1,endpoint_url:'http://localhost:11434',provider_type:'ollama'};
 await probeRuntime(1,'1',{run:async()=>[row],fetchImpl:async(url,options)=>{
  assert.match(url,/^http:\/\/127\.0\.0\.1:11434\//);
  assert.equal(options.redirect,'error');return Response.json({models:[]});
 }});
});
