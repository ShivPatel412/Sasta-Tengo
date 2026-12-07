import sharp from 'sharp';
import { createHash, randomUUID } from 'node:crypto';
import {
  mkdir, writeFile, readFile, stat, link, unlink
} from 'node:fs/promises';
import { resolve } from 'node:path';
import { imageExtension } from './media.mjs';

const MAX_BYTES = 4_000_000;

const categories = new Set([
  'projects',
  'screenshots',
  'covers',
  'uploads',
  'photos'
]);

function storageRoot() {
  const root = process.env.MEDIA_STORAGE_ROOT;

  if (!root) {
    throw new Error('MEDIA_STORAGE_ROOT is required');
  }

  return resolve(root);
}

function validateCategory(category) {
  if (!categories.has(category)) {
    throw new Error('Invalid media category');
  }
}

export async function saveMedia(bytes, category = 'projects') {
  validateCategory(category);

  if (!Buffer.isBuffer(bytes) ||
      !bytes.length ||
      bytes.length > MAX_BYTES) {
    throw new Error('Invalid media size');
  }

  const extension = imageExtension(bytes);

  if (!extension) {
    throw new Error('Unsupported image format');
  }

  try {
    const image = sharp(bytes, {
      limitInputPixels: 16000000,
      failOn: 'warning'
    });

    const metadata = await image.metadata();

    if ((metadata.pages || 1) > 1) {
      throw new Error('Animated images are not supported');
    }

    await image.raw().toBuffer();

  } catch {
    throw new Error('Invalid or unsupported image content');
  }

  const hash = createHash('sha256')
    .update(bytes)
    .digest('hex');

  const filename = `${hash}.${extension}`;
  const directory = resolve(storageRoot(), category);
  const path = resolve(directory, filename);

  await mkdir(directory, {
    recursive: true,
    mode: 0o750
  });

  const temporary = resolve(
    directory,
    '.upload-' + randomUUID()
  );

  try {
    await writeFile(temporary, bytes, {
      flag: 'wx',
      mode: 0o640
    });

    try {
      await link(temporary, path);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;

      const existing = await readFile(path);

      if (!existing.equals(bytes)) {
        throw new Error('Stored media integrity mismatch');
      }
    }
  } finally {
    await unlink(temporary).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
  }

  return {
    category,
    filename,
    size: bytes.length,
    hash,
    contentType: `image/${extension === 'jpg'
      ? 'jpeg'
      : extension}`
  };
}

export async function readMedia(category, filename) {
  validateCategory(category);

  if (!/^[a-f0-9]{64}\.(jpg|png|gif|webp)$/.test(filename)) {
    throw new Error('Invalid media filename');
  }

  const path = resolve(storageRoot(), category, filename);
  const info = await stat(path);

  if (!info.isFile() || info.size > MAX_BYTES) {
    throw new Error('Invalid media file');
  }

  return {
    bytes: await readFile(path),
    contentType: `image/${filename.endsWith('.jpg')
      ? 'jpeg'
      : filename.split('.').at(-1)}`
  };
}
