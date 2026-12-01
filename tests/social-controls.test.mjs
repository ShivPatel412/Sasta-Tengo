import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('the dashboard omits the standalone YouTube page and Gaming Studio uses configured account identities',async()=>{
  const workspace=await readFile(new URL('../app/dashboard/[[...path]]/workspace.jsx',import.meta.url),'utf8');
  const funny=await readFile(new URL('../app/dashboard/[[...path]]/funny-reels-studio.jsx',import.meta.url),'utf8');
  assert(!workspace.includes('YouTube Shorts'));
  assert(!workspace.includes('youtube-studio'));
  assert(!funny.includes('>VERIFIED</span>'));
  assert(!funny.includes('>60FPS RENDERED</span>'));
  for(const identity of ['17841467420993171','UCjixoELED6wc8keo98Txa8w','shiv__412__','@its.tango69'])assert(!funny.includes(identity),identity);
});

test('gaming intake is unavailable until the dispatcher can safely queue',async()=>{
 const source=await readFile(new URL('../app/dashboard/[[...path]]/funny-reels-studio.jsx',import.meta.url),'utf8');
 const api=await readFile(new URL('../app/api/admin/funny-reels/route.js',import.meta.url),'utf8');
 assert(source.includes('Intake paused'));
 assert(!source.includes('Add to queue'));
 assert(api.includes('reelSubmission.parse'));
 assert(!api.includes('submitReelJob('));
});
