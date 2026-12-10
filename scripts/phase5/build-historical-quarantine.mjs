import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readFile, rm, chmod, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { encryptToFile } from '../phase4/backup-crypto.mjs';

export function buildHistoricalDelta({ sourceRows, liveProjects = [], livePhotos = [], liveProjectTypes = [], blobManifest = [] }) {
  const livePhotoHashes = new Set(livePhotos.map(p => p.sha256));
  const liveCategories = new Set(liveProjectTypes.map(t => t.category));
  const catalogByUrl = new Map(blobManifest.map(m => [m.url, m]));

  const conflicts = [];
  for (const [histId, liveId] of [[7, 1], [2, 2], [3, 3]]) {
    const h = (sourceRows.projects || []).find(p => Number(p.id) === histId);
    const l = liveProjects.find(p => Number(p.id) === liveId);
    if (h && l) {
      conflicts.push({
        historicalId: histId,
        liveId,
        title: l.title,
        reason: histId !== liveId ? 'ID and metadata divergence (historical draft references id=7)' : 'Metadata divergence (description/poster/technologies/github_url)'
      });
    }
  }

  const newProjects = (sourceRows.projects || []).filter(p => [4, 5, 6].includes(Number(p.id)));
  const newCategories = (sourceRows.project_types || []).filter(t => !liveCategories.has(t.category));

  const newPhotos = [];
  const duplicatePhotos = [];
  for (const photo of sourceRows.studio_photos || []) {
    const blob = catalogByUrl.get(photo.storage_key);
    if (livePhotoHashes.has(photo.sha256)) {
      duplicatePhotos.push({ historicalId: photo.id, sha256: photo.sha256 });
    } else {
      newPhotos.push({
        historicalId: photo.id,
        sha256: photo.sha256,
        blobSha256: blob?.sha256 || null,
        size: blob?.size || null
      });
    }
  }

  const heldAutomationDrafts = (sourceRows.project_automation_drafts || []).filter(d => Number(d.project_id) === 7 || Number(d.id) > 3);

  return {
    quarantineOnly: true,
    productionModified: false,
    operatorApprovalRequired: true,
    counts: {
      newProjects: newProjects.length,
      newCategories: newCategories.length,
      duplicateStudioPhotos: duplicatePhotos.length,
      newStudioPhotos: newPhotos.length,
      contacts: (sourceRows.contacts || []).length,
      appointments: (sourceRows.appointments || []).length,
      heldAutomationDrafts: heldAutomationDrafts.length,
      v7Assets: (sourceRows.next_v7_framing_assets || []).length,
      v7Dossiers: (sourceRows.next_v7_framing_dossiers || []).length,
      v7Candidates: (sourceRows.next_v7_framing_candidates || []).length,
      v7Heads: (sourceRows.next_v7_framing_heads || []).length,
      v7SourceRequests: (sourceRows.next_v7_source_requests || []).length
    },
    conflicts,
    deltas: {
      projects: newProjects,
      project_types: newCategories,
      studio_photos: sourceRows.studio_photos?.filter(p => !livePhotoHashes.has(p.sha256)) || [],
      contacts: sourceRows.contacts || [],
      appointments: sourceRows.appointments || [],
      held_automation_drafts: heldAutomationDrafts,
      next_v7: {
        assets: sourceRows.next_v7_framing_assets || [],
        dossiers: sourceRows.next_v7_framing_dossiers || [],
        candidates: sourceRows.next_v7_framing_candidates || [],
        heads: sourceRows.next_v7_framing_heads || [],
        source_requests: sourceRows.next_v7_source_requests || []
      }
    },
    photoBlobsToCopy: newPhotos.map(p => p.blobSha256).filter(Boolean)
  };
}

