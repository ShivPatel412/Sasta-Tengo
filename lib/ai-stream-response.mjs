import { aiStreamType } from './ai-stream.mjs';
import { handle } from './db.mjs';

export function generationResponse(request, execute) {
  const abort = new AbortController();
  const cancel = () => abort.abort(request.signal.reason);
  if (request.signal.aborted) cancel();
  else request.signal.addEventListener('abort', cancel, { once: true });
  const encoder = new TextEncoder();

  let readerCancelled = false;
  const body = new ReadableStream({
    async start(controller) {
      const send = event => {
        if (!abort.signal.aborted) controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
      };
      try {
        // Reuse the normal error sanitizer after the stream headers are sent.
        let result;
        const response = await handle(async () => {
          result = await execute({ signal: abort.signal, onDelta: text => send({ type: 'delta', text }) });
          return new Response(null, { status: 204 });
        });
        if (abort.signal.aborted) return;
        if (response.ok) send({ type: 'complete', result });
        else send({ type: 'error', status: response.status, message: (await response.json()).message });
      } catch {
        send({ type: 'error', status: 503, message: 'Generation is temporarily unavailable.' });
      } finally {
        request.signal.removeEventListener('abort', cancel);
        if (!readerCancelled) controller.close();
      }
    },
    cancel() {
      readerCancelled = true;
      cancel();
    }
  });
  return new Response(body, {
    headers: {
      'Content-Type': aiStreamType,
      'Cache-Control': 'private, no-store, no-transform',
      'X-Accel-Buffering': 'no',
      Vary: 'Accept'
    }
  });
}
