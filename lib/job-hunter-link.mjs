import { z } from 'zod';
import { limitedText } from './github-import.mjs';
import { jobUrl } from './job-hunter-view.mjs';

const linkInput = z.object({
  url: z.string().trim().max(2048).refine(jobUrl, 'Enter a valid HTTP or HTTPS job link.'),
  title: z.string().trim().min(1).max(250).optional(),
  company: z.string().trim().max(250).optional(),
  description: z.string().trim().min(1).max(16000).optional()
});

function listing(url) {
  if (url.protocol !== 'https:' || url.port) return null;
  const greenhouse = ['boards.greenhouse.io', 'job-boards.greenhouse.io'].includes(url.hostname)
    && url.pathname.match(/^\/([a-z\d_-]+)\/jobs\/(\d+)\/?$/i);
  if (greenhouse) {
    const [, board, id] = greenhouse;
    return { source: 'greenhouse', board, url: `https://boards.greenhouse.io/${board}/jobs/${id}`,
      endpoint: `https://boards-api.greenhouse.io/v1/boards/${board}/jobs/${id}` };
  }
  const lever = ['jobs.lever.co', 'jobs.eu.lever.co'].includes(url.hostname)
    && url.pathname.match(/^\/([a-z\d_-]+)\/([a-f\d-]{36})\/?$/i);
  if (lever) {
    const [, board, id] = lever;
    const region = url.hostname === 'jobs.eu.lever.co' ? '.eu' : '';
    return { source: 'lever', board, url: `https://${url.hostname}/${board}/${id}`,
      endpoint: `https://api${region}.lever.co/v0/postings/${board}/${id}?mode=json` };
  }
  return null;
}

function plainText(value) {
  return String(value ?? '').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
    .replace(/<\/?(?:p|li|br|div)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'").trim();
}

export async function jobFromLink(rawInput, fetcher = fetch) {
  const input = linkInput.parse(rawInput);
  const url = new URL(input.url);
  url.hash = '';
  const provider = listing(url);
  const canonical = provider?.url || url.href;
  if (input.title && input.description) {
    return {url: canonical, title: input.title, company: input.company || null,
      description: input.description, source: provider?.source || 'manual'};
  }
  if (!provider) return null;
  try {
    const response = await fetcher(provider.endpoint, {redirect:'error', cache:'no-store', signal:AbortSignal.timeout(8000)});
    if (!response.ok) { await response.body?.cancel(); return null; }
    const data = JSON.parse(await limitedText(response, 384000));
    const greenhouse = provider.source === 'greenhouse';
    const title = plainText(greenhouse ? data.title : data.text).slice(0,250);
    const description = plainText(greenhouse ? data.content : (data.descriptionPlain || data.description)).slice(0,16000);
    if (!title || !description) return null;
    return {url:canonical, source:provider.source, title, description,
      company:plainText(data.company_name || provider.board).slice(0,250),
      location:plainText(greenhouse ? data.location?.name : data.categories?.location).slice(0,500)};
  } catch { return null; }
}
