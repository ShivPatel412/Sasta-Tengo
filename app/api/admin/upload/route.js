import { saveOptimizedPortfolioImage } from '../../../../lib/image-optimization.mjs';
import { admin, sameOrigin } from '../../../../lib/auth.mjs';
import { assertWritable, handle, HttpError } from '../../../../lib/db.mjs';
import { saveImageUpload } from '../../../../lib/image-upload.mjs';
export const runtime = 'nodejs';
export async function POST(request) {
  return handle(async () => {
    sameOrigin(request); await admin(); assertWritable();
    if (!process.env.MEDIA_STORAGE_ROOT) throw new HttpError(503, 'Media storage is not configured.');
    const purpose = new URL(request.url).searchParams.get('purpose') || 'project';
    if (!['project','logo'].includes(purpose)) throw new HttpError(422, 'Invalid image purpose.');
    const media = await saveImageUpload(request, bytes => saveOptimizedPortfolioImage(process.env.MEDIA_STORAGE_ROOT, bytes, {maxDimension:purpose === 'logo' ? 512 : 1920}));
    return Response.json({
      url: '/api/media/projects/' + media.filename,
      width: media.width, height: media.height, originalSize: media.originalSize, optimizedSize: media.optimizedSize, savingsPercent: media.savingsPercent
    });
  });
}
