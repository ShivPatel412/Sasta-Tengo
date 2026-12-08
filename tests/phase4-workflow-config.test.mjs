import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('prepared workflow separates public/backend origins and disables publication',async()=>{
 const w=JSON.parse(await readFile(new URL('../control-room/github-automation/workflow.json',import.meta.url)));
 const code=w.nodes.find(n=>n.name==='Configuration').parameters.jsCode;
 assert.equal(w.active,false);
 assert.match(code,/publicOrigin: 'https:\/\/shivpatel.in'/);
 assert.match(code,/automationOrigin: 'https:\/\/studio.shivpatel.in'/);
 assert.match(code,/autoPublish: false/);
});
