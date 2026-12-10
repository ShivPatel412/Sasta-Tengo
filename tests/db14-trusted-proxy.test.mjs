import test from 'node:test';
import assert from 'node:assert/strict';

import {
  canonicalIp,
  signProxyRequest,
  verifyProxyRequest
} from '../lib/trusted-proxy.mjs';

const secret = 'ab'.repeat(32);
const wrongSecret = 'cd'.repeat(32);
const now = Date.now();

const url =
  'https://shivpatel.in/api/v1/contacts';

const bytes = new TextEncoder().encode('{}');

function request(headers = {}, target = url) {
  return new Request(target, {
    method: 'POST',
    headers: {
      origin: 'https://shivpatel.in',
      ...headers
    },
    body: bytes
  });
}

async function signed(ip = '192.0.2.10') {
  return signProxyRequest(
    request(),
    bytes,
    ip,
    secret,
    now
  );
}

test('Valid signed proxy identity is accepted', async () => {
  const result = await verifyProxyRequest(
    request(await signed()),
    bytes,
    secret,
    now
  );

  assert.equal(result.ip, '192.0.2.10');
});

test('Missing signature is rejected', async () => {
  assert.equal(
    await verifyProxyRequest(
      request(),
      bytes,
      secret,
      now
    ),
    null
  );
});

test('Wrong secret is rejected', async () => {
  assert.equal(
    await verifyProxyRequest(
      request(await signed()),
      bytes,
      wrongSecret,
      now
    ),
    null
  );
});

test('Expired signature is rejected', async () => {
  assert.equal(
    await verifyProxyRequest(
      request(await signed()),
      bytes,
      secret,
      now + 31000
    ),
    null
  );
});

test('Future signature is rejected', async () => {
  assert.equal(
    await verifyProxyRequest(
      request(await signed()),
      bytes,
      secret,
      now - 31000
    ),
    null
  );
});

test('Changed request body is rejected', async () => {
  const changed = new TextEncoder()
    .encode('{"changed":true}');

  assert.equal(
    await verifyProxyRequest(
      request(await signed()),
      changed,
      secret,
      now
    ),
    null
  );
});

test('Changed request path is rejected', async () => {
  assert.equal(
    await verifyProxyRequest(
      request(
        await signed(),
        'https://shivpatel.in/api/v1/appointments'
      ),
      bytes,
      secret,
      now
    ),
    null
  );
});

test('Changed query string is rejected', async () => {
  assert.equal(
    await verifyProxyRequest(
      request(await signed(), url + '?changed=1'),
      bytes,
      secret,
      now
    ),
    null
  );
});

test('Changed origin is rejected', async () => {
  const headers = await signed();

  headers.origin = 'https://example.invalid';

  assert.equal(
    await verifyProxyRequest(
      request(headers),
      bytes,
      secret,
      now
    ),
    null
  );
});

test('Spoofed IP header does not replace signed identity', async () => {
  const headers = await signed();

  headers['cf-connecting-ip'] = '192.0.2.99';
  headers['x-forwarded-for'] = '192.0.2.99';

  const result = await verifyProxyRequest(
    request(headers),
    bytes,
    secret,
    now
  );

  assert.equal(result.ip, '192.0.2.10');
});

test('Different visitors retain distinct identities', async () => {
  const a = await verifyProxyRequest(
    request(await signed('192.0.2.10')),
    bytes,
    secret,
    now
  );

  const b = await verifyProxyRequest(
    request(await signed('192.0.2.20')),
    bytes,
    secret,
    now
  );

  assert.notEqual(a.ip, b.ip);
});

test('Invalid IP addresses are rejected', () => {
  assert.equal(canonicalIp('fake-ip'), null);
  assert.equal(canonicalIp('999.1.1.1'), null);
  assert.equal(canonicalIp('1.2.3.4, 5.6.7.8'), null);
});

test('IPv6 addresses are normalized', () => {
  assert.equal(
    canonicalIp('2001:0db8:0:0:0:0:0:1'),
    '2001:db8::1'
  );
});

test('Every signed request receives a unique nonce', async () => {
  const a = await signed();
  const b = await signed();

  assert.notEqual(
    a['x-shiv-proxy-envelope'],
    b['x-shiv-proxy-envelope']
  );
});

import {forwardPublicApi}
  from '../hosting/public-worker.mjs';

const proxyEnv = {
  TRUSTED_PROXY_REQUIRED: '1',
  TRUSTED_PROXY_SECRET: secret
};

test('Worker forwards authenticated visitor identity', async () => {
  const input = request({
    'cf-connecting-ip': '192.0.2.10',
    'x-forwarded-for': '192.0.2.99',
    'x-shiv-proxy-signature': 'fake',
    'x-shiv-proxy-envelope': 'fake'
  });

  const response = await forwardPublicApi(
    input,
    async (target, options) => {
      const forwarded = new Request(target, options);

      const raw = new Uint8Array(
        await forwarded.clone().arrayBuffer()
      );

      const verified = await verifyProxyRequest(
        forwarded,
        raw,
        secret
      );

      assert.equal(verified.ip, '192.0.2.10');

      assert.equal(
        forwarded.headers.get('x-forwarded-for'),
        null
      );

      return Response.json({success:true});
    },
    proxyEnv
  );

  assert.equal(response.status, 200);
});

