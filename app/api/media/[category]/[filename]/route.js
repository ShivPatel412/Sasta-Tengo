import { handle } from '../../../../../lib/db.mjs';
import { readMedia } from '../../../../../lib/local-media-storage.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request, context) {
  return handle(async () => {
  const { category, filename } = await context.params;

  if (category !== 'projects') {
    return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  }

  try {
    const { bytes, contentType } =
      await readMedia(category, filename);

    return new Response(bytes, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(bytes.length),
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline'
      }
    });
  } catch {
    return new Response('Not found', {
      status: 404,
      headers: {
        'Cache-Control': 'no-store'
      }
    });
  }
  });
}
