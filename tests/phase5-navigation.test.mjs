import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {activeMasterRoute,moduleNavigation} from '../lib/master-module-registry.mjs';
const nav=readFileSync(new URL('../app/dashboard/[[...path]]/master-navigation.jsx',import.meta.url),'utf8');
const shell=readFileSync(new URL('../app/dashboard/[[...path]]/workspace.jsx',import.meta.url),'utf8');
test('active route retains project and CRM aliases',()=>{
 for(const route of ['approvals','types'])assert.equal(activeMasterRoute(route),'projects');
 for(const route of ['crm','contacts','appointments'])assert.equal(activeMasterRoute(route),'forms');
 assert.equal(activeMasterRoute('gaming-v7'),'gaming-v7');
});
test('all groups activate all seventeen modules cleanly without planned placeholders',()=>{
 const modules=moduleNavigation().flatMap(g=>g.modules);
 assert.equal(modules.filter(m=>m.href).length,17);
 assert.equal(modules.filter(m=>!m.href).length,0);
 assert.match(nav,/module\.href\?<Link/);
 assert.match(nav,/aria-disabled="true"/);
 assert.match(nav,/aria-expanded=\{open\}/);
 assert.match(nav,/hidden=\{!open\}/);
 assert.match(shell,/master\?<MasterNavigation/);
 assert.match(shell,/getClientRects\(\).length>0/);
});
