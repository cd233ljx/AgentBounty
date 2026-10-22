import { z } from 'zod';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { PROJECT_ROOT } from './manifest.js';
import { jsonBytes } from './demo-schema.js';
const value: z.ZodType<unknown> = z.lazy(() => z.union([z.null(), z.boolean(), z.string().max(8192), z.number().int().safe(), z.array(value).max(1024), z.record(value)]));
const cases = z.array(z.object({ input: value, expected: value }).strict()).min(1).max(8);
export const customTaskSchema = z.object({ title: z.string().trim().min(1).max(160), description: z.string().trim().min(1).max(12000),
  initialSource: z.string().min(1).max(32768), publicCases: cases, privateCases: cases }).strict().superRefine((v, c) => {
  if (Buffer.byteLength(JSON.stringify(v)) > 100000) c.addIssue({ code: z.ZodIssueCode.custom, message: '题目和测试总大小不能超过100KB' });
});
export type CustomTask = z.infer<typeof customTaskSchema>;
export const customId = /^custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function customDirectory(id: string) { if (!customId.test(id)) throw new Error('Invalid custom task ID'); return join(PROJECT_ROOT, '.runtime/custom-tasks', id); }
export async function freezeCustomTask(input: CustomTask) {
  const task = customTaskSchema.parse(input); const id = 'custom-' + randomUUID(); const dir = customDirectory(id);
  await mkdir(join(dir, 'src'), { recursive: true, mode: 0o700 });
  const policy = JSON.parse(await readFile(join(PROJECT_ROOT, 'fixtures/python-function-repair/dedupe-stable-v1/policy.json'), 'utf8'));
  policy.templateId = id; delete policy.referenceHash; policy.notes = 'Client-defined frozen JSON cases; no reference implementation.';
  for (const suite of ['public', 'private'] as const) {
    const bytes = jsonBytes({ schemaVersion: 'agentbounty.cases.v1', templateId: id, cases: task[suite === 'public' ? 'publicCases' : 'privateCases'].map((c, i) => ({ caseId: `${suite}-${i + 1}`, ...c })) });
    policy.caseHashes[suite] = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
    await writeFile(join(dir, `${suite}-cases.json`), bytes, { flag: 'wx', mode: 0o400 });
  }
  await writeFile(join(dir, 'src/solution.py'), task.initialSource, { flag: 'wx', mode: 0o400 });
  await writeFile(join(dir, 'policy.json'), jsonBytes(policy), { flag: 'wx', mode: 0o400 });
  await writeFile(join(dir, 'description.json'), jsonBytes({ title: task.title, description: task.description }), { flag: 'wx', mode: 0o400 });
  return id;
}
