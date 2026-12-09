import test from 'node:test';
import assert from 'node:assert/strict';
import {masterModules,moduleNavigation} from '../lib/master-module-registry.mjs';
import {sections} from '../lib/dashboard.mjs';
test('all seventeen modules have unique stable identities and group membership',()=>{
 assert.equal(masterModules.length,17);
 assert.equal(new Set(masterModules.map(m=>m.id)).size,17);
 assert.equal(new Set(masterModules.map(m=>m.route)).size,17);
 assert.equal(moduleNavigation().flatMap(g=>g.modules).length,17);
 assert.ok(masterModules.every(m=>m.access==='owner'));
});
test('existing navigation resolves legacy routes while planned modules are not clickable',()=>{
 for(const m of masterModules){
  if(m.state==='existing'){assert.ok(Object.hasOwn(sections,m.route));assert.ok(m.href.startsWith('/dashboard'));}
  else{assert.equal(m.href,null);assert.equal(Object.hasOwn(sections,m.route),false);}
 }
 assert.equal(masterModules.find(m=>m.id==='MD-10').label,'Idea Vault');
});