test('Worker rejects missing trusted visitor identity', async () => {
  let calls = 0;

  const response = await forwardPublicApi(
    request(),
    async () => {
      calls++;
      return Response.json({});
    },
    proxyEnv
  );

  assert.equal(response.status, 503);
  assert.equal(calls, 0);
});

test('Worker rejects oversized signed request bodies', async () => {
  let calls = 0;

  const input = new Request(url, {
    method: 'POST',
    headers: {
      origin: 'https://shivpatel.in',
      'cf-connecting-ip': '192.0.2.10'
    },
    body: 'a'.repeat(64001)
  });

  const response = await forwardPublicApi(
    input,
    async () => {
      calls++;
      return Response.json({});
    },
    proxyEnv
  );

  assert.equal(response.status, 413);
  assert.equal(calls, 0);
});

test('Worker rejects missing proxy secret', async () => {
  let calls = 0;

  const response = await forwardPublicApi(
    request({'cf-connecting-ip':'192.0.2.10'}),
    async () => {
      calls++;
      return Response.json({});
    },
    {TRUSTED_PROXY_REQUIRED:'1'}
  );

  assert.equal(response.status, 503);
  assert.equal(calls, 0);
});

import {authenticatePublicProxy}
  from '../lib/public-proxy-auth.mjs';

import {claimProxyNonce}
  from '../lib/proxy-replay.mjs';

test('Backend accepts authenticated visitor identity', async () => {
  const headers = await signProxyRequest(
    request(),
    bytes,
    '192.0.2.10',
    secret
  );

  let claimed = 0;

  const result = await authenticatePublicProxy(
    request(headers),
    proxyEnv,
    async () => { claimed++; }
  );

  assert.equal(result, '192.0.2.10');
  assert.equal(claimed, 1);
});

test('Backend rejects unsigned direct requests', async () => {
  await assert.rejects(
    authenticatePublicProxy(
      request({'cf-connecting-ip':'192.0.2.99'}),
      proxyEnv,
      async () => {
        assert.fail('Unsigned nonce claimed');
      }
    ),
    /Invalid proxy identity/
  );
});

test('Backend rejects missing secret', async () => {
  await assert.rejects(
    authenticatePublicProxy(
      request(),
      {TRUSTED_PROXY_REQUIRED:'1'}
    ),
    /Service temporarily unavailable/
  );
});

test('Legacy backend mode remains compatible', async () => {
  const result = await authenticatePublicProxy(
    request(),
    {},
    async () => {
      assert.fail('Legacy mode claimed nonce');
    }
  );

  assert.equal(result, null);
});

test('Nonce claims use hashed database keys', async () => {
  const nonce = crypto.randomUUID();

  await claimProxyNonce(
    nonce,
    secret,
    async (sql, params) => {
      assert.match(sql, /INSERT INTO next_rate_limits/);
      assert.match(params[0], /^[a-f0-9]{64}$/);
      assert.notEqual(params[0], nonce);
    }
  );
});

test('Duplicate nonce produces replay rejection', async () => {
  await assert.rejects(
    claimProxyNonce(
      crypto.randomUUID(),
      secret,
      async () => {
        const error = new Error('Duplicate');
        error.code = 'ER_DUP_ENTRY';
        throw error;
      }
    ),
    /Request already processed/
  );
});

test('Backend propagates replay protection failure', async () => {
  const headers = await signProxyRequest(
    request(),
    bytes,
    '192.0.2.10',
    secret
  );

  await assert.rejects(
    authenticatePublicProxy(
      request(headers),
      proxyEnv,
      async () => {
        throw new Error('Replay rejected');
      }
    ),
    /Replay rejected/
  );
});

test('Nonce storage failure fails closed', async () => {
  await assert.rejects(
    claimProxyNonce(
      crypto.randomUUID(),
      secret,
      async () => {
        throw new Error('Database unavailable');
      }
    ),
    /Database unavailable/
  );
});

test('Backend authentication preserves original body', async () => {
  const headers = await signProxyRequest(
    request(),
    bytes,
    '192.0.2.10',
    secret
  );

  const incoming = request(headers);

  await authenticatePublicProxy(
    incoming,
    proxyEnv,
    async () => {}
  );

  assert.deepEqual(await incoming.json(), {});
});

test('Malformed replay nonces are rejected before database access', async () => {
  for (const nonce of ['-'.repeat(36), '0'.repeat(36), '12345678-1234-1234-1234-123456789abc']) {
    await assert.rejects(claimProxyNonce(nonce, secret, async () => assert.fail('Database touched')), /Invalid proxy identity/);
  }
});
test('Concurrent duplicate nonce claims allow only one request', async () => {
  const seen = new Set();
  const execute = async (sql, [bucket]) => {
    if (seen.has(bucket)) throw Object.assign(new Error('Duplicate'), {code:'ER_DUP_ENTRY'});
    seen.add(bucket);
  };
  const nonce = crypto.randomUUID();
  const results = await Promise.allSettled([claimProxyNonce(nonce,secret,execute),claimProxyNonce(nonce,secret,execute)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.find(r=>r.status==='rejected').reason.status,409);
});
