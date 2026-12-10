export const aiStreamType = 'application/x-ndjson';
export const maxGenerationChars = 48000;

export async function* readLines(body, maxBytes = 1024 * 1024, signal) {
  if (!body) throw new Error('Missing stream body.');
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let buffer = '';
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new Error('Stream size limit reached.');
      buffer += decoder.decode(value, { stream: true });
      let start = 0;
      for (let end = buffer.indexOf('\n'); end !== -1; end = buffer.indexOf('\n', start)) {
        yield buffer.slice(start, end).replace(/\r$/, '');
        start = end + 1;
      }
      buffer = buffer.slice(start);
    }
    buffer += decoder.decode();
    if (buffer) yield buffer.replace(/\r$/, '');
  } finally {
    signal?.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
}

export async function* generationFrames(body, provider, signal) {
  const ndjson = provider === 'ollama';
  let data = [];
  for await (const line of readLines(body, undefined, signal)) {
    if (!ndjson && line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    if (ndjson ? !line.trim() : line !== '' || data.length === 0) continue;
    const payload = ndjson ? line : data.join('\n');
    data = [];
    if (provider === 'openai_local' && payload === '[DONE]') return;
    const frame = JSON.parse(payload);
    if (!frame || typeof frame !== 'object' || frame.error) throw new Error('Runtime stream failed.');
    yield frame;
    if (ndjson && frame.done === true || provider === 'llama_cpp' && frame.stop === true) return;
  }
  throw new Error('Runtime stream closed before completion.');
}

export async function readGeneration(response, onDelta) {
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.message || 'Generation failed.');
  }
  for await (const line of readLines(response.body, 2 * 1024 * 1024)) {
    if (!line) continue;
    const event = JSON.parse(line);
    if (event.type === 'delta') onDelta(event.text);
    if (event.type === 'error') throw new Error(event.message);
    if (event.type === 'complete') return event.result;
  }
  throw new Error('Generation ended before completion.');
}
