import {createHmac} from 'node:crypto';
import {query, HttpError} from './db.mjs';
import {validProxyNonce} from './trusted-proxy.mjs';

export async function claimProxyNonce(
  nonce,
  secret,
  execute = query
) {
  if (
    !validProxyNonce(nonce)
  ) {
    throw new HttpError(
      403, 'Invalid proxy identity.'
    );
  }

  const bucket = createHmac('sha256', secret)
    .update('proxy-replay:v1:' + nonce)
    .digest('hex');

  try {
    await execute(
      `INSERT INTO next_rate_limits
       (bucket, hits, expires_at)
       VALUES (?, 1,
       DATE_ADD(UTC_TIMESTAMP(), INTERVAL 20 MINUTE))`,
      [bucket]
    );
  } catch (error) {
    if (
      error.code === 'ER_DUP_ENTRY' ||
      error.errno === 1062
    ) {
      throw new HttpError(
        409, 'Request already processed.'
      );
    }

    throw error;
  }
}
