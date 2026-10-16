import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeEventTopics, encodeAbiParameters, type Abi, type Address, type Hash } from 'viem';
import { PROJECT_ROOT, type DeploymentManifest } from '../manifest.js';
import { LocalIndexer, type IndexBackend } from './indexer.js';
import { PrototypeError } from './types.js';

const h = (n: number) => ('0x' + n.toString(16).padStart(64, '0')) as Hash;
const escrow = '0x0000000000000000000000000000000000000001' as Address;
const manifest = { environmentId: '00000000-0000-4000-8000-000000000001', escrowAddress: escrow, deployBlock: '1' } as DeploymentManifest;
type Log = Awaited<ReturnType<IndexBackend['getLogs']>>[number];
class Chain implements IndexBackend {
  head = 3n; blocks = new Map([[1n, h(101)], [2n, h(102)], [3n, h(103)]]); logs: Log[] = []; queries: { fromBlock: bigint; toBlock: bigint }[] = [];
  replaceHeadDuringLogs = false;
  async getBlock(input?: { blockNumber: bigint }) { const number = input?.blockNumber ?? this.head; return { number, hash: this.blocks.get(number) ?? null, timestamp: 1000n + number }; }
  async getLogs(input: { address: Address; fromBlock: bigint; toBlock: bigint }) {
    this.queries.push(input); if (this.replaceHeadDuringLogs) this.blocks.set(this.head, h(999));
    return this.logs.filter(log => log.blockNumber !== null && log.blockNumber >= input.fromBlock && log.blockNumber <= input.toBlock);
  }
}
async function fixture(check: (index: LocalIndexer, chain: Chain, path: string, abi: Abi) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'agentbounty-index-unit-'));
  const abi = JSON.parse(await readFile(join(PROJECT_ROOT, 'packages/shared/abi/AgenticJobEscrow.json'), 'utf8')) as Abi;
  const chain = new Chain(); const path = join(dir, 'index.json');
  try { await check(new LocalIndexer(path, manifest, abi, chain), chain, path, abi); }
  finally { await rm(dir, { recursive: true }); }
}
function workLog(abi: Abi, jobId = 1n, blockNumber = 2n, tx = h(201)): Log {
  return { address: escrow, blockNumber, blockHash: h(100 + Number(blockNumber)), transactionHash: tx, logIndex: 0,
    data: encodeAbiParameters([{ type: 'bytes32' }], [h(301)]), topics: encodeEventTopics({ abi, eventName: 'WorkSubmitted', args: { jobId } }) as Hash[] };
}
const hasCode = (code: string) => (error: unknown) => error instanceof PrototypeError && error.code === code;

