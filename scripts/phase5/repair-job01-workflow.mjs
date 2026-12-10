import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

export const LEGACY_JOB_ORIGIN = 'https://www.shivpatel.in';
export const DEFAULT_TARGET_ORIGIN = 'https://studio.shivpatel.in';

export function repairJob01Workflow(workflowJson, { targetOrigin = DEFAULT_TARGET_ORIGIN } = {}) {
  const origin = new URL(targetOrigin).origin;
  const clone = structuredClone(workflowJson);
  const replaced = [];

  for (const node of clone.nodes || []) {
    const url = node?.parameters?.url;
    if (typeof url === 'string' && url.startsWith(`${LEGACY_JOB_ORIGIN}/api/job-hunter/`)) {
      const nextUrl = `${origin}${url.slice(LEGACY_JOB_ORIGIN.length)}`;
      node.parameters.url = nextUrl;
      replaced.push({ node: node.name, from: url, to: nextUrl });
    }
  }

  // Ensure zero legacy www.shivpatel.in API URLs remain
  const serialized = JSON.stringify(clone);
  if (serialized.includes(`${LEGACY_JOB_ORIGIN}/api/`)) {
    throw new Error('Legacy www.shivpatel.in API reference remained after rewrite');
  }

  return { workflow: clone, replaced };
}

const isCli = import.meta.url === `file://${process.argv[1]}`;
if (isCli) {
  const args = process.argv.slice(2);
  const idx = f => {
    const i = args.indexOf(f);
    return i !== -1 && args[i + 1] ? args[i + 1] : null;
  };
  const inputPath = idx('--input');
  const outputPath = idx('--output');
  const targetOrigin = idx('--target-origin') || DEFAULT_TARGET_ORIGIN;

  if (!inputPath || !outputPath) {
    console.log('Usage: node scripts/phase5/repair-job01-workflow.mjs --input <raw.json> --output <repaired.json> [--target-origin https://studio.shivpatel.in]');
    process.exit(0);
  }

  const raw = JSON.parse(await readFile(resolve(inputPath), 'utf8'));
  const workflow = raw.workflow || raw.data || raw;
  const { workflow: repaired, replaced } = repairJob01Workflow(workflow, { targetOrigin });
  await mkdir(dirname(resolve(outputPath)), { recursive: true });
  await writeFile(resolve(outputPath), JSON.stringify(repaired, null, 2));
  console.log(JSON.stringify({ status: 'PASS', replacedCount: replaced.length, replaced }, null, 2));
}
