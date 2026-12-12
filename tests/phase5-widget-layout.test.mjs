import test from 'node:test';import assert from 'node:assert/strict';
import {normalizeWidgetLayout,moveWidget,overviewWidgets,widgetPresets,reorderWidget} from '../lib/master-widget-layout.mjs';
test('layout only accepts ten known widgets and bounded density',()=>{
 const layout=normalizeWidgetLayout({order:['projects','projects','<script>'],hidden:['ideas','evil'],density:'evil'});
 assert.equal(layout.order.length,10);assert.equal(layout.order[0],'projects');assert.deepEqual(layout.hidden,['ideas']);assert.equal(layout.density,'comfortable');
 assert.equal(overviewWidgets.length,10);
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
 assert.deepEqual(next.order.slice(0,3),['automation','gaming','health']);
 assert.deepEqual(next.hidden,layout.hidden);
 assert.deepEqual(next.sizes,layout.sizes);
 assert.deepEqual(reorderWidget(layout,'unknown','gaming'),layout);
});
