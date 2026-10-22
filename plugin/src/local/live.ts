import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runDemo } from './scripted.js';
import { templateIdSchema } from './demo-schema.js';

async function main() {
  const [scenario = 'all', template, ...extra] = process.argv.slice(2);
  if (extra.length || !['all', 'success'].includes(scenario) || (scenario === 'all' && template)) {
    throw new Error('Usage: live all|success [dedupe-stable-v1|merge-intervals-v1]');
  }
  const templates = scenario === 'all' ? ['dedupe-stable-v1', 'merge-intervals-v1'] : [templateIdSchema.parse(template ?? 'dedupe-stable-v1')];
  let rejected = false;
  for (const id of templates) {
    const dir = await runDemo(id, 'success', 'live');
    const { readFile } = await import('node:fs/promises');
    const { runSchema } = await import('./demo-schema.js');
    const record = runSchema.parse(JSON.parse(await readFile(`${dir}/evidence.json`, 'utf8')));
    if (record.verification?.verdict !== 'pass') rejected = true;
  }
  if (rejected) throw new Error('Live delivery was independently rejected and refunded; see the retained actual results');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
}
