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
