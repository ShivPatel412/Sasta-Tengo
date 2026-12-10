import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { readGeneration } from '../lib/ai-stream.mjs';
import { generationResponse } from '../lib/ai-stream-response.mjs';
import { executePlaygroundRun } from '../lib/md12-models.mjs';

const input = { model_id: '1', prompt_text: 'Synthetic prompt', stream: true };
const sse = data => 'data: ' + (typeof data === 'string' ? data : JSON.stringify(data)) + '\n\n';
const ndjson = data => JSON.stringify(data) + '\n';
const cases = {
  llama_cpp: {
    path: '/completion',
    first: sse({ content: 'hé ' }),
    final: sse({ content: 'there', stop: true, tokens_evaluated: 6, tokens_predicted: 2 })
  },
  ollama: {
    path: '/api/generate',
    first: ndjson({ response: 'hé ' }),
    final: ndjson({ response: 'there' }) + ndjson({ done: true, prompt_eval_count: 6, eval_count: 2 })
  },
  openai_local: {
    path: '/v1/chat/completions',
    first: sse({ choices: [{ delta: { content: 'hé ' } }] }),
    final: sse({ choices: [{ delta: { content: 'there' }, finish_reason: 'stop' }] })
      + sse({ choices: [], usage: { prompt_tokens: 6, completion_tokens: 2 } }) + sse('[DONE]')
  }
};

async function fixture(t, provider, respond, timeout = 2000) {
  const requests = [];
  const server = createServer(async (req, res) => {
    let input = '';
    for await (const chunk of req) input += chunk;
    requests.push([req.url, JSON.parse(input)]);
    respond(res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const saved = [];
  const deps = {
    readSnapshot: async () => null,
    run: async (sql, args) => {
      if (sql.includes('FROM next_ai_models')) return [{ id: 1, runtime_id: 1, name: 'mock' }];
      if (sql.includes('FROM next_ai_runtimes')) return [{
        id: 1, provider_type: provider, endpoint_url: 'http://localhost:' + server.address().port,
        is_enabled: 1, allowlisted: 1, timeout_ms: timeout, max_concurrency: 1
      }];
      if (sql.includes('INSERT')) {
        saved.push(args);
        return { insertId: 1 };
      }
      return [{ id: 1, model_id: 1, response_text: saved.at(-1)[6], latency_ms: saved.at(-1)[7] }];
    }
  };
  return { requests, saved, deps };
}

for (const [provider, frames] of Object.entries(cases)) {
  test(provider + ' streams partial UTF-8 over HTTP and records measured usage', async t => {
    let finish;
    const { requests, saved, deps } = await fixture(t, provider, res => {
      const split = Buffer.from(frames.first);
      const index = split.indexOf(0xc3) + 1;
      res.write(split.subarray(0, index));
      setImmediate(() => res.write(split.subarray(index)));
      finish = () => res.end(frames.final);
    });
    const deltas = [];
    const request = new Request('http://localhost');
    const response = generationResponse(request, stream => executePlaygroundRun(1, input, { ...deps, ...stream }));
    const result = await readGeneration(response, delta => {
      deltas.push(delta);
      if (deltas.length === 1) {
        assert.equal(saved.length, 0);
        finish();
      }
    });
    assert.deepEqual(deltas, ['hé ', 'there']);
    assert.equal(result.run.response_text, 'hé there');
    assert.deepEqual(saved[0].slice(8, 10), [6, 2]);
    assert.equal(requests[0][0], frames.path);
    assert.equal(requests[0][1].stream, true);
  });
}

test('cancel releases origin slot and stores only received output', async t => {
  let requestCount = 0;
  const { deps, saved } = await fixture(t, 'ollama', res => {
    res.write(ndjson({ response: 'partial' }));
    if (++requestCount > 1) res.end(ndjson({ done: true }));
  });
  const abort = new AbortController();
  let received;
  const first = new Promise(resolve => { received = resolve; });
  const running = executePlaygroundRun(1, input, { ...deps, signal: abort.signal, onDelta: received });
  await first;
  await assert.rejects(executePlaygroundRun(1, input, deps), { status: 429 });
  abort.abort();
  await assert.rejects(running, { status: 499 });
  assert.deepEqual(saved[0].slice(6, 8), ['cancelled', 'partial']);
  await executePlaygroundRun(1, input, deps);
});

for (const [name, complete, expected] of [
  ['timeout', () => {}, 504],
  ['truncated stream', res => res.end(), 503],
  ['provider error', res => res.end(ndjson({ error: 'fixture diagnostics' })), 503],
  ['oversized output', res => res.end(ndjson({ response: 'x'.repeat(50000), done: true })), 502]
]) {
  test(name + ' preserves partial output and returns a sanitized failure', async t => {
    const { deps, saved } = await fixture(t, 'ollama', res => {
      res.write(ndjson({ response: 'partial' }));
      complete(res);
    }, name === 'timeout' ? 90 : 2000);
    await assert.rejects(executePlaygroundRun(1, input, deps), error =>
      error.status === expected && !error.message.includes('fixture diagnostics'));
    assert.deepEqual(saved[0].slice(6, 8), ['error', 'partial']);
  });
}

test('cancelling the response reader aborts the server execution', async () => {
  let ended;
  const cancelled = new Promise(resolve => { ended = resolve; });
  const response = generationResponse(new Request('http://localhost'), async ({ signal, onDelta }) => {
    onDelta('first');
    await once(signal, 'abort');
    ended();
  });
  const reader = response.body.getReader();
  assert.match(new TextDecoder().decode((await reader.read()).value), /first/);
  await reader.cancel();
  await cancelled;
});
