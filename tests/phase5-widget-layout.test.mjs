import test from 'node:test';import assert from 'node:assert/strict';
import {normalizeWidgetLayout,moveWidget,overviewWidgets,widgetPresets,reorderWidget} from '../lib/master-widget-layout.mjs';
test('layout only accepts available widgets and drops saved Automation preferences',()=>{
 const layout=normalizeWidgetLayout({order:['automation','projects','projects','<script>'],hidden:['ideas','automation','evil'],sizes:{automation:'wide'},density:'evil'});
 assert.equal(layout.order.length,overviewWidgets.length);assert.equal(layout.order[0],'projects');assert.deepEqual(layout.hidden,['ideas']);assert.equal(layout.density,'comfortable');
 assert.ok(!layout.order.includes('automation'));assert.ok(!Object.hasOwn(layout.sizes,'automation'));
});
test('keyboard reorder respects boundaries and round trips browser JSON',()=>{
 const initial=normalizeWidgetLayout(null);const next=moveWidget(initial,'health',-1);
 assert.equal(next.order[0],'health');assert.equal(initial.order[0],'kpis');
 assert.deepEqual(normalizeWidgetLayout(JSON.parse(JSON.stringify(next))),next);
});

test('legacy preferences retain order and visibility when sizes are added',()=>{
 const old={order:['gaming'],hidden:['activity'],density:'compact'};
 const next=normalizeWidgetLayout(old);
 assert.equal(next.order[0],'gaming');
 assert.deepEqual(next.hidden,['activity']);
 assert.equal(next.sizes.kpis,'wide');
 assert.equal(next.sizes.gaming,'standard');
 assert.deepEqual(normalizeWidgetLayout({sizes:{...next.sizes,ideas:'invalid'}}).sizes,next.sizes);
});
test('drag reorder moves a widget to the target without changing other preferences',()=>{
 const layout=normalizeWidgetLayout(widgetPresets.Operations);
 const next=reorderWidget(layout,'health','gaming');
 assert.deepEqual(next.order.slice(0,3),['gaming','health','notifications']);
 assert.deepEqual(next.hidden,layout.hidden);
 assert.deepEqual(next.sizes,layout.sizes);
 assert.deepEqual(reorderWidget(layout,'unknown','gaming'),layout);
});
