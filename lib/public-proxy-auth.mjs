import {HttpError} from './db.mjs';
import {verifyProxyRequest,PROXY_HEADERS}
  from './trusted-proxy.mjs';
import {claimProxyNonce}
  from './proxy-replay.mjs';

export async function authenticatePublicProxy(
  request,
  env = process.env,
  claim = claimProxyNonce
) {
  if (env.TRUSTED_PROXY_REQUIRED !== '1') {
    return null;
  }

  const secret = env.TRUSTED_PROXY_SECRET;

  if (
    typeof secret !== 'string' ||
    !/^[a-f0-9]{64}$/i.test(secret)
  ) {
    throw new HttpError(
      503, 'Service temporarily unavailable.'
    );
  }

  // Reject malformed identities before cloning or buffering an untrusted body.
  const envelope=request.headers.get(PROXY_HEADERS.envelope);
  const signature=request.headers.get(PROXY_HEADERS.signature);
  if(!envelope || envelope.length>4096 || !/^[A-Za-z0-9_-]+$/.test(envelope) ||
     !signature || !/^[A-Za-z0-9_-]{43}$/.test(signature)){
    throw new HttpError(403,'Invalid proxy identity.');
  }
  const declared=request.headers.get('content-length');
  if(declared!==null && (!/^\d+$/.test(declared) || Number(declared)>64000)){
    throw new HttpError(413,'Request too large.');
  }

  const reader = request.clone().body?.getReader();

  if (!reader) {
    throw new HttpError(
      400, 'Request body required.'
    );
  }

  const chunks = [];
  let total = 0;

  while (true) {
    const {value, done} = await reader.read();

    if (done) break;

    total += value.byteLength;

    if (total > 64000) {
      void reader.cancel().catch(() => {});

      throw new HttpError(
        413, 'Request too large.'
      );
    }

    chunks.push(value);
  }

  const bytes = Buffer.concat(chunks);

  const verified = await verifyProxyRequest(
    request,
    bytes,
    secret
  );

  if (!verified) {
    throw new HttpError(
      403, 'Invalid proxy identity.'
    );
  }

  await claim(verified.nonce, secret);

  return verified.ip;
}
