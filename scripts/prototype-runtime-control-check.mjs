#!/usr/bin/env node
// Actual cancel/resume, scope ownership, and persistent request idempotency.
// Run serially with other wallet writers. Services must already be running.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PROJECT_ROOT, loadDeployment } from '../plugin/dist/local/manifest.js';
import { LocalWalletAdapter } from '../plugin/dist/local/wallet.js';
import { balancesAt, verifyScriptedRun } from '../plugin/dist/local/verify-scripted.js';
import { transact } from '../plugin/dist/local/prototype/journal.js';
import { prepareTask, startRun, getRun, cancelRun, resumeRun, listRunEvents, findRunByRequestId, RUNTIME_ROOT } from '../plugin/dist/local/prototype/runtime.js';

const viem = await import(pathToFileURL(join(PROJECT_ROOT, 'plugin/node_modules/viem/_esm/index.js')).href);
const { encodeFunctionData, decodeEventLog, zeroAddress } = viem;
const output = process.env.AGENTBOUNTY_CONTROL_OUTPUT ?? 'evidence/m4-20261011-prototype/runtime-control-' + new Date().toISOString().replace(/[:.]/g, '-');
const dir = resolve(PROJECT_ROOT, output);
assert(dir.startsWith(join(PROJECT_ROOT, 'evidence/m4-20261011-prototype') + '/'), 'New M4 evidence directory required');
await mkdir(dir, { recursive: false });
const json = value => JSON.stringify(value, (_, item) => typeof item === 'bigint' ? String(item) : item, 2) + '\n';
const iso = () => new Date().toISOString();
const wait = ms => new Promise(resolvePromise => setTimeout(resolvePromise, ms));
const report = { schemaVersion: 'agentbounty.runtime-control-check.v1', startedAt: iso(), finishedAt: null, status: 'RUNNING', checks: [] };
const check = (name, data) => { report.checks.push({ name, status: 'PASS', at: iso(), ...data }); };
async function until(runId, predicate, label, timeout = 120000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { const run = await getRun(runId, { publicView: true }); if (predicate(run)) return run;
    if (run.status === 'FAIL' && run.stage !== 'Cancelled') throw new Error(label + ': worker failed'); await wait(25); }
  throw new Error(label + ': timeout');
}
try {
  const wallet = await LocalWalletAdapter.fromManifest({ role: 'client' }); const { manifest, abis } = await loadDeployment();
  report.environmentId = manifest.environmentId; const beforeBlock = await wallet.publicClient.getBlock();
  const before = await balancesAt(wallet, abis.token, beforeBlock.number);
  const prep = await prepareTask({ templateId: 'dedupe-stable-v1' });
  const fundingJournalId = randomUUID();
  const call = (method, args, jobId) => ({ to: manifest.escrowAddress, data: encodeFunctionData({ abi: abis.escrow, functionName: method, args }), ...(jobId ? { jobId } : {}) });
  const created = await transact(fundingJournalId, 'create', 'client', async () => call('createJob', [manifest.roles.provider, manifest.roles.evaluator, (await wallet.publicClient.getBlock()).timestamp + 3600n, prep.taskCommitment, zeroAddress, '0x']));
  const createdEvent = created.receipt.logs.map(item => { try { return decodeEventLog({ abi: abis.escrow, data: item.data, topics: item.topics }); } catch { return null; } }).find(item => item?.eventName === 'JobCreated');
  assert(createdEvent); const jobId = createdEvent.args.jobId;
  await transact(fundingJournalId, 'set-budget', 'client', async () => call('setBudget', [jobId, 100000000n, '0x'], jobId));
  await transact(fundingJournalId, 'approve', 'client', async () => ({ to: manifest.tokenAddress, jobId, data: encodeFunctionData({ abi: abis.token, functionName: 'approve', args: [manifest.escrowAddress, 100000000n] }) }));
  await transact(fundingJournalId, 'fund', 'client', async () => call('fund', [jobId, 100000000n, '0x'], jobId));
  const scope = { environmentId: manifest.environmentId, chainId: 31337, escrowAddress: manifest.escrowAddress, jobId: String(jobId) };
  const input = { scope, mode: 'scripted', requestId: randomUUID(), preparationId: prep.preparationId };
  const first = await startRun(input); report.runId = first.runId; report.jobId = String(jobId);
  const replay = await startRun(input); assert.equal(replay.runId, first.runId);
  assert.equal((await findRunByRequestId(input.requestId)).runId, first.runId);
  assert.equal(JSON.parse(await readFile(join(RUNTIME_ROOT, first.runId, 'runtime.json'), 'utf8')).startedWorkers, 1);
  check('same requestId returns the durable run and starts one worker', { runId: first.runId });
  await assert.rejects(startRun({ ...input, mode: 'live' }), error => error.code === 'INVALID_INPUT');
  await assert.rejects(startRun({ ...input, preparationId: randomUUID() }), error => error.code === 'INVALID_INPUT');
  check('requestId cannot be reused with another mode or preparation', {});
  await assert.rejects(startRun({ ...input, requestId: randomUUID() }), error => error.code === 'REQUEST_IN_PROGRESS');
  check('same active scope rejects a second worker', { jobId: String(jobId) });
  await assert.rejects(startRun({ ...input, scope: { ...scope, chainId: 1 }, requestId: randomUUID() }), error => error.code === 'CHAIN_MISMATCH');
  check('wrong chain scope cannot start computation', {});
  await assert.rejects(cancelRun(first.runId, { address: manifest.roles.evaluator, requestId: randomUUID() }), error => error.code === 'FORBIDDEN');
  check('evaluator cannot cancel provider computation', {});
  const generating = await until(first.runId, run => run.stage === 'Generating', 'generation window');
  const cancelAt = iso(); const cancelled = await cancelRun(first.runId, { address: manifest.roles.provider, requestId: randomUUID() });
  assert.equal(cancelled.status, 'CANCELLING');
  await until(first.runId, run => run.stage === 'Cancelled' && !run.workerActive, 'cancelled worker');
  const jobAfterCancel = await wallet.getJob(jobId); assert.equal(jobAfterCancel.status, 1);
  const cancelBlock = await wallet.publicClient.getBlock(); const cancelBalances = await balancesAt(wallet, abis.token, cancelBlock.number);
  assert.equal(BigInt(cancelBalances.client) - BigInt(before.client), -100000000n);
  assert.equal(BigInt(cancelBalances.escrow) - BigInt(before.escrow), 100000000n);
  for (const role of ['provider', 'evaluator', 'treasury']) assert.equal(cancelBalances[role], before[role]);
  assert.equal((await getRun(first.runId)).transactions.length, 4);
  check('cancel stops the process and retains Funded escrow without refund or submit', { requestedAt: cancelAt, stageBefore: generating.stage, jobStatus: jobAfterCancel.status, balances: cancelBalances });
  const beforeResumeEvents = await listRunEvents(first.runId, 0);
  assert.deepEqual(beforeResumeEvents.events.map(item => item.seq), Array.from({ length: beforeResumeEvents.nextSeq }, (_, index) => index + 1));
  const concurrentResumes = await Promise.allSettled([
    resumeRun(first.runId, { address: manifest.roles.provider, requestId: randomUUID() }),
    resumeRun(first.runId, { address: manifest.roles.provider, requestId: randomUUID() }),
  ]);
  assert.equal(concurrentResumes.filter(item => item.status === 'fulfilled').length, 1);
  const refusedResume = concurrentResumes.find(item => item.status === 'rejected');
  assert.equal(refusedResume?.reason.code, 'REQUEST_IN_PROGRESS');
  assert.equal(JSON.parse(await readFile(join(RUNTIME_ROOT, first.runId, 'runtime.json'), 'utf8')).startedWorkers, 2);
  check('concurrent resume requests admit one original-run worker and reject the other', { outcomes: concurrentResumes.map(item => item.status) });
  const final = await until(first.runId, run => run.status === 'PASS', 'resumed completion'); await verifyScriptedRun(first.runId);
  assert.equal(final.stage, 'Completed'); assert.equal(final.verified, true); assert.equal(final.modelCalls, 0);
  assert.equal(final.transactions.length, 6); assert.equal(new Set(final.transactions.map(item => item.hash)).size, 6);
  assert.equal(JSON.parse(await readFile(join(RUNTIME_ROOT, first.runId, 'runtime.json'), 'utf8')).startedWorkers, 2);
  check('resume completes the same funded job with six unique transactions', { transactionHashes: final.transactions.map(item => item.hash), source: join(RUNTIME_ROOT, first.runId, 'evidence.json') });
  const replayAfter = await startRun(input); assert.equal(replayAfter.runId, first.runId);
  assert.equal((await resumeRun(first.runId, { address: manifest.roles.provider })).unchanged, true);
  assert.equal((await cancelRun(first.runId, { address: manifest.roles.provider, requestId: randomUUID() })).unchanged, true);
  assert.equal(JSON.parse(await readFile(join(RUNTIME_ROOT, first.runId, 'runtime.json'), 'utf8')).startedWorkers, 2);
  check('completed replay/resume/cancel do not restart or repeat settlement', {});
  const tail = await listRunEvents(first.runId, beforeResumeEvents.nextSeq);
  assert(tail.events.every(item => item.seq > beforeResumeEvents.nextSeq));
  const all = await listRunEvents(first.runId, 0);
  assert.deepEqual(all.events.map(item => item.seq), Array.from({ length: all.nextSeq }, (_, index) => index + 1));
  check('persistent event sequence continues without duplicated cursor events', { beforeResumeSeq: beforeResumeEvents.nextSeq, finalSeq: all.nextSeq });
  report.status = 'PASS';
} catch (error) { report.status = 'FAIL'; report.error = error instanceof Error ? error.message : String(error); process.exitCode = 1; }
finally { report.finishedAt = iso(); await writeFile(join(dir, 'control-summary.json'), json(report), { flag: 'wx' }); process.stdout.write(JSON.stringify({ status: report.status, checks: report.checks.length, runId: report.runId, evidence: join(dir, 'control-summary.json'), error: report.error }) + '\n'); }
