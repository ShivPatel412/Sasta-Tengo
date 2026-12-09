import { inflateSync } from 'node:zlib';

export const MAX_UPLOAD_BYTES = 1024 * 1024; // 1 MB bounded limit
export const MAX_EXTRACTED_CHARS = 120000;

export const ALLOWED_DOC_FORMATS = Object.freeze({
  md: { mimeTypes: ['text/markdown', 'text/plain', 'application/octet-stream'], docType: 'markdown' },
  markdown: { mimeTypes: ['text/markdown', 'text/plain', 'application/octet-stream'], docType: 'markdown' },
  txt: { mimeTypes: ['text/plain', 'application/octet-stream'], docType: 'text' },
  json: { mimeTypes: ['application/json', 'text/plain', 'application/octet-stream'], docType: 'json' },
  pdf: { mimeTypes: ['application/pdf', 'application/octet-stream'], docType: 'pdf' }
});

export function sanitizeFilename(rawName) {
  const cleaned = String(rawName || '')
    .replaceAll('\0', '')
    .replaceAll('\\', '/')
    .split('/')
    .pop()
    .trim();
  if (!cleaned || cleaned === '.' || cleaned === '..' || cleaned.length > 180) {
    return '';
  }
  return cleaned.replace(/[^A-Za-z0-9._ -]/g, '_');
}

export function detectAllowedFormat(filename, mimeType = '') {
  const safeName = sanitizeFilename(filename);
  const dot = safeName.lastIndexOf('.');
  if (dot <= 0) return null;
  const ext = safeName.slice(dot + 1).toLowerCase();
  const spec = ALLOWED_DOC_FORMATS[ext];
  if (!spec) return null;
  const normalizedMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (normalizedMime && !spec.mimeTypes.includes(normalizedMime)) {
    return null;
  }
  return { ext: ext === 'markdown' ? 'md' : ext, docType: spec.docType, safeName, mimeType: normalizedMime || spec.mimeTypes[0] };
}

function unescapePdfLiteral(str) {
  return str
    .replaceAll('\\n', '\n')
    .replaceAll('\\r', '\r')
    .replaceAll('\\t', '\t')
    .replaceAll('\\b', '')
    .replaceAll('\\f', ' ')
    .replaceAll('\\(', '(')
    .replaceAll('\\)', ')')
    .replaceAll('\\\\', '\\');
}

function extractPdfOperators(textSource) {
  const chunks = [];
  const btRegex = /BT[\s\S]*?ET/g;
  const blocks = textSource.match(btRegex) || [textSource];
  for (const block of blocks) {
    const tjMatches = block.matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g);
    for (const m of tjMatches) chunks.push(unescapePdfLiteral(m[1]));
    const tjArrayMatches = block.matchAll(/\[([\s\S]*?)\]\s*TJ/g);
    for (const arr of tjArrayMatches) {
      const inner = arr[1].matchAll(/\(([^()\\]*(?:\\.[^()\\]*)*)\)/g);
      let line = '';
      for (const s of inner) line += unescapePdfLiteral(s[1]);
      if (line.trim()) chunks.push(line);
    }
  }
  return chunks.join('\n').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '').trim();
}

export function extractPdfTextFromBuffer(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 5 || buffer.length > MAX_UPLOAD_BYTES) {
    return { status: 'unsupported', text: '', note: 'Buffer is not a valid PDF document.' };
  }
  if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    return { status: 'unsupported', text: '', note: 'Missing %PDF- header.' };
  }

  const latin = buffer.toString('latin1');
  if (/\/Encrypt\b/.test(latin)) {
    return {status:'stored_unindexed',text:'',note:'Encrypted PDFs are stored without extraction.'};
  }
  const pieces = [];
  const direct = extractPdfOperators(latin);
  if (direct) pieces.push(direct.slice(0, MAX_EXTRACTED_CHARS));
  let remaining = MAX_EXTRACTED_CHARS - (pieces[0]?.length ?? 0);
  let bytesLeft = MAX_UPLOAD_BYTES * 4;
  let streamsLeft = 32;

  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  for (const match of latin.matchAll(streamRegex)) {
    if (remaining <= 0 || bytesLeft <= 0 || streamsLeft-- <= 0) break;
    const rawStream = Buffer.from(match[1], 'latin1');
    if (rawStream.length === 0 || rawStream.length > MAX_UPLOAD_BYTES) continue;
    try {
      const inflated = inflateSync(rawStream, { maxOutputLength: Math.min(bytesLeft, MAX_UPLOAD_BYTES * 2) });
      bytesLeft -= inflated.length;
      const text = extractPdfOperators(inflated.toString('latin1')).slice(0, remaining);
      if (text) pieces.push(text);
      remaining -= text.length;
    } catch {
      // Stream may use an image codec or unsupported filter
    }
  }

  const combined = pieces.join('\n').trim().slice(0, MAX_EXTRACTED_CHARS);
  if (!combined) {
    return {
      status: 'stored_unindexed',
      text: '',
      note: 'PDF validated and stored, but no extractable text operators were decoded without external OCR.'
    };
  }
  return { status: 'extracted', text: combined, note: 'Extracted text from PDF stream.' };
}

