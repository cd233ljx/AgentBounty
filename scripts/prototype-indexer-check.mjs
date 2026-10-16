import assert from 'node:assert/strict';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadDeployment } from '../plugin/dist/local/manifest.js';
import { LocalWalletAdapter } from '../plugin/dist/local/wallet.js';
import { LocalIndexer } from '../plugin/dist/local/prototype/indexer.js';

// Serial harness only: snapshot/revert discards solely the test's newly created Open job.
const root = resolve(import.meta.dirname, '..');
const out = resolve(root, 'evidence/m4-20261011-prototype/indexer');
const stateDir = resolve(root, '.runtime/prototype-indexer-check', randomUUID());
await mkdir(out, { recursive: true });
await mkdir(stateDir, { recursive: true });
const { manifest, abis } = await loadDeployment();
const wallet = await LocalWalletAdapter.fromManifest({ role: 'client' });
const backend = wallet.publicClient;
const state = resolve(stateDir, 'index.json');
const observations = [];
const initial = new LocalIndexer(state, manifest, abis.escrow, backend);
await initial.sync();
const original = await initial.events('0', 100);
const replayed = await initial.events('0', 100);
assert.deepEqual(replayed.events.map(event => event.id), original.events.map(event => event.id));
observations.push({ name: 'same canonical log sync is idempotent', passed: true, returnedEvents: original.events.length });
const restarted = new LocalIndexer(state, manifest, abis.escrow, backend);
const afterRestart = await restarted.events('0', 100);
assert.deepEqual(afterRestart.events.map(event => event.id), original.events.map(event => event.id));
observations.push({ name: 'checkpoint survives new indexer process instance', passed: true });
await unlink(state); // Sole disposable cache created by this test; chain and original archives remain.
const rebuilt = await new LocalIndexer(state, manifest, abis.escrow, backend).events('0', 100);
assert.deepEqual(rebuilt.events.map(event => event.id), original.events.map(event => event.id));
observations.push({ name: 'removed test cache rebuilds from actual deployment logs', passed: true });

const snapshot = await backend.request({ method: 'evm_snapshot' });
let originalRestored = false;
try {
  const block = await backend.getBlock();
  const submission = await wallet.createJob({ expiredAt: block.timestamp + 3600n,
    description: '0x' + 'a4'.repeat(32) });
  const receipt = await wallet.waitForReceipt(submission);
  const indexed = new LocalIndexer(state, manifest, abis.escrow, backend);
  await indexed.sync();
  const beforeRevert = await indexed.events('0', 100);
  assert(beforeRevert.events.some(event => event.transactionHash === submission.transactionHash));
  assert.equal(await backend.request({ method: 'evm_revert', params: [snapshot] }), true);
  originalRestored = true;
  const recovered = new LocalIndexer(state, manifest, abis.escrow, backend);
  const sync = await recovered.sync();
  const afterRevert = await recovered.events('0', 100);
  assert.equal(sync.rebuilt, true);
  assert(!afterRevert.events.some(event => event.transactionHash === submission.transactionHash));
  assert(afterRevert.events.some(event => event.type === 'index:reset'));
  observations.push({ name: 'actual Anvil rollback invalidates checkpoint and removes orphan log', passed: true,
    orphanTransactionHash: submission.transactionHash, originalBlock: receipt.blockNumber.toString(), sync });
  await writeFile(resolve(out, 'rollback-observation.json'), JSON.stringify({ before: beforeRevert, after: afterRevert }, null, 2) + '\n');
} finally {
  if (!originalRestored) await backend.request({ method: 'evm_revert', params: [snapshot] });
}
const finalJobCount = await backend.readContract({ address: manifest.escrowAddress, abi: abis.escrow, functionName: 'jobCount' });
const summary = { finishedAt: new Date().toISOString(), environmentId: manifest.environmentId,
  checks: observations.length, passed: observations.length, observations, finalJobCount: finalJobCount.toString(),
  note: 'Real localhost RPC logs and a disposable index cache. Snapshot discards only the test-created Open job; no business run, data volume or archive removed.' };
await writeFile(resolve(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify(summary));
