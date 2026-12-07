import { createHash, randomUUID } from 'node:crypto';
import { isAbsolute, relative, resolve } from 'node:path';
import sharp from 'sharp';
import { z } from 'zod';
import { admin, sameOrigin, rateLimit } from '../../../../../lib/auth.mjs';
import { assertWritable, body, handle, HttpError, query, transaction } from '../../../../../lib/db.mjs';
import { readStoredImage, saveStoredImage } from '../../../../../lib/local-media-storage.mjs';
import { saveImageUpload } from '../../../../../lib/image-upload.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const mediaKey = /^[a-f0-9]{64}\.jpg$/;
const json = value => Response.json(value, { headers: { 'Cache-Control': 'private, no-store' } });
const decode = value => typeof value === 'string' ? JSON.parse(value) : value;

function storageRoot() {
  const root = process.env.STUDIO_PRIVATE_MEDIA_ROOT;
  if (!root || !isAbsolute(root)) throw new HttpError(503, 'Private Studio storage is not configured.');
  for (const publicRoot of [process.env.MEDIA_STORAGE_ROOT, resolve('public')].filter(Boolean)) {
    const inside = relative(resolve(publicRoot), resolve(root));
    if (!inside || (!inside.startsWith('../') && inside !== '..' && !isAbsolute(inside))) {
      throw new HttpError(503, 'Private Studio storage requires a separate directory.');
    }
  }
  return root;
}

async function ownedPhoto(owner, id, connection) {
  const rows = await query('SELECT * FROM studio_photos WHERE id=? AND owner_id=?' +
    (connection ? ' FOR UPDATE' : ''), [z.uuid().parse(id), owner], connection);
  if (!rows.length) throw new HttpError(404, 'Photo not found.');
  return rows[0];
}

function photoView(row) {
  return {
    ...decode(row.metadata), id: row.id, sha256: row.sha256, dhash: row.dhash,
    created_at: row.created_at, url: '/api/admin/instagram/media/' + row.id,
  };
}

