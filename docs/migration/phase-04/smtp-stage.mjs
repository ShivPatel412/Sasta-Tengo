import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import tls from 'node:tls';
import { deliver } from './lib/mail.mjs';
import { database } from './lib/db.mjs';

const db = database();
const deliveries = [];
let rejectApplicant = true;
const sink = tls.createServer({
  key: await readFile('/tmp/phase04-smtp.key'),
  cert: await readFile('/tmp/phase04-smtp.crt'),
}, socket => {
  let pending = '', recipient = '', data = false;
  const reply = value => socket.write(value + '\r\n');
  reply('220 localhost Phase 4 fixture');
  socket.on('error', () => {});
  socket.on('data', chunk => {
    pending += chunk;
    let next;
    while ((next = pending.indexOf('\r\n')) >= 0) {
      const line = pending.slice(0, next); pending = pending.slice(next + 2);
      if (data) {
        if (line !== '.') continue;
        data = false;
        deliveries.push(recipient);
        reply('250 queued in synthetic sink');
      } else if (line.startsWith('EHLO ')) {
        reply('250-localhost\r\n250 AUTH PLAIN');
      } else if (line.startsWith('AUTH PLAIN ')) {
        reply('235 authenticated');
      } else if (line.startsWith('MAIL FROM:')) {
        reply('250 accepted');
      } else if (line.startsWith('RCPT TO:')) {
        recipient = line.match(/<([^>]+)>/)?.[1];
        if (!recipient?.endsWith('@example.invalid')) reply('550 fixture domain only');
        else if (rejectApplicant && recipient === 'applicant@example.invalid') {
          rejectApplicant = false; reply('451 synthetic retry');
        } else reply('250 accepted');
      } else if (line === 'DATA') {
        data = true; reply('354 send message');
      } else if (line === 'QUIT') {
        reply('221 closed'); socket.end();
      } else {
        reply('502 unsupported fixture command');
      }
    }
  });
});
await new Promise(resolve => sink.listen(0, '127.0.0.1', resolve));
Object.assign(process.env, {
  MAIL_DELIVERY_ENABLED: '1', SMTP_HOST: 'localhost', SMTP_PORT: String(sink.address().port),
  SMTP_SECURE: 'true', SMTP_USER: 'fixture', SMTP_PASSWORD: 'fixture',
  SMTP_FROM: 'owner@example.invalid', LEAD_RECIPIENT: 'owner@example.invalid',
});
try {
  assert.equal(await deliver(), 3);
  assert.equal(deliveries.length, 6);
  const [rows] = await db.query('SELECT kind,attempts,admin_sent_at,sent_at FROM next_mail_outbox WHERE sent_at IS NULL');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'request');
  assert.equal(Number(rows[0].attempts), 1);
  assert(rows[0].admin_sent_at);
  await db.query('UPDATE next_mail_outbox SET locked_until=UTC_TIMESTAMP()-INTERVAL 1 SECOND WHERE sent_at IS NULL');
  assert.equal(await deliver(), 1);
  assert.equal(deliveries.length, 7);
  assert.equal(deliveries.filter(address => address === 'applicant@example.invalid').length, 1);
  assert.equal(await deliver(), 0);
  console.log('PASS TLS SMTP delivery to a local sink, temporary rejection, retry and recipient deduplication');
} finally {
  await new Promise(resolve => sink.close(resolve));
  await db.end();
}
