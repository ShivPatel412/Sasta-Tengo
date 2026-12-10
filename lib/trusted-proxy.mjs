import { isIP } from 'node:net';

const encoder = new TextEncoder();
const MAX_AGE_MS = 30000;
export const validProxyNonce = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);

export const PROXY_HEADERS = {
  envelope: 'x-shiv-proxy-envelope',
  signature: 'x-shiv-proxy-signature'
};

export function canonicalIp(value) {
  if (typeof value !== 'string') return null;

  const ip = value.trim();

  if (isIP(ip) === 4) return ip;

  if (isIP(ip) === 6 && !ip.includes('%')) {
    return new URL(
      'http://[' + ip + ']'
    ).hostname.slice(1, -1);
  }

  return null;
}

function hex(bytes) {
  return Array.from(
    new Uint8Array(bytes),
    b => b.toString(16).padStart(2, '0')
  ).join('');
}

function base64url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

async function keyFor(secret) {
  if (
    typeof secret !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(secret)
  ) {
    throw new Error('Invalid proxy secret');
  }

  return crypto.subtle.importKey(
    'raw',
    Buffer.from(secret, 'hex'),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function bodyDigest(bytes) {
  return hex(
    await crypto.subtle.digest('SHA-256', bytes)
  );
}

function requestPath(request) {
  const url = new URL(request.url);
  return url.pathname + url.search;
}

export async function signProxyRequest(
  request,
  bytes,
  ip,
  secret,
  now = Date.now()
) {
  const address = canonicalIp(ip);

  if (!address) {
    throw new Error('Invalid client identity');
  }

  const payload = {
    v: 1,
    timestamp: now,
    nonce: crypto.randomUUID(),
    method: request.method,
    path: requestPath(request),
    origin: request.headers.get('origin') || '',
    ip: address,
    digest: await bodyDigest(bytes)
  };

  const envelope = base64url(
    encoder.encode(JSON.stringify(payload))
  );

  const key = await keyFor(secret);

  const signature = base64url(
    await crypto.subtle.sign(
      'HMAC',
      key,
      encoder.encode(envelope)
    )
  );

  return {
    [PROXY_HEADERS.envelope]: envelope,
    [PROXY_HEADERS.signature]: signature
  };
}

export async function verifyProxyRequest(
  request,
  bytes,
  secret,
  now = Date.now()
) {
  try {
    const envelope = request.headers.get(
      PROXY_HEADERS.envelope
    );

    const signature = request.headers.get(
      PROXY_HEADERS.signature
    );

    if (
      !envelope ||
      envelope.length > 4096 ||
      !/^[A-Za-z0-9_-]+$/.test(envelope) ||
      !signature ||
      !/^[A-Za-z0-9_-]{43}$/.test(signature)
    ) {
      return null;
    }

    const key = await keyFor(secret);

    const valid = await crypto.subtle.verify(
      'HMAC',
      key,
      Buffer.from(signature, 'base64url'),
      encoder.encode(envelope)
    );

    if (!valid) return null;

    const payload = JSON.parse(
      Buffer.from(envelope, 'base64url')
        .toString('utf8')
    );

    if (
      payload.v !== 1 ||
      !Number.isSafeInteger(payload.timestamp) ||
      Math.abs(now - payload.timestamp) > MAX_AGE_MS ||
      !validProxyNonce(payload.nonce) ||
      payload.method !== request.method ||
      payload.path !== requestPath(request) ||
      payload.origin !== (
        request.headers.get('origin') || ''
      ) ||
      !canonicalIp(payload.ip) ||
      canonicalIp(payload.ip) !== payload.ip ||
      payload.digest !== await bodyDigest(bytes)
    ) {
      return null;
    }

    return {
      ip: payload.ip,
      nonce: payload.nonce,
      timestamp: payload.timestamp
    };

  } catch {
    return null;
  }
}