test('compiled ABI log decode deduplicates transaction/logIndex and preserves job scope', async () => fixture(async (index, chain, _path, abi) => {
  const log = workLog(abi); chain.logs = [log, log, { ...log, address: '0x0000000000000000000000000000000000000002' }, { ...log, topics: [h(555)], transactionHash: h(202) }];
  const result = await index.events(); assert.equal(result.events.length, 1); const event = result.events[0];
  assert.equal(event.type, 'WorkSubmitted'); assert.equal(event.jobId, '1'); assert.equal(event.data.deliverable, h(301)); assert.equal(event.id, h(201) + ':0');
  assert.equal(result.nextCursor, '1'); assert.equal(result.reset, false); assert.equal(result.sync.epoch, 1);
}));
test('checkpoint persistence avoids replay after restart and follows only new blocks', async () => fixture(async (index, chain, path, abi) => {
  chain.logs = [workLog(abi)]; await index.sync(); assert.equal(chain.queries.length, 1);
  await new LocalIndexer(path, manifest, abi, chain).sync(); assert.equal(chain.queries.length, 1);
  chain.head = 4n; chain.blocks.set(4n, h(104)); chain.logs.push(workLog(abi, 2n, 4n, h(202)));
  const restarted = new LocalIndexer(path, manifest, abi, chain); const result = await restarted.events('1');
  assert.deepEqual(chain.queries.at(-1), { address: escrow, fromBlock: 4n, toBlock: 4n });
  assert.equal(result.events.length, 1); assert.equal(result.events[0].jobId, '2'); assert.equal(result.nextCursor, '2');
}));
test('canonical hash replacement rebuilds stale chain facts and emits reset even for a job filter', async () => fixture(async (index, chain, _path, abi) => {
  chain.logs = [workLog(abi)]; await index.sync();
  await index.appendSigned({ id: 'signed:notice', type: 'agent:ready', jobId: '1', data: { message: 'ready' } });
  await index.appendSigned({ id: 'signed:receipt', type: 'job:submitted', jobId: '1', transactionHash: h(201), data: {} });
  chain.blocks.set(3n, h(777)); chain.logs = [workLog(abi, 2n, 2n, h(203))];
  const result = await index.events('3', 100, '1'); assert.equal(result.reset, true); assert.equal(result.sync.epoch, 2);
  assert.deepEqual(result.events.map(event => event.type), ['index:reset']); assert.equal(result.events[0].data.restartCursor, '0');
  const all = await index.events(); assert.deepEqual(all.events.map(event => event.id), ['signed:notice', 'reset:2', h(203) + ':0']);
  assert(!all.events.some(event => event.id === h(201) + ':0' || event.id === 'signed:receipt'));
  assert(all.events.every(event => event.id === 'signed:notice' || event.seq > 3));
}));
test('head rewind rebuilds from deployment and keeps cursor monotonic', async () => fixture(async (index, chain, _path, abi) => {
  chain.logs = [workLog(abi, 1n, 3n)]; await index.sync(); chain.head = 1n; chain.logs = [];
  const result = await index.events('1'); assert.equal(result.reset, true); assert.equal(result.events[0].seq, 2); assert.equal(result.sync.blockNumber, '1');
  assert.equal((await index.events()).events.some(event => event.type === 'WorkSubmitted'), false);
}));
test('signed notices are idempotent and cannot masquerade as RPC chain events', async () => fixture(async index => {
  const input = { id: 'signed:one', type: 'agent:ready', jobId: '1', data: { message: 'ready' } };
  const first = await index.appendSigned(input); const second = await index.appendSigned(input);
  assert.deepEqual(second, first); assert.equal(first.source, 'signed'); assert.equal((await index.events()).events.length, 1);
}));
test('invalid cursors, limits and job filters fail before any RPC access', async () => fixture(async (index, chain) => {
  for (const [cursor, limit, job] of [['-1', 10, undefined], ['1.5', 10, undefined], ['9007199254740992', 10, undefined], ['0', 0, undefined], ['0', 101, undefined], ['0', 1.2, undefined], ['0', 10, '-1'], ['0', 10, 'x']] as const) {
    await assert.rejects(index.events(cursor, limit, job), hasCode('INVALID_INPUT'));
  }
  assert.equal(chain.queries.length, 0);
}));
test('replaced sampled head never commits an inconsistent checkpoint', async () => fixture(async (index, chain, path, abi) => {
  chain.logs = [workLog(abi)]; chain.replaceHeadDuringLogs = true;
  await assert.rejects(index.sync(), hasCode('CHAIN_MISMATCH'));
  await assert.rejects(readFile(path), (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT');
  chain.replaceHeadDuringLogs = false; assert.equal((await index.events()).events.length, 1);
}));
test('indexes cannot be reused with a different deployment', async () => fixture(async (index, chain, path, abi) => {
  await index.sync();
  await assert.rejects(new LocalIndexer(path, { ...manifest, environmentId: '00000000-0000-4000-8000-000000000002' }, abi, chain).sync(), hasCode('CHAIN_MISMATCH'));
  await assert.rejects(new LocalIndexer(path, { ...manifest, escrowAddress: '0x0000000000000000000000000000000000000002' }, abi, chain).sync(), hasCode('CHAIN_MISMATCH'));
}));
