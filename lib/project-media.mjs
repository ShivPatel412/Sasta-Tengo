import { resolve } from 'node:path';
import { HttpError } from './db.mjs';
import { MediaInputError, readStoredImage, saveStoredImage } from './local-media-storage.mjs';

const root = () => resolve('.local');
const category = 'project-media';

export async function saveLocalProjectImage(bytes) {
  try {
    const { filename } = await saveStoredImage(root(), category, bytes);
    return '/api/admin/project-media/' + filename;
  } catch (error) {
    if (error instanceof MediaInputError) throw new HttpError(422, error.message);
    throw error;
  }
}

export async function localProjectImage(name) {
  try {
    const result = await readStoredImage(root(), category, name);
    return { bytes: result.bytes, type: result.contentType };
  } catch { throw new HttpError(404, 'Not found.'); }
}
