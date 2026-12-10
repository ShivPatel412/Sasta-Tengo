import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('prepared deployment keeps mail/publication off and private DB networking',async()=>{
 const text=await readFile(new URL('../deployment/phase4/compose.example.yaml',import.meta.url),'utf8');
 assert.match(text,/MAIL_DELIVERY_ENABLED: "0"/);assert.match(text,/MIGRATION_READ_ONLY: "1"/);
 assert.match(text,/PROJECT_AUTOMATION_AUTO_PUBLISH: "0"/);assert(!/3306:3306/.test(text));
 assert.match(text,/create_host_path: false/);
});