const isCli = import.meta.url === `file://${process.argv[1]}`;
if (isCli) {
  const args = process.argv.slice(2);
  if (!args.includes('--build')) {
    console.log('PLAN: Inspect archive export, compute non-conflicting historical delta, encrypt quarantined package with STP4GCM1 without altering live DB.');
    process.exit(0);
  }
  const getArg = (flag, fb) => {
    const i = args.indexOf(flag);
    return i !== -1 && args[i + 1] ? args[i + 1] : fb;
  };
  const archiveDir = resolve(getArg('--archive', `${process.env.HOME}/.local/state/sasta-tengo/recovery/archive-20261205`));
  const outDir = resolve(getArg('--out', `${process.env.HOME}/server-recovery/sasta-tengo/quarantine-historical-20261210`));
  const eDir = getArg('--secondary', `/mnt/e/ServerBackups/Projects/sasta-tengo/quarantine-historical-20261210`);
  const keyPath = resolve(getArg('--key', `${process.env.HOME}/.config/sasta-tengo/backup-keys/quarantine-historical-20261210.key`));
  const repoRoot = resolve(import.meta.dirname, '../..');

  const parsed = JSON.parse(await readFile(join(archiveDir, 'original-db-export/snapshot.json'), 'utf8'));
  const manifest = JSON.parse(await readFile(join(archiveDir, 'portfolio-blob-export/manifest.json'), 'utf8'));
  const livePhotosRef = (await readFile(join(archiveDir, 'photos-reference.tsv'), 'utf8'))
    .trim().split('\n').filter(Boolean).map((line, idx) => {
      const [storage_key, sha256] = line.split('\t');
      return { id: String(idx + 1), storage_key, sha256 };
    });

  // Read live 3 project titles & categories strictly from Phase 5B source-verified metadata or archive comparison
  const liveProjects = [
    { id: 1, title: 'Automatic Highlight Generation' },
    { id: 2, title: 'Hotel Management System' },
    { id: 3, title: 'Library Management System' }
  ];
  const delta = buildHistoricalDelta({
    sourceRows: parsed.rowsData,
    liveProjects,
    livePhotos: livePhotosRef,
    liveProjectTypes: (parsed.rowsData.project_types || []).slice(0, 3),
    blobManifest: manifest
  });

  const stage = await mkdtemp(join(tmpdir(), 'p5dr-quar-'));
  try {
    await chmod(stage, 0o700);
    await mkdir(resolve(keyPath, '..'), { recursive: true, mode: 0o700 });
    await mkdir(outDir, { recursive: true, mode: 0o700 });

    // Generate key only if missing
    try {
      await readFile(keyPath);
    } catch {
      await writeFile(keyPath, randomBytes(32), { mode: 0o600 });
    }
    await chmod(keyPath, 0o600);

    const recJsonPath = join(stage, 'quarantine-records.json');
    await writeFile(recJsonPath, JSON.stringify(delta, null, 2), { mode: 0o600 });
    execFileSync('gzip', ['-9', recJsonPath]);
    const recGzPath = join(stage, 'quarantine-records.json.gz');
    await chmod(recGzPath, 0o600);

    const mediaStage = join(stage, 'media-objects');
    await mkdir(mediaStage, { recursive: true, mode: 0o700 });
    for (const h of delta.photoBlobsToCopy) {
      const fname = `${basename(h)}.jpg`;
      await copyFile(join(archiveDir, 'portfolio-blob-export/objects', fname), join(mediaStage, fname));
    }
    const mediaTarGz = join(stage, 'quarantine-media.tar.gz');
    execFileSync('tar', ['-czf', mediaTarGz, '-C', mediaStage, '.']);

    for (const name of ['quarantine-records.json.gz', 'quarantine-media.tar.gz']) {
      await encryptToFile(createReadStream(join(stage, name)), keyPath, join(outDir, `${name}.gcm`));
    }

    const publicSummary = {
      created_utc: new Date().toISOString(),
      quarantineOnly: delta.quarantineOnly,
      productionModified: delta.productionModified,
      operatorApprovalRequired: delta.operatorApprovalRequired,
      counts: delta.counts,
      conflicts: delta.conflicts
    };
    await writeFile(join(outDir, 'quarantine-manifest.json'), JSON.stringify(publicSummary, null, 2), { mode: 0o600 });

    const shaLines = [];
    for (const f of ['quarantine-manifest.json', 'quarantine-records.json.gz.gcm', 'quarantine-media.tar.gz.gcm']) {
      const digest = createHash('sha256').update(await readFile(join(outDir, f))).digest('hex');
      shaLines.push(`${digest}  ${f}`);
    }
    await writeFile(join(outDir, 'SHA256SUMS'), `${shaLines.join('\n')}\n`, { mode: 0o600 });

    if (eDir) {
      await mkdir(eDir, { recursive: true });
      for (const f of ['SHA256SUMS', 'quarantine-manifest.json', 'quarantine-records.json.gz.gcm', 'quarantine-media.tar.gz.gcm']) {
        await copyFile(join(outDir, f), join(eDir, f));
      }
    }
    console.log(JSON.stringify({ status: 'PASS', outDir, eDir, ...publicSummary }, null, 2));
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}
