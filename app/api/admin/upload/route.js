import { saveMedia } from '../../../../lib/local-media-storage.mjs';
import { admin, sameOrigin } from '../../../../lib/auth.mjs';
import { assertWritable, handle, HttpError } from '../../../../lib/db.mjs';
import { saveImageUpload } from '../../../../lib/image-upload.mjs';
export const runtime = 'nodejs';
export async function POST(request) {
  return handle(async () => {
    sameOrigin(request); await admin(); assertWritable();
    if (!process.env.MEDIA_STORAGE_ROOT) throw new HttpError(503, 'Media storage is not configured.');
    const media = await saveImageUpload(request, bytes => saveMedia(bytes, 'projects'));
    return Response.json({
      url: '/api/media/projects/' + media.filename
    });
  });
}
