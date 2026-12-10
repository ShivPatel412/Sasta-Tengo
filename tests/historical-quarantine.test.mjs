import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHistoricalDelta } from '../scripts/phase5/build-historical-quarantine.mjs';

test('historical quarantine preserves conflicts and deduplicates 8 overlapping photos', () => {
  const sourceRows = {
    projects: [
      { id: 7, title: 'Automatic Highlight Generation', category: 'ai' },
      { id: 2, title: 'Hotel Management System', category: 'web' },
      { id: 3, title: 'Library Management System', category: 'web' },
      { id: 4, title: 'Ask Her For Date', category: 'web' },
      { id: 5, title: 'Appointment Booking Plugin', category: 'web' },
      { id: 6, title: 'Sasta Tengo', category: 'web' }
    ],
    project_types: [
      { id: 1, category: 'ai' },
      { id: 2, category: 'web' },
      { id: 4, category: 'mobile' }
    ],
    studio_photos: [
      { id: 'h1', sha256: 'dup1', storage_key: 'u1' },
      { id: 'h2', sha256: 'new1', storage_key: 'u2' }
    ],
    contacts: [{ id: 1, email: 'c@example.invalid' }],
    appointments: [{ id: 1 }],
    project_automation_drafts: [{ id: 9, project_id: 7 }],
    next_v7_framing_assets: [{ id: 1 }],
    next_v7_framing_dossiers: [],
    next_v7_framing_candidates: [],
    next_v7_framing_heads: [],
    next_v7_source_requests: []
  };
  const liveProjects = [
    { id: 1, title: 'Automatic Highlight Generation' },
    { id: 2, title: 'Hotel Management System' },
    { id: 3, title: 'Library Management System' }
  ];
  const delta = buildHistoricalDelta({
    sourceRows,
    liveProjects,
    livePhotos: [{ id: '1', sha256: 'dup1' }],
    liveProjectTypes: [{ id: 1, category: 'ai' }, { id: 2, category: 'web' }],
    blobManifest: [{ url: 'u2', sha256: 'blob_new1', size: 100 }]
  });

  assert.equal(delta.quarantineOnly, true);
  assert.equal(delta.productionModified, false);
  assert.equal(delta.counts.newProjects, 3);
  assert.equal(delta.counts.newCategories, 1);
  assert.equal(delta.counts.duplicateStudioPhotos, 1);
  assert.equal(delta.counts.newStudioPhotos, 1);
  assert.equal(delta.conflicts.length, 3);
  assert.deepEqual(delta.photoBlobsToCopy, ['blob_new1']);
});
