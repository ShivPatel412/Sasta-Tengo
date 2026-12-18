import test from 'node:test';
import assert from 'node:assert/strict';
import {identifier,normalize,canonical,digest,orderTables} from '../scripts/postgresql/transfer-mysql.mjs';
test('strict identifiers and bigint range',()=>{assert.equal(identifier('order'),'"order"');assert.throws(()=>identifier('x;DROP'));assert.equal(normalize('9223372036854775807','bigint'),'9223372036854775807');assert.throws(()=>normalize('9223372036854775808','bigint'));});
test('boolean and decimal normalization',()=>{assert.equal(normalize('0','boolean'),false);assert.equal(normalize(1,'boolean'),true);assert.throws(()=>normalize(2,'boolean'));assert.equal(normalize('-0.1200','numeric'),'-0.12');});
test('UTC and exact JSON text',()=>{assert.equal(normalize('2026-12-10 10:30:00','timestamp with time zone'),'2026-12-10T10:30:00.000Z');assert.throws(()=>normalize('2026-12-10 10:30:00.123456+00','timestamp with time zone'));assert.equal(normalize('{"n":9223372036854775807}','jsonb'),'{"n":9223372036854775807}');});
test('canonical digest is order-independent but preserves duplicates',()=>{assert.equal(digest([{a:1,b:2},{a:3}]),digest([{a:3},{b:2,a:1}]));assert.notEqual(digest([{a:1}]),digest([{a:1},{a:1}]));});
test('foreign key dependency order and cycle rejection',()=>{assert.deepEqual(orderTables(['appointments','services'],[['appointments','services']]),['services','appointments']);assert.throws(()=>orderTables(['a','b'],[['a','b'],['b','a']]));});
