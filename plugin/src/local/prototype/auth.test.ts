import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import type { DeploymentManifest } from '../manifest.js';
import { AuthStore, bodyHash, canonicalJson, challengeMessage } from './auth.js';
import { PrototypeError, type Challenge, type SignedRequest } from './types.js';

const account = privateKeyToAccount(generatePrivateKey());
const provider = privateKeyToAccount(generatePrivateKey());
const manifest = { environmentId: '00000000-0000-4000-8000-000000000001', chainId: 31337,
  escrowAddress: '0x0000000000000000000000000000000000000001',
  roles: { client: account.address, provider: provider.address, evaluator: '0x0000000000000000000000000000000000000002', treasury: '0x0000000000000000000000000000000000000003' } } as DeploymentManifest;
const expected = { action: 'tasks.prepare', jobId: '0', roles: ['client'] };
const data = { templateId: 'dedupe-stable-v1', requestId: 'test-request-001' };
async function withStore(check: (store: AuthStore, path: string, time: { value: number }) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'agentbounty-auth-unit-')); const time = { value: 1000 };
  const path = join(dir, 'auth.json');
  try { await check(new AuthStore(path, manifest, () => time.value), path, time); }
  finally { await rm(dir, { recursive: true }); }
}
const issue = (store: AuthStore, requestId = data.requestId, value: unknown = data) => store.issue({ address: account.address, jobId: '0', action: 'tasks.prepare', requestId, bodyHash: bodyHash(value) });
async function signed(challenge: Challenge, value = data): Promise<SignedRequest> {
  return { auth: { challengeId: challenge.challengeId, address: account.address, signature: await account.signMessage({ message: challenge.message }) }, data: value };
}
const hasCode = (code: string) => (error: unknown) => error instanceof PrototypeError && error.code === code;

