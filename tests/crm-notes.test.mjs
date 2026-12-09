import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createNoteSchema,
  updateNoteSchema,
  createCrmNote,
  updateCrmNote,
  getEntityTimeline
} from '../lib/crm-notes.mjs';
import { rateLimitBudget } from '../lib/rate-limit.mjs';

const leadId = '12345678-1234-4234-8234-123456789012';

test('CRM note schemas reject empty body and invalid entity types', () => {
  assert.equal(createNoteSchema.safeParse({ entity_type: 'lead', entity_id: leadId, body: '  ' }).success, false);
  assert.equal(createNoteSchema.safeParse({ entity_type: 'users', entity_id: '1', body: 'hi' }).success, false);
  assert.equal(createNoteSchema.safeParse({ entity_type: 'contact', entity_id: '12', body: 'Call follow-up' }).success, true);
  assert.equal(updateNoteSchema.safeParse({ body: 'Updated', version: 0 }).success, false);
});

test('Note creation verifies target entity and returns author attribution', async () => {
  const runMissing = async () => [];
  await assert.rejects(
    createCrmNote({ entity_type: 'contact', entity_id: '99', body: 'Private' }, { id: 1, name: 'Shiv' }, { run: runMissing, atomic: w => w({}) }),
    /Contact not found/
  );

  const runOk = async sql => sql.startsWith('SELECT') ? [{ id: 12 }] : { insertId: 55 };
  const created = await createCrmNote(
    { entity_type: 'contact', entity_id: '12', body: 'Private note' },
    { id: 1, name: 'Shiv' },
    { run: runOk, atomic: w => w({}) }
  );
  assert.equal(created.id, '55');
  assert.equal(created.author_name, 'Shiv');
  assert.equal(created.version, 1);
});

test('Note update enforces optimistic version checks', async () => {
  const runStale = async () => [{ id: 5, entity_type: 'lead', entity_id: leadId, author_id: 1, version: 3 }];
  await assert.rejects(
    updateCrmNote('5', { body: 'Edited', version: 2 }, { id: 1 }, { run: runStale, atomic: w => w({}) }),
    /Note changed/
  );
});

test('Timeline separates editable notes from immutable system events and filters accurately', async () => {
  const run = async sql => {
    if (sql.includes('FROM next_crm_notes')) {
      return [{
        id: 10,
        entity_type: 'lead',
        entity_id: leadId,
        author_id: 1,
        author_name: 'Shiv',
        body: 'Internal pricing note',
        version: 2,
        created_at: '2026-12-09 10:00:00',
        updated_at: '2026-12-09 10:05:00'
      }];
    }
    if (sql.includes('FROM next_crm_activity')) {
      return [
        {
          id: 20,
          actor_id: 1,
          actor_name: 'Shiv',
          event_type: 'stage_changed',
          previous_value: JSON.stringify({ stage: 'new' }),
          new_value: JSON.stringify({ stage: 'qualified' }),
          created_at: '2026-12-09 10:10:00'
        },
        {
          id: 21,
          actor_id: 1,
          actor_name: 'Shiv',
          event_type: 'contact_changed',
          previous_value: JSON.stringify({ contact_id: null }),
          new_value: JSON.stringify({ contact_id: '4' }),
          created_at: '2026-12-09 09:50:00'
        }
      ];
    }
    return [{ id: leadId }];
  };

  const all = await getEntityTimeline(new URL(`http://localhost/?entity_type=lead&entity_id=${leadId}&filter=all`), run);
  assert.equal(all.items.length, 3);
  assert.equal(all.items[0].kind, 'system');
  assert.equal(all.items[0].editable, false);
  assert.equal(all.items[1].kind, 'note');
  assert.equal(all.items[1].editable, true);
  assert.equal(all.items[1].edited, true);

  const notesOnly = await getEntityTimeline(new URL(`http://localhost/?entity_type=lead&entity_id=${leadId}&filter=notes`), run);
  assert.equal(notesOnly.items.length, 1);
  assert.equal(notesOnly.items[0].kind, 'note');

  const stageOnly = await getEntityTimeline(new URL(`http://localhost/?entity_type=lead&entity_id=${leadId}&filter=stage`), run);
  assert.equal(stageOnly.items.length, 1);
  assert.equal(stageOnly.items[0].event_type, 'stage_changed');

  const contactOnly = await getEntityTimeline(new URL(`http://localhost/?entity_type=lead&entity_id=${leadId}&filter=contact`), run);
  assert.equal(contactOnly.items.length, 1);
  assert.equal(contactOnly.items[0].event_type, 'contact_changed');
});

test('Notes rate limits are configured', () => {
  assert.equal(rateLimitBudget('crm-notes-read'), 120);
  assert.equal(rateLimitBudget('crm-notes-write'), 60);
});
