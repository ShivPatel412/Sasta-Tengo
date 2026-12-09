import test from 'node:test';import assert from 'node:assert/strict';
import {validTheme,resolvedTheme,themeBootstrap} from '../lib/master-theme.mjs';
test('themes whitelist local values and follow system preference',()=>{
 assert.equal(validTheme('<script>'),'system');assert.equal(resolvedTheme('system',true),'dark');assert.equal(resolvedTheme('light',true),'light');assert.equal(resolvedTheme('dark',false),'dark');
 assert(!themeBootstrap.includes('eval('));
});