test('canonical JSON binds key order consistently and rejects non-JSON primitives', () => {
  assert.equal(canonicalJson({ z: [3, { y: false, x: null }], a: 1 }), '{"a":1,"z":[3,{"x":null,"y":false}]}');
  assert.equal(bodyHash({ b: 2, a: 1 }), bodyHash({ a: 1, b: 2 }));
  assert.notEqual(bodyHash([1, 2]), bodyHash([2, 1]));
  for (const value of [undefined, NaN, Infinity, 1n, new Date(), { a: undefined }]) assert.throws(() => canonicalJson(value), hasCode('INVALID_INPUT'));
});
test('EIP-191 message freezes all scope fields and durable nonces survive restart', async () => withStore(async (store, path, time) => {
  const challenge = await issue(store); assert.equal(challenge.message, challengeMessage(challenge));
  for (const field of ['address', 'environmentId', 'chainId', 'escrowAddress', 'jobId', 'action', 'requestId', 'bodyHash', 'nonce', 'expiresAt']) assert.match(challenge.message, new RegExp('\n' + field + '='));
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  const restarted = new AuthStore(path, manifest, () => time.value);
  assert.deepEqual(await issue(restarted), challenge);
  const second = await issue(restarted, 'test-request-002'); assert.equal(BigInt(second.nonce), BigInt(challenge.nonce) + 1n);
}));
test('changed request body, action, job, role and signer fail before consuming nonce', async () => withStore(async store => {
  const challenge = await issue(store); const request = await signed(challenge);
  await assert.rejects(store.begin({ ...request, data: { ...data, templateId: 'merge-intervals-v1' } }, expected), hasCode('FORBIDDEN'));
  await assert.rejects(store.begin(request, { ...expected, action: 'runs.start' }), hasCode('FORBIDDEN'));
  await assert.rejects(store.begin(request, { ...expected, jobId: '1' }), hasCode('FORBIDDEN'));
  await assert.rejects(store.begin(request, { ...expected, roles: ['provider'] }), hasCode('FORBIDDEN'));
  await assert.rejects(store.begin({ ...request, auth: { ...request.auth, signature: await provider.signMessage({ message: challenge.message }) } }, expected), hasCode('UNAUTHORIZED'));
  const lease = await store.begin(request, expected); assert.equal(lease.replay, undefined);
  await lease.finish({ status: 200, body: { preparationId: 'ready' } });
}));
test('same requestId cannot be rebound and parallel consumption admits only one action', async () => withStore(async store => {
  const challenge = await issue(store);
  await assert.rejects(issue(store, data.requestId, { templateId: 'merge-intervals-v1' }), hasCode('UNAUTHORIZED'));
  const request = await signed(challenge); const attempts = await Promise.allSettled([store.begin(request, expected), store.begin(request, expected)]);
  const success = attempts.filter(result => result.status === 'fulfilled'); assert.equal(success.length, 1);
  const rejected = attempts.find(result => result.status === 'rejected'); assert(rejected?.status === 'rejected'); assert(hasCode('REQUEST_IN_PROGRESS')(rejected.reason));
  const lease = (success[0] as PromiseFulfilledResult<Awaited<ReturnType<AuthStore['begin']>>>).value;
  await lease.finish({ status: 200, body: { result: 'one-action' } });
}));
test('done response is replayed after restart and expiry without a new nonce or work', async () => withStore(async (store, path, time) => {
  const challenge = await issue(store); const request = await signed(challenge); const response = { status: 200, body: { runId: 'one-run' } };
  const lease = await store.begin(request, expected); await lease.finish(response); time.value += 130000;
  const restarted = new AuthStore(path, manifest, () => time.value);
  assert.deepEqual((await restarted.begin(request, expected)).replay, response);
  assert.equal((await issue(restarted)).nonce, challenge.nonce);
}));
test('unused expired challenge rejects old signature and obtains a fresh monotonic nonce', async () => withStore(async (store, _path, time) => {
  const challenge = await issue(store); const request = await signed(challenge); time.value += 120000;
  await assert.rejects(store.begin(request, expected), hasCode('UNAUTHORIZED'));
  const next = await issue(store); assert.notEqual(next.challengeId, challenge.challengeId); assert.equal(BigInt(next.nonce), BigInt(challenge.nonce) + 1n);
  await assert.rejects(store.begin(request, expected), hasCode('UNAUTHORIZED'));
}));
test('pending run acceptance recovers original result without rerunning the action', async () => withStore(async (store, path, time) => {
  const challenge = await issue(store); const request = await signed(challenge); await store.begin(request, expected);
  const restarted = new AuthStore(path, manifest, () => time.value); let lookups = 0;
  const response = { status: 200, body: { runId: 'original-run' } };
  assert.deepEqual((await restarted.begin(request, expected, async c => { lookups++; assert.equal(c.requestId, data.requestId); return response; })).replay, response);
  assert.deepEqual((await restarted.begin(request, expected, async () => { lookups++; return null; })).replay, response);
  assert.equal(lookups, 1); assert.equal(JSON.parse(await readFile(path, 'utf8')).requests[data.requestId].status, 'done');
}));
test('pending unknown request remains blocked and modified deployment rejects old authorization', async () => withStore(async (store, path, time) => {
  const challenge = await issue(store); const request = await signed(challenge); await store.begin(request, expected);
  await assert.rejects(new AuthStore(path, manifest, () => time.value).begin(request, expected, async () => null), hasCode('REQUEST_IN_PROGRESS'));
  const other = { ...manifest, escrowAddress: '0x0000000000000000000000000000000000000004' } as DeploymentManifest;
  await assert.rejects(new AuthStore(path, other, () => time.value).begin(request, expected), hasCode('FORBIDDEN'));
  await assert.rejects(new AuthStore(path, { ...manifest, environmentId: '00000000-0000-4000-8000-000000000002' }).begin(request, expected), hasCode('CHAIN_MISMATCH'));
}));
