import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const runExec = promisify(execFile);
const scriptPath = resolve(import.meta.dirname, '../deployment/phase5/shiv-control/push_snapshot.py');

test('repaired push_snapshot.py uploads fresh snapshot to approved URL and rejects stale/invalid inputs', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'p5dr-push-'));
  const snapPath = join(dir, 'snapshot.json');
  const received = [];

  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      received.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(Buffer.concat(chunks).toString()) });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });

  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;

  try {
    writeFileSync(snapPath, JSON.stringify({
      updated_at: new Date().toISOString(),
      n8n: { scope: { project_id: 'UWCIZeLCvuUGM9uC', folder_id: null }, workflows: [] },
      services: [],
      storage: { wsl_virtual_free: 12345 },
      secret_field: 'must-be-stripped'
    }));

    await runExec('python3', [scriptPath], {
      env: {
        ...process.env,
        CONTROL_ROOM_PUSH_KEY: 'a'.repeat(64),
        CONTROL_ROOM_PUSH_URL: `http://127.0.0.1:${port}/api/control-room/snapshot`,
        CONTROL_ROOM_SNAPSHOT_PATH: snapPath
      }
    });
    assert.equal(received.length, 1);
    assert.equal(received[0].auth, `Bearer ${'a'.repeat(64)}`);
    assert.equal('secret_field' in received[0].body, false);

    await assert.rejects(runExec('python3', [scriptPath], {
      env: {
        ...process.env,
        CONTROL_ROOM_PUSH_KEY: 'a'.repeat(64),
        CONTROL_ROOM_PUSH_URL: 'https://www.shivpatel.in/api/control-room/snapshot',
        CONTROL_ROOM_SNAPSHOT_PATH: snapPath
      }
    }), err => /Disallowed CONTROL_ROOM_PUSH_URL/.test(String(err.stderr || err.message)));

    writeFileSync(snapPath, JSON.stringify({
      updated_at: new Date(Date.now() - 300_000).toISOString(),
      n8n: { scope: { project_id: 'UWCIZeLCvuUGM9uC', folder_id: null }, workflows: [] }
    }));
    await assert.rejects(runExec('python3', [scriptPath], {
      env: {
        ...process.env,
        CONTROL_ROOM_PUSH_KEY: 'a'.repeat(64),
        CONTROL_ROOM_PUSH_URL: `http://127.0.0.1:${port}/api/control-room/snapshot`,
        CONTROL_ROOM_SNAPSHOT_PATH: snapPath
      }
    }), err => /stale or skewed/.test(String(err.stderr || err.message)));
  } finally {
    srv.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
