import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const runExec = promisify(execFile);
const appBase = process.env.P5DR_APP_URL;
const token = process.env.P5DR_SESSION_TOKEN;
const pushKey = process.env.P5DR_PUSH_KEY;
const jobToken = process.env.P5DR_JOB_TOKEN;
const origin = process.env.P5DR_ORIGIN || 'https://localhost:3443';

assert.ok(appBase && token && pushKey && jobToken, 'Isolated app URL and synthetic tokens required');

const hdr = { cookie: `shiv_admin=${token}`, origin };

// 1. Before collector push -> /api/overview returns 503 Waiting for PC status collector
const preOv = await fetch(`${appBase}/api/overview`, { headers: hdr });
assert.equal(preOv.status, 503);

// 2. Build fresh sanitized snapshot combining real host V7 feed/progress schemas (read-only mount)
const feedRaw = JSON.parse(await readFile('/v7data/feed.json', 'utf8'));
const progRaw = JSON.parse(await readFile('/v7data/progress.json', 'utf8'));
const nowIso = new Date().toISOString();
const synthSnapshot = {
  updated_at: nowIso,
  source_updated_at: { n8n: nowIso, automations: nowIso },
  n8n: { scope: { project_id: 'UWCIZeLCvuUGM9uC', folder_id: null }, workflows: [], executions: [], today: { total: 0, success: 0, errors: 0, running: 0 } },
  storage: { total: 1000, used: 200, free: 800, wsl_virtual_free: 700000000000 },
  services: [{ name: 'serveros-sasta-tengo-app-1', state: 'running', status: 'healthy', image: 'sasta-tengo' }],
  errors: [],
  automations: {
    gaming_v7: progRaw,
    gaming_v71: feedRaw
  }
};

const tmp = await mkdtemp(join(tmpdir(), 'p5dr-snap-'));
try {
  const snapFile = join(tmp, 'snapshot.json');
  await writeFile(snapFile, JSON.stringify(synthSnapshot));

  // Push via REPAIRED deployment/phase5/shiv-control/push_snapshot.py -> 200 OK
  await runExec('python3', ['/app/deployment/phase5/shiv-control/push_snapshot.py'], {
    env: {
      ...process.env,
      CONTROL_ROOM_PUSH_KEY: pushKey,
      CONTROL_ROOM_PUSH_URL: `${appBase}/api/control-room/snapshot`,
      CONTROL_ROOM_SNAPSHOT_PATH: snapFile
    }
  });
} finally {
  await rm(tmp, { recursive: true, force: true });
}

// 3. After collector push -> /api/overview & /api/admin/server/overview return 200 OK
const postOv = await fetch(`${appBase}/api/overview`, { headers: hdr });
assert.equal(postOv.status, 200);
const postBody = await postOv.json();
assert.equal(postBody.updated_at, nowIso);

const srvOv = await fetch(`${appBase}/api/admin/server/overview`, { headers: hdr });
assert.equal(srvOv.status, 200);

// 4. Verify Gaming V7 Dashboard reads real synced snapshot schema cleanly with public_release_enabled=false
const v7Dash = await fetch(`${appBase}/api/admin/gaming-v7-dashboard`, { headers: hdr });
assert.equal(v7Dash.status, 200);
const v7Body = await v7Dash.json();
assert.ok(Array.isArray(v7Body.pipeline_stages));

// 5. Verify Unavailable Local AI Runtime Resilience (models/prompts load cleanly; playground fails closed without 500)
const modelsOv = await fetch(`${appBase}/api/admin/models/overview`, { headers: hdr });
assert.equal(modelsOv.status, 200);
const promptsOv = await fetch(`${appBase}/api/admin/prompts/overview`, { headers: hdr });
assert.equal(promptsOv.status, 200);
const pgModel = await fetch(`${appBase}/api/admin/models/playground`, {
  method: 'POST',
  headers: { ...hdr, 'content-type': 'application/json' },
  body: JSON.stringify({ model_id: '999999', prompt_text: 'test', max_tokens: 16 })
});
assert.ok([400, 404, 422, 503].includes(pgModel.status), `Expected safe failure status, got ${pgModel.status}`);
const modelsPage = await fetch(`${appBase}/dashboard/models`, { headers: hdr });
assert.equal(modelsPage.status, 200);
const pubProjects = await fetch(`${appBase}/api/v1/projects`);
assert.equal(pubProjects.status, 200);

// 6. Verify JOB-01 endpoint auth & fail-closed behavior on isolated app (without touching live n8n or Supabase)
const jhUnauth = await fetch(`${appBase}/api/job-hunter/recovery?mode=score`, { headers: { authorization: 'Bearer wrong' } });
assert.equal(jhUnauth.status, 401);
const jhAuthNoSupa = await fetch(`${appBase}/api/job-hunter/recovery?mode=score`, { headers: { authorization: `Bearer ${jobToken}` } });
assert.equal(jhAuthNoSupa.status, 503); // SUPABASE_URL intentionally disabled in isolated container

console.log(JSON.stringify({
  status: 'PASS',
  collectorPrePush: preOv.status,
  collectorPostOverview: postOv.status,
  serverOverview: srvOv.status,
  gamingV7Dashboard: v7Dash.status,
  modelsOverview: modelsOv.status,
  promptsOverview: promptsOv.status,
  playgroundSafeRejectStatus: pgModel.status,
  jobHunterAuthReject: jhUnauth.status,
  jobHunterFailClosedNoSupa: jhAuthNoSupa.status
}, null, 2));
