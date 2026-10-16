import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { executeCandidate } from '../scripted.js';
type Execution = Awaited<ReturnType<typeof executeCandidate>>;

// A previously unavailable executor cannot be treated as a business verdict.
// Preserve its exact bytes and permit an explicit retry of the same candidate.
export async function readEvaluationForResume(path: string,
  validate: (bytes: Buffer) => Promise<Execution>): Promise<Execution | undefined> {
  let bytes: Buffer;
  try { bytes = await readFile(path); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
  const execution = await validate(bytes);
  if (execution.verdict !== 'infrastructure_error') return execution;
  const history = join(dirname(path), 'execution-history'); await mkdir(history, { recursive: true });
  const preserved = join(history, createHash('sha256').update(bytes).digest('hex') + '.json');
  try { await writeFile(preserved, bytes, { flag: 'wx' }); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    if (!(await readFile(preserved)).equals(bytes)) throw new Error('Preserved executor failure was changed');
  }
  return undefined;
}
