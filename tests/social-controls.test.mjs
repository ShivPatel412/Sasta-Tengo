import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('retired dashboard sections redirect and Gaming Studio uses configured account identities',async()=>{
  const workspace=await readFile(new URL('../app/dashboard/[[...path]]/workspace.jsx',import.meta.url),'utf8');
  const page=await readFile(new URL('../app/dashboard/[[...path]]/page.jsx',import.meta.url),'utf8');
  const funny=await readFile(new URL('../app/dashboard/[[...path]]/funny-reels-studio.jsx',import.meta.url),'utf8');
  assert(!workspace.includes('YouTube Shorts'));
  assert(!workspace.includes('youtube-studio'));
  assert.doesNotMatch(workspace,/['"](?:youtube|workflows|agents|services)['"]/);
  assert.match(page,/\['youtube','workflows','agents','services'\]\.includes\(path\[0\]\)\) redirect\('\/dashboard'\)/);
  assert(!funny.includes('>VERIFIED</span>'));
  assert(!funny.includes('>60FPS RENDERED</span>'));
  for(const identity of ['17841467420993171','UCjixoELED6wc8keo98Txa8w','shiv__412__','@its.tango69'])assert(!funny.includes(identity),identity);
});

test('Gaming Studio uses one shared intake without enabling the direct dispatcher',async()=>{
 const source=await readFile(new URL('../app/dashboard/[[...path]]/funny-reels-studio.jsx',import.meta.url),'utf8');
 const api=await readFile(new URL('../app/api/admin/funny-reels/route.js',import.meta.url),'utf8');
 assert.match(source,/section==='dashboard' && <>\s*<GamingVideoIntake /);
 assert.doesNotMatch(source,/GamingV7Progress|production:'V7 production'|Intake paused/);
 assert(api.includes('submitGamingVideo(owner.id'));
 assert(!api.includes('submitReelJob('));
});
