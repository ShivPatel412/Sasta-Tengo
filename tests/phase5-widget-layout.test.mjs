import test from 'node:test';import assert from 'node:assert/strict';
import {normalizeWidgetLayout,moveWidget,overviewWidgets} from '../lib/master-widget-layout.mjs';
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
