import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, stat, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { keccak256 } from 'viem';
import { openSource, sealSource } from './sealed-source.js';

test('source encryption preserves exact bytes, isolates versions and rejects tampering', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ab-source-'));
  const id = randomUUID(), source = Buffer.from('# 作答\r\ndef solve(x): return x\r\n');
  const bytes = await sealSource(id, source, root);
  assert.notDeepEqual(bytes, source);
  assert.notDeepEqual(await sealSource(id, source, root), bytes);
  assert.deepEqual(await openSource(id, bytes, root), source);
  await assert.rejects(openSource(randomUUID(), bytes, root));
  await assert.rejects(openSource(id, Buffer.from('changed'), root));
  const path = join(root, id, keccak256(bytes));
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  const secret = await readFile(path); secret[59] ^= 1; await writeFile(path, secret);
  await assert.rejects(openSource(id, bytes, root));
});
