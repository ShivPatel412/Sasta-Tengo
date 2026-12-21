import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,access} from 'node:fs/promises';
import {sections,dashboardGroups} from '../lib/dashboard.mjs';

test('retired dashboard sections are absent and Gaming Studio uses configured account identities',async()=>{
  const workspace=await readFile(new URL('../app/dashboard/[[...path]]/workspace.jsx',import.meta.url),'utf8');
  const page=await readFile(new URL('../app/dashboard/[[...path]]/page.jsx',import.meta.url),'utf8');
  const funny=await readFile(new URL('../app/dashboard/[[...path]]/funny-reels-studio.jsx',import.meta.url),'utf8');
  assert(!workspace.includes('YouTube Shorts'));
  assert(!workspace.includes('youtube-studio'));
  assert.doesNotMatch(workspace,/['"](?:youtube|workflows|agents|services)['"]/);
  assert.deepEqual(dashboardGroups,[['Workspace',['overview','forms','tasks']],['Portfolio',['projects','experiences']],['Automation',['funny-reels','gaming-v7','jobs','desktop']]]);
  assert.equal(sections.settings.label,'Settings');
  for(const retired of ['youtube','workflows','agents','services','instagram','instagram-studio','photo-posts']) assert.equal(Object.hasOwn(sections,retired),false,retired);
  assert.ok(page.includes('!Object.hasOwn(sections,path[0])'));
  assert.ok(page.includes('notFound()'));
  for(const route of ['../app/api/admin/instagram/[[...path]]/route.js','../app/api/photo-posts/[[...path]]/route.js']) await assert.rejects(access(new URL(route,import.meta.url)),{code:'ENOENT'});
  assert(!funny.includes('>VERIFIED</span>'));
  assert(!funny.includes('>60FPS RENDERED</span>'));
  for(const identity of ['17841467420993171','UCjixoELED6wc8keo98Txa8w','shiv__412__','@its.tango69'])assert(!funny.includes(identity),identity);
});

test('Gaming Studio uses one shared intake without enabling the direct dispatcher',async()=>{
 const source=await readFile(new URL('../app/dashboard/[[...path]]/funny-reels-studio.jsx',import.meta.url),'utf8');
 const api=await readFile(new URL('../app/api/admin/funny-reels/route.js',import.meta.url),'utf8');
 assert.match(source,/Start Processing/);
 assert.doesNotMatch(source,/GamingV7Progress|production:'V7 production'|Intake paused/);
 assert(api.includes('submitGamingVideo(owner.id'));
 assert(!api.includes('submitReelJob('));
});
