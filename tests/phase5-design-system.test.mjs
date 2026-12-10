import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const css=readFileSync(new URL('../app/dashboard/ui/design-system.css',import.meta.url),'utf8');
const jsx=readFileSync(new URL('../app/dashboard/ui/primitives.jsx',import.meta.url),'utf8');
test('design tokens are scoped and support dark theme and reduced motion',()=>{
 assert.match(css,/\.shiv-ui\[data-theme=dark\]/);
 assert.match(css,/prefers-reduced-motion:reduce/);
 assert.match(css,/min-height:44px/);
 assert.match(css,/:focus-visible/);
 assert.doesNotMatch(css,/(^|\n)\s*(html|body|:root)\s*\{/);
});
test('shared components use explicit form labels, semantic tables and accessible states',()=>{
 for(const name of ['DesignSurface','Card','Button','Status','Field','Table','State','Grid'])assert.match(jsx,new RegExp('export function '+name+'\\('));
 assert.match(jsx,/htmlFor=\{id\}/);assert.match(jsx,/aria-describedby/);
 assert.match(jsx,/scope="col"/);assert.match(jsx,/aria-busy/);
 assert.doesNotMatch(jsx,/dangerouslySetInnerHTML/);
});
