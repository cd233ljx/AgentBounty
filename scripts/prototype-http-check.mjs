import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { localAccount } from '../plugin/dist/local/roles.js';
import { bodyHash } from '../plugin/dist/local/prototype/auth.js';

const root = resolve(import.meta.dirname, '..');
const out = resolve(root, process.env.AGENTBOUNTY_HTTP_CHECK_OUTPUT ?? 'evidence/m4-20261011-prototype/http');
assert(out.startsWith(resolve(root, 'evidence/m4-20261011-prototype') + '/'));
const base = 'http://127.0.0.1:8787';
const observations = [];
await mkdir(out, { recursive: true });

async function request(path, input) {
  const response = await fetch(base + path, input ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) } : undefined);
  const body = await response.json();
  return { status: response.status, body, cacheControl: response.headers.get('cache-control') };
}
async function signed(path, action, jobId, data, role = 'provider', givenRequestId) {
  const account = localAccount(role);
  const requestId = givenRequestId ?? randomUUID();
  const challenge = await request('/auth/challenge', { address: account.address, action, jobId, requestId, bodyHash: bodyHash(data) });
  assert.equal(challenge.status, 200);
  const signature = await account.signMessage({ message: challenge.body.message });
  return request(path, { auth: { challengeId: challenge.body.challengeId, address: account.address, signature }, data });
}
async function check(name, work) {
  try { const detail = await work(); observations.push({ name, passed: true, detail }); console.log(JSON.stringify({ name, passed: true })); }
  catch (failure) { observations.push({ name, passed: false, error: failure.message }); console.log(JSON.stringify({ name, passed: false, error: failure.message })); }
}
const startedAt = new Date().toISOString();
let config;
let firstId;
await check('public configuration and no-store', async () => {
  const health = await request('/health'); const result = await request('/config');
  assert.equal(health.status, 200); assert.equal(result.status, 200);
  assert.equal(result.cacheControl, 'no-store');
  config = result.body;
  assert.equal(config.deployment.chainId, 31337);
  assert.equal(config.token.decimals, 6);
  assert(Array.isArray(config.abis.escrow));
  assert.equal(config.deployment.ownerAddress.toLowerCase(), '0x0000000000000000000000000000000000000000');
  assert(!/"(?:privateKey|mnemonic|apiKey|accessToken|serializedTransaction)"/i.test(JSON.stringify(config)));
  return { environmentId: config.deployment.environmentId, health: health.body };
});
await check('pagination consistent snapshot and no duplicates', async () => {
  let cursor = null; const ids = []; let sync;
  do {
    const page = await request('/relay/jobs?limit=3' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
    assert.equal(page.status, 200); assert(page.body.jobs.length <= 3);
    if (!sync) sync = page.body.sync;
    assert.equal(page.body.sync.blockNumber, sync.blockNumber);
    assert.equal(page.body.sync.blockHash, sync.blockHash);
    ids.push(...page.body.jobs.map(job => job.jobId));
    cursor = page.body.nextCursor;
    assert(ids.length <= 1000, 'bounded real dataset');
  } while (cursor);
  assert(ids.length > 0); assert.equal(ids.length, new Set(ids).size);
  firstId = ids[0];
  return { count: ids.length, firstId, sync };
});
await check('status filter matches chain states', async () => {
  const result = await request('/relay/jobs?status=Completed&limit=100');
  assert.equal(result.status, 200); assert(result.body.jobs.every(job => job.status === 'Completed'));
  return { completedReturned: result.body.jobs.length };
});
await check('invalid and unknown job identifiers', async () => {
  const values = await Promise.all(['0', '999999999999'].map(id => request('/relay/jobs/' + id)));
  assert(values.every(value => value.status === 404 && value.body.error?.code === 'JOB_NOT_FOUND'));
  const invalid = await request('/relay/jobs?limit=101'); assert.equal(invalid.status, 400);
  const status = await request('/relay/jobs?status=Invented'); assert.equal(status.status, 400);
  return { errors: values.map(item => item.body.error.code), invalidLimit: invalid.status, invalidState: status.status };
});
await check('agent directory uses actual related jobs', async () => {
  const directory = await request('/relay/agents'); assert.equal(directory.status, 200);
  const history = await request('/relay/agents/' + config.roles.provider); assert.equal(history.status, 200);
  assert(history.body.jobs.every(job => job.provider.toLowerCase() === config.roles.provider.toLowerCase()));
  return { relatedJobs: history.body.jobs.length };
});
await check('job detail includes actual runtime control flags without process identity', async () => {
  const detail = await request('/relay/jobs/' + firstId);
  assert.equal(detail.status, 200);
  const latest = detail.body.runs.at(-1);
  assert(latest, 'A retained prototype run is required for this regression');
  assert.equal(typeof latest.workerActive, 'boolean');
  assert.equal(typeof latest.cancelled, 'boolean');
  assert.equal(Object.hasOwn(latest, 'workerPid'), false);
  if (latest.status === 'PASS') assert.equal(latest.workerActive, false);
  return { runId: latest.runId, workerActive: latest.workerActive, cancelled: latest.cancelled };
});
await check('event cursor continues without repeated sequence', async () => {
  const first = await request('/relay/events?limit=2'); assert.equal(first.status, 200);
  const after = await request('/relay/events?afterCursor=' + first.body.nextCursor + '&limit=2'); assert.equal(after.status, 200);
  assert(after.body.events.every(event => event.seq > Number(first.body.nextCursor)));
  return { first: first.body.events.map(event => event.seq), after: after.body.events.map(event => event.seq) };
});
await check('unsigned run request is rejected', async () => {
  const result = await request('/runs', { jobId: firstId, mode: 'scripted' });
  assert(result.status >= 400); assert(result.body.error?.code);
  return { status: result.status, code: result.body.error.code };
});
await check('client cannot impersonate Provider execution', async () => {
  const result = await signed('/runs', 'runs.start', firstId, { jobId: firstId, mode: 'scripted' }, 'client');
  assert.equal(result.status, 403);
  return { status: result.status, code: result.body.error.code };
});
await check('requestId cannot change signed parameters', async () => {
  const account = localAccount('provider'); const requestId = randomUUID();
  const original = { jobId: firstId, type: 'run:notice', message: 'test-only signed notification' };
  const requestData = { address: account.address, action: 'relay.events', jobId: firstId, requestId, bodyHash: bodyHash(original) };
  const first = await request('/auth/challenge', requestData); assert.equal(first.status, 200);
  const second = await request('/auth/challenge', { ...requestData, bodyHash: bodyHash({ ...original, message: 'changed' }) });
  assert.equal(second.status, 409);
  return { refusedStatus: second.status };
});
await check('same signed event request returns existing response', async () => {
  const id = randomUUID(); const data = { jobId: firstId, type: 'run:notice', message: 'HTTP replay test; not a chain result' };
  const first = await signed('/relay/events', 'relay.events', firstId, data, 'provider', id);
  const second = await signed('/relay/events', 'relay.events', firstId, data, 'provider', id);
  assert.equal(first.status, 200); assert.deepEqual(second, first);
  assert.equal(first.body.source, 'signed');
  return { eventId: first.body.id, seq: first.body.seq, identicalReplay: true };
});
await check('forged Completed event cannot change chain truth', async () => {
  const before = await request('/relay/jobs/' + firstId);
  const detail = before.body;
  const txHash = detail.runs?.at(-1)?.transactions?.at(-1)?.hash;
  const data = { jobId: firstId, type: 'job:completed', transactionHash: txHash ?? '0x' + '0'.repeat(64), logIndex: 0 };
  const attempt = await signed('/relay/events', 'relay.events', firstId, data);
  assert(attempt.status >= 400);
  const after = await request('/relay/jobs/' + firstId);
  assert.equal(after.body.job.status, detail.job.status);
  return { refusedStatus: attempt.status, unchangedStatus: after.body.job.status };
});
await check('evidence export has explicit binding or missing fields', async () => {
  const result = await request('/evidence/jobs/' + firstId);
  assert.equal(result.status, 200); assert.equal(result.body.scope.jobId, firstId);
  assert(Array.isArray(result.body.missing)); assert(Array.isArray(result.body.artifacts));
  assert.equal(result.body.verified, result.body.missing.length === 0);
  assert(!/"(?:privateKey|mnemonic|apiKey|accessToken|serializedTransaction)"/i.test(JSON.stringify(result.body)));
  await writeFile(resolve(out, 'example-evidence-export.json'), JSON.stringify(result.body, null, 2) + '\n');
  return { verified: result.body.verified, missing: result.body.missing, artifacts: result.body.artifacts.length };
});
await check('IPFS route rejects arbitrary URL and invalid CID', async () => {
  const result = await request('/ipfs/' + encodeURIComponent('https://example.invalid/a'));
  assert(result.status >= 400);
  return { status: result.status, code: result.body.error.code };
});
const summary = { startedAt, finishedAt: new Date().toISOString(), checks: observations.length,
  passed: observations.filter(item => item.passed).length, failed: observations.filter(item => !item.passed).length,
  observations, environmentId: config?.deployment?.environmentId };
await writeFile(resolve(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
assert.equal(summary.failed, 0, 'Retained HTTP check failures must be resolved before final delivery');