export async function GET(request, context) {
  return handle(async () => {
    const owner = await admin();
    const { path = [] } = await context.params;
    const url = new URL(request.url);
    if (path[0] === 'media' && path.length === 2) {
      const photo = await ownedPhoto(owner.id, path[1]);
      if (!mediaKey.test(photo.storage_key)) throw new HttpError(404, 'Private photo file unavailable.');
      const root = storageRoot();
      let saved;
      try { saved = await readStoredImage(root, 'photos', photo.storage_key); }
      catch { throw new HttpError(404, 'Private photo file unavailable.'); }
      const thumb = url.searchParams.get('thumbnail') === '1';
      const bytes = thumb ? await sharp(saved.bytes, { limitInputPixels: 16_000_000 })
        .resize({ width: 360, height: 360, fit: 'inside', withoutEnlargement: true }).jpeg().toBuffer() : saved.bytes;
      const headers = {
        'Cache-Control': 'private, no-store', 'Content-Type': 'image/jpeg',
        'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      };
      if (url.searchParams.get('download') === '1') headers['Content-Disposition'] = 'attachment; filename="' + photo.id + '.jpg"';
      return new Response(bytes, { headers });
    }
    if (path.length) throw new HttpError(404, 'Not found.');
    storageRoot();
    const page = z.coerce.number().int().min(1).max(1000).parse(url.searchParams.get('page') || 1);
    const [photos, albums, [total]] = await Promise.all([
      query('SELECT * FROM studio_photos WHERE owner_id=? ORDER BY created_at DESC,id LIMIT 200 OFFSET ?', [owner.id, (page - 1) * 200]),
      query('SELECT a.id,a.name,p.id photo_id FROM studio_albums a LEFT JOIN studio_album_photos ap ON ap.album_id=a.id LEFT JOIN studio_photos p ON p.id=ap.photo_id AND p.owner_id=a.owner_id WHERE a.owner_id=? ORDER BY a.created_at DESC,a.id', [owner.id]),
      query('SELECT COUNT(*) total FROM studio_photos WHERE owner_id=?', [owner.id]),
    ]);
    const groups = new Map();
    for (const row of albums) {
      if (!groups.has(row.id)) groups.set(row.id, { id: row.id, name: row.name, photo_ids: [] });
      if (row.photo_id) groups.get(row.id).photo_ids.push(row.photo_id);
    }
    return json({ photos: photos.map(photoView), photos_total: Number(total.total), page, albums: [...groups.values()] });
  });
}

export async function POST(request, context) {
  return handle(async () => {
    sameOrigin(request);
    const owner = await admin();
    assertWritable();
    const root = storageRoot();
    const { path = [] } = await context.params;
    await rateLimit(request, path[0] === 'photos' ? 'studio-upload' : 'studio-album', String(owner.id));
    if (path.join('/') === 'photos') {
      const name = z.string().trim().min(1).max(200).parse(request.headers.get('x-photo-name') || 'Photo');
      const photo = await saveImageUpload(request, async input => {
        let result, pixels;
        try {
          const image = sharp(input, { failOn: 'warning', limitInputPixels: 16_000_000 });
          if (((await image.metadata()).pages || 1) !== 1) throw Error('Animated image');
          result = await image.rotate().flatten({ background: '#fff' })
            .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
            .jpeg({ quality: 86 }).toBuffer({ resolveWithObject: true });
          pixels = await sharp(result.data).resize(9, 8, { fit: 'fill' }).greyscale().raw().toBuffer();
        } catch { throw new HttpError(422, 'Use a supported, still image.'); }
        let dhash = 0n;
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
          dhash = (dhash << 1n) | BigInt(pixels[y * 9 + x] > pixels[y * 9 + x + 1]);
        }
        const originalHash = createHash('sha256').update(input).digest('hex');
        const id = randomUUID();
        const stored = await saveStoredImage(root, 'photos', result.data);
        const metadata = JSON.stringify({ name, source: 'local', width: result.info.width, height: result.info.height, size: stored.size });
        try {
          await query('INSERT INTO studio_photos (id,owner_id,sha256,dhash,storage_key,metadata) VALUES (?,?,?,?,?,?)',
            [id, owner.id, originalHash, dhash.toString(16).padStart(16, '0'), stored.filename, metadata]);
          return photoView(await ownedPhoto(owner.id, id));
        } catch (error) {
          if (error.code !== 'ER_DUP_ENTRY') throw error;
          const [existing] = await query('SELECT * FROM studio_photos WHERE owner_id=? AND sha256=?', [owner.id, originalHash]);
          if (!existing) throw error;
          return photoView(existing);
        }
      });
      return json(photo);
    }
    if (path.join('/') === 'albums') {
      const { name } = z.object({ name: z.string().trim().min(1).max(100) }).strict().parse(await body(request));
      const id = randomUUID();
      await query('INSERT INTO studio_albums(id,owner_id,name) VALUES (?,?,?)', [id, owner.id, name]);
      return json({ id, name, photo_ids: [] });
    }
    if (path[0] === 'albums' && path.length === 2) {
      const id = z.uuid().parse(path[1]);
      const { photo_ids } = z.object({ photo_ids: z.array(z.uuid()).max(500) }).strict().parse(await body(request));
      const ids = [...new Set(photo_ids)].sort();
      await transaction(async connection => {
        for (const photoId of ids) await ownedPhoto(owner.id, photoId, connection);
        const [album] = await query('SELECT id FROM studio_albums WHERE id=? AND owner_id=? FOR UPDATE', [id, owner.id], connection);
        if (!album) throw new HttpError(404, 'Album not found.');
        await query('DELETE FROM studio_album_photos WHERE album_id=?', [id], connection);
        for (const photoId of ids) await query('INSERT INTO studio_album_photos(album_id,photo_id) VALUES (?,?)', [id, photoId], connection);
      });
      return json({ ok: true });
    }
    throw new HttpError(404, 'Not found.');
  });
}

export async function DELETE(request, context) {
  return handle(async () => {
    sameOrigin(request);
    const owner = await admin();
    assertWritable();
    storageRoot();
    const { path = [] } = await context.params;
    if (path.length !== 2 || !['albums', 'photos'].includes(path[0])) throw new HttpError(404, 'Not found.');
    const id = z.uuid().parse(path[1]);
    await transaction(async connection => {
      if (path[0] === 'albums') {
        const [album] = await query('SELECT id FROM studio_albums WHERE id=? AND owner_id=? FOR UPDATE', [id, owner.id], connection);
        if (!album) throw new HttpError(404, 'Album not found.');
        await query('DELETE FROM studio_album_photos WHERE album_id=?', [id], connection);
        await query('DELETE FROM studio_albums WHERE id=? AND owner_id=?', [id, owner.id], connection);
      } else {
        await ownedPhoto(owner.id, id, connection);
        const usage = await query(
          'SELECT id FROM studio_drafts WHERE owner_id=? AND JSON_CONTAINS(payload,JSON_QUOTE(?),\'$.photo_ids\') UNION ALL SELECT id FROM studio_post_history WHERE owner_id=? AND JSON_CONTAINS(photo_ids,JSON_QUOTE(?)) LIMIT 1',
          [owner.id, id, owner.id, id], connection);
        if (usage.length) throw new HttpError(409, 'This photo is referenced by a draft or post.');
        await query('DELETE FROM studio_album_photos WHERE photo_id=?', [id], connection);
        await query('DELETE FROM studio_photos WHERE id=? AND owner_id=?', [id, owner.id], connection);
      }
    });
    // Content-addressed bytes can be shared. Backup-reviewed garbage collection owns file erasure.
    return json({ ok: true });
  });
}
