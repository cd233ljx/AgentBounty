import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { atomicJson, readJson, acquire } from './journal.js';

async function temporary(check: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'agentbounty-prototype-journal-'));
  try { await check(dir); } finally { await rm(dir, { recursive: true }); }
}

test('atomic journal replacement preserves complete bigint values with private permissions', async () => temporary(async dir => {
  const path = join(dir, 'nested', 'journal.json');
  await atomicJson(path, { hash: 'original', nonce: 7, budget: 100000000n });
  assert.deepEqual(await readJson(path), { hash: 'original', nonce: 7, budget: '100000000' });
  await atomicJson(path, { hash: 'original', nonce: 7, state: 'confirmed' });
  assert.deepEqual(await readJson(path), { hash: 'original', nonce: 7, state: 'confirmed' });
  assert.equal((await stat(path)).mode & 0o777, 0o600);
}));

test('an active process owns the scope until explicitly released', async () => temporary(async dir => {
  const path = join(dir, 'scope.lock'); const release = await acquire(path, 'first-run');
  await assert.rejects(acquire(path, 'second-run'), /already owned/);
  assert.equal((await readJson<{ runId: string }>(path)).runId, 'first-run');
  await release(); const secondRelease = await acquire(path, 'second-run'); await secondRelease();
}));

test('a dead owner permits a new scope mutex while preserving its transaction journal', async () => temporary(async dir => {
  const lock = join(dir, 'scope.lock'); const journal = join(dir, 'transactions.json');
  await atomicJson(journal, { hash: '0xoriginal', nonce: 13, state: 'broadcasting' });
  const original = await readFile(journal);
  await atomicJson(lock, { runId: 'terminated-run', pid: 99999999 });
  const release = await acquire(lock, 'restarted-run');
  assert.equal((await readJson<{ runId: string }>(lock)).runId, 'restarted-run');
  assert((await readFile(journal)).equals(original)); await release();
}));

test('an unreadable owner is not silently treated as a stale mutex', async () => temporary(async dir => {
  const lock = join(dir, 'scope.lock'); await writeFile(lock, '{');
  await assert.rejects(acquire(lock, 'unknown'), SyntaxError);
  assert.equal(await readFile(lock, 'utf8'), '{');
}));
