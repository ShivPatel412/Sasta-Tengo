import { HttpError } from './db.mjs';
import { MAX_MEDIA_BYTES, MediaInputError } from './local-media-storage.mjs';
import { imageExtension } from './media.mjs';

const formats = new Map([
  ['image/jpeg', 'jpg'], ['image/png', 'png'], ['image/gif', 'gif'], ['image/webp', 'webp']
]);

export async function saveImageUpload(request, save) {
  const type = request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  if (type !== 'application/octet-stream' && !formats.has(type)) {
    throw new HttpError(415, 'Use JPEG, PNG, GIF or WebP.');
  }
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_MEDIA_BYTES)) throw new HttpError(413, 'Images must be under 4 MB.');
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, 'Image required.');
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_MEDIA_BYTES) {
      void reader.cancel().catch(()=>{});
      throw new HttpError(413, 'Images must be under 4 MB.');
    }
    chunks.push(value);
  }
  const bytes = Buffer.concat(chunks, size);
  const extension = imageExtension(bytes);
  if (!extension) throw new HttpError(422, 'Use a real JPEG, PNG, GIF or WebP image.');
  if (formats.has(type) && formats.get(type) !== extension) throw new HttpError(415, 'Image type does not match its content.');
  try { return await save(bytes); }
  catch (error) {
    if (error instanceof MediaInputError) throw new HttpError(422, error.message);
    throw error;
  }
}
