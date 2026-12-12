import test from 'node:test';
import assert from 'node:assert/strict';
import {dayKey,shiftDay,weekOf,greetingAt,monthOf} from '../app/dashboard/[[...path]]/shiv-day.mjs';

test('Today uses Kolkata midnight and Monday weeks across year boundaries',()=>{
  assert.equal(dayKey(new Date('2026-12-31T18:30:00Z')),'2027-01-01');
  assert.deepEqual(weekOf('2027-01-01'),[
    '2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03'
  ]);
  assert.equal(shiftDay('2027-01-01',-7),'2026-12-25');
  assert.equal(greetingAt(new Date('2027-01-01T12:00:00Z')),'Good evening');
});

test('Calendar derives inclusive month bounds across leap days and year changes',()=>{
  assert.deepEqual(monthOf('2028-02-29'),['2028-02-01','2028-02-29']);
  assert.deepEqual(monthOf('2027-01-31',-1),['2026-12-01','2026-12-31']);
  assert.deepEqual(monthOf('2027-01-31',1),['2027-02-01','2027-02-28']);
});
