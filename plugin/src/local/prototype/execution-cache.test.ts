import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readEvaluationForResume } from './execution-cache.js';
import type { executeCandidate } from '../scripted.js';
type Execution = Awaited<ReturnType<typeof executeCandidate>>;

test('unavailable private execution is preserved; successful retry is reused and tampering blocks recovery', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agentbounty-execution-resume-')); const path = join(dir, 'execution.json');
  const candidateHash = 'sha256:' + '1'.repeat(64);
  // Cache unit fixtures exercise state selection, not measured executions.
  const unavailable = Buffer.from(JSON.stringify({ verdict: 'infrastructure_error', candidateHash, diagnostic: 'image unavailable' }));
  const validate = async (bytes: Buffer) => {
    const value = JSON.parse(bytes.toString('utf8'));
    assert.equal(value.candidateHash, candidateHash, 'same committed candidate required');
    return value as Execution;
  };
  try {
    assert.equal(await readEvaluationForResume(path, validate), undefined);
    await writeFile(path, unavailable);
    assert.equal(await readEvaluationForResume(path, validate), undefined);
    const history = join(dir, 'execution-history');
    const preserved = join(history, createHash('sha256').update(unavailable).digest('hex') + '.json');
    assert((await readFile(preserved)).equals(unavailable));
    assert((await readFile(path)).equals(unavailable));
    assert.equal(await readEvaluationForResume(path, validate), undefined);
    assert.equal((await readdir(history)).length, 1);
    await writeFile(path, JSON.stringify({ verdict: 'pass', candidateHash }));
    assert.equal((await readEvaluationForResume(path, validate))?.verdict, 'pass');
    assert((await readFile(preserved)).equals(unavailable));
    await writeFile(path, JSON.stringify({ verdict: 'pass', candidateHash: 'changed' }));
    await assert.rejects(readEvaluationForResume(path, validate), /same committed candidate/);
    assert((await readFile(preserved)).equals(unavailable));
  } finally { await rm(dir, { recursive: true, force: true }); }
});