export function extractDocumentContent({ filename, mimeType = '', contentText = null, base64Data = null }) {
  const fmt = detectAllowedFormat(filename, mimeType);
  if (!fmt) {
    return {
      ok: false,
      error: 'Unsupported document format. Allowed extensions: .md, .markdown, .txt, .json, .pdf.'
    };
  }

  let buffer = null;
  if (typeof base64Data === 'string' && base64Data.length > 0) {
    if (base64Data.length > Math.ceil(MAX_UPLOAD_BYTES * 1.4)) {
      return { ok: false, error: 'Document exceeds the 1 MB upload limit.' };
    }
    if (!/^[A-Za-z0-9+/=\r\n]+$/.test(base64Data)) {
      return { ok: false, error: 'Invalid base64 document payload.' };
    }
    buffer = Buffer.from(base64Data, 'base64');
  } else if (typeof contentText === 'string') {
    buffer = Buffer.from(contentText, 'utf8');
  } else {
    return { ok: false, error: 'Document content or file payload is required.' };
  }

  if (buffer.length > MAX_UPLOAD_BYTES) {
    return { ok: false, error: 'Document exceeds the 1 MB upload limit.' };
  }

  if (fmt.ext === 'pdf') {
    const pdf = extractPdfTextFromBuffer(buffer);
    return {
      ok: true,
      format: 'pdf',
      docType: fmt.docType,
      filename: fmt.safeName,
      mimeType: 'application/pdf',
      byteSize: buffer.length,
      extractionStatus: pdf.status,
      rawContent: '',
      extractedText: pdf.text,
      note: pdf.note
    };
  }

  let decoded = '';
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return { ok: false, error: 'Text documents must be valid UTF-8.' };
  }

  if (fmt.ext === 'json') {
    try {
      const parsed = JSON.parse(decoded);
      const pretty = JSON.stringify(parsed, null, 2).slice(0, MAX_EXTRACTED_CHARS);
      return {
        ok: true,
        format: 'json',
        docType: fmt.docType,
        filename: fmt.safeName,
        mimeType: 'application/json',
        byteSize: buffer.length,
        extractionStatus: 'extracted',
        rawContent: pretty,
        extractedText: pretty,
        note: 'Validated JSON document.'
      };
    } catch {
      return { ok: false, error: 'Invalid JSON document syntax.' };
    }
  }

  const trimmed = decoded.slice(0, MAX_EXTRACTED_CHARS);
  return {
    ok: true,
    format: fmt.ext,
    docType: fmt.docType,
    filename: fmt.safeName,
    mimeType: fmt.mimeType,
    byteSize: buffer.length,
    extractionStatus: trimmed.trim() ? 'extracted' : 'stored_unindexed',
    rawContent: trimmed,
    extractedText: trimmed,
    note: 'UTF-8 text extracted safely.'
  };
}

export function safeExternalHref(rawUrl) {
  const val = String(rawUrl || '').trim();
  if (!/^https?:\/\/[^\s]+$/i.test(val)) return null;
  try {
    const u = new URL(val);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function tokenizeSafeInlineMarkdown(text) {
  const source = String(text || '');
  const tokens = [];
  const pattern = /(`[^`\n]+`|\[([^\]\n]+)\]\(([^)\s]+)\))/g;
  let lastIndex = 0;
  for (const m of source.matchAll(pattern)) {
    if (m.index > lastIndex) {
      tokens.push({ type: 'text', value: source.slice(lastIndex, m.index) });
    }
    const full = m[0];
    if (full.startsWith('`')) {
      tokens.push({ type: 'code', value: full.slice(1, -1) });
    } else {
      const href = safeExternalHref(m[3]);
      if (href) {
        tokens.push({ type: 'link', label: m[2], href });
      } else {
        tokens.push({ type: 'text', value: m[2] });
      }
    }
    lastIndex = m.index + full.length;
  }
  if (lastIndex < source.length) {
    tokens.push({ type: 'text', value: source.slice(lastIndex) });
  }
  return tokens;
}

export function parseSafeMarkdownBlocks(markdown) {
  const lines = String(markdown || '').replaceAll('\r\n', '\n').split('\n');
  const blocks = [];
  let inCode = false;
  let codeLines = [];
  let codeLang = '';
  let listItems = [];

  function flushList() {
    if (listItems.length) {
      blocks.push({ type: 'list', items: listItems });
      listItems = [];
    }
  }

  for (const line of lines) {
    if (line.startsWith('```')) {
      flushList();
      if (!inCode) {
        inCode = true;
        codeLang = line.slice(3).trim().slice(0, 32);
        codeLines = [];
      } else {
        blocks.push({ type: 'code', lang: codeLang, value: codeLines.join('\n') });
        inCode = false;
        codeLang = '';
        codeLines = [];
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }
    const heading = line.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      flushList();
      blocks.push({ type: 'heading', level: heading[1].length, text: heading[2] });
      continue;
    }
    const bullet = line.match(/^[-*]\s+(.*)$/);
    if (bullet) {
      listItems.push(bullet[1]);
      continue;
    }
    const quote = line.match(/^>\s+(.*)$/);
    if (quote) {
      flushList();
      blocks.push({ type: 'quote', text: quote[1] });
      continue;
    }
    if (!line.trim()) {
      flushList();
      continue;
    }
    flushList();
    blocks.push({ type: 'paragraph', text: line });
  }
  flushList();
  if (inCode) {
    blocks.push({ type: 'code', lang: codeLang, value: codeLines.join('\n') });
  }
  return blocks;
}
