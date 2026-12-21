import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  cancelDesktopTask,
  emergencyStopDesktop,
  getDesktopOverview,
  submitDesktopTask,
  validateDesktopSubmission,
} from '../lib/freefall-desktop.mjs';

test('validateDesktopSubmission enforces allowlist and sensitive-keyword blocks', () => {
  const ok = validateDesktopSubmission({
    instruction: "Type 'FF08A' into Notepad",
    target_app: 'notepad',
    expected_result: 'FF08A',
    mode: 'dry-run',
    window_mode: 'unmaximized',
  });
  assert.equal(ok.target_app, 'notepad');
  assert.equal(ok.window_mode, 'unmaximized');

  assert.throws(() => validateDesktopSubmission({ instruction: 'Open', target_app: 'powershell', mode: 'live' }), /target_app/);
  assert.throws(() => validateDesktopSubmission({ instruction: 'Read 1password vault', target_app: 'notepad', mode: 'dry-run' }), /sensitive keyword/);
  assert.throws(() => validateDesktopSubmission({ instruction: '', target_app: 'notepad', mode: 'dry-run' }), /1 to 300/);
});

test('getDesktopOverview, submitDesktopTask, cancelDesktopTask, and fail-closed bridge gate', async () => {
  let bridgeOnline = false;
  let desktopLocked = false;
  const tasks = new Map();

  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/n8n/health') {
        res.end(JSON.stringify({
          status: 'ok', autopilot: 'healthy', bridge_online: bridgeOnline,
          desktop_available: true, desktop_locked: desktopLocked, proxy_healthy: true, llama_status: 'Healthy',
        }));
      } else if (req.url === '/api/state') {
        res.end(JSON.stringify({ desktop: { tasks: [...tasks.values()], audit: [] } }));
      } else if (req.url === '/api/n8n/tasks' && req.method === 'POST') {
        const d = JSON.parse(body);
        const tid = 'DF-MOCK01';
        const rec = { task_id: tid, ...d, status: d.mode === 'live' ? 'Awaiting Approval' : 'Planning', approval_status: d.mode === 'live' ? 'pending' : 'not_required' };
        tasks.set(tid, rec);
        res.end(JSON.stringify(rec));
      } else if (req.url.startsWith('/api/n8n/tasks/') && req.url.endsWith('/cancel')) {
        const tid = req.url.split('/')[4];
        const rec = tasks.get(tid);
        rec.status = 'Cancelled';
        res.end(JSON.stringify(rec));
      } else {
        res.statusCode = 404; res.end('{}');
      }
    });
  });

  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  process.env.AUTOPILOT_DESKTOP_URL = `http://127.0.0.1:${port}`;
  process.env.AUTOPILOT_N8N_INTEGRATION_TOKEN = 'test-n8n-tok';

  try {
    // Fail closed when bridge is offline
    await assert.rejects(
      () => submitDesktopTask({ instruction: 'Read', target_app: 'notepad', mode: 'dry-run' }),
      /Bridge is offline/i
    );

    // Fail closed when desktop is locked for live mode
    bridgeOnline = true;
    desktopLocked = true;
    await assert.rejects(
      () => submitDesktopTask({ instruction: 'Type X', target_app: 'notepad', mode: 'live' }),
      /unavailable or locked/i
    );

    // Succeeds when bridge online & unlocked; live enters Awaiting Approval
    desktopLocked = false;
    const sub = await submitDesktopTask({ instruction: 'Type X', target_app: 'notepad', expected_result: 'X', mode: 'live' });
    assert.equal(sub.status, 'Awaiting Approval');
    assert.equal(sub.approval_status, 'pending');

    const ov = await getDesktopOverview();
    assert.equal(ov.health.bridge_online, true);
    assert.equal(ov.tasks.length, 1);

    const estop = await emergencyStopDesktop();
    assert.equal(estop.cancelled_count, 1);
    const can = await cancelDesktopTask(sub.task_id);
    assert.equal(can.status, 'Cancelled');
  } finally {
    srv.close();
    delete process.env.AUTOPILOT_DESKTOP_URL;
    delete process.env.AUTOPILOT_N8N_INTEGRATION_TOKEN;
  }
});
