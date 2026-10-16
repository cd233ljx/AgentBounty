/** Serial M4 acceptance harness. --execute explicitly permits one valueless scripted job. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { decodeEventLog } from '../plugin/node_modules/viem/_esm/index.js';
import { loadDeployment, PROJECT_ROOT } from '../plugin/dist/local/manifest.js';
import { LocalWalletAdapter } from '../plugin/dist/local/wallet.js';
import { localAccount } from '../plugin/dist/local/roles.js';
import { bodyHash } from '../plugin/dist/local/prototype/auth.js';
import { balancesAt, verifyScriptedRun } from '../plugin/dist/local/verify-scripted.js';
import { getRun, RUNTIME_ROOT } from '../plugin/dist/local/prototype/runtime.js';

const base = 'http://127.0.0.1:8787';
const runtimeScript = join(PROJECT_ROOT, 'plugin/dist/local/prototype/runtime.js');
const iso = () => new Date().toISOString();
const json = value => JSON.stringify(value, (_, item) => typeof item === 'bigint' ? String(item) : item, 2) + '\n';
const digest = value => createHash('sha256').update(value).digest('hex');
let activeChild;
async function exists(path) { try { await access(path); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } }
async function request(path, body) {
  const response = await fetch(base + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  return { status: response.status, body: await response.json() };
}
async function envelope(data, requestId = randomUUID()) {
  const account = localAccount('provider');
  const challenge = await request('/auth/challenge', { address: account.address, action: 'relay.events', jobId: data.jobId,
    requestId, bodyHash: bodyHash(data) });
  assert.equal(challenge.status, 200);
  const signature = await account.signMessage({ message: challenge.body.message });
  return { auth: { challengeId: challenge.body.challengeId, address: account.address, signature }, data };
}
function child(args, pausePoint) {
  const env = { ...process.env }; delete env.AGENTBOUNTY_PROTO_PAUSE_AFTER_BROADCAST;
  if (pausePoint) env.AGENTBOUNTY_PROTO_PAUSE_AFTER_BROADCAST = pausePoint;
  const processHandle = spawn(process.execPath, [runtimeScript, ...args], { cwd: PROJECT_ROOT, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = ''; let stderr = ''; let buffer = ''; let resolveMarker; let rejectMarker;
  const marker = new Promise((done, fail) => { resolveMarker = done; rejectMarker = fail; });
  const timer = setTimeout(() => {
    rejectMarker(new Error('Worker checkpoint timeout'));
    if (processHandle.pid) { try { process.kill(-processHandle.pid, 'SIGKILL'); } catch {} }
  }, 180000);
  processHandle.stdout.on('data', bytes => {
    stdout += bytes; buffer += bytes;
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
      try { const parsed = JSON.parse(line); if (pausePoint && parsed.interruptionPoint === pausePoint) { clearTimeout(timer); resolveMarker(parsed); } } catch {}
    }
  });
  processHandle.stderr.on('data', bytes => { stderr += bytes; });
  const closed = new Promise((done, fail) => {
    processHandle.once('error', error => { clearTimeout(timer); rejectMarker(error); fail(error); });
    processHandle.once('close', (code, signal) => { clearTimeout(timer); rejectMarker(new Error('Worker stopped before checkpoint')); done({ command: [process.execPath, runtimeScript, ...args], code, signal, pid: processHandle.pid, stdout, stderr }); });
  });
  if (!pausePoint) marker.catch(() => {});
  activeChild = { processHandle, closed };
  closed.finally(() => { if (activeChild?.processHandle === processHandle) activeChild = null; }).catch(() => {});
  return { processHandle, marker, closed };
}

async function execute(dir, result, continuationRunId) {
  const { manifest, abis } = await loadDeployment(); const wallet = await LocalWalletAdapter.fromManifest({ role: 'client' });
  result.environmentId = manifest.environmentId; assert.equal(manifest.chainId, 31337);
  async function snapshot(blockNumber) {
    const block = await wallet.publicClient.getBlock(blockNumber === undefined ? undefined : { blockNumber }); const nonces = {};
    for (const role of ['client', 'provider', 'evaluator']) nonces[role] = await wallet.publicClient.getTransactionCount({ address: manifest.roles[role],
      ...(blockNumber === undefined ? { blockTag: 'pending' } : { blockNumber }) });
    return { at: iso(), blockNumber: String(block.number), nonces, balances: await balancesAt(wallet, abis.token, block.number) };
  }
  let before; let first; let marker;
  if (continuationRunId) {
    assert.match(continuationRunId, /^[0-9a-f-]{36}$/i);
    const saved = JSON.parse(await readFile(join(RUNTIME_ROOT, continuationRunId, 'evidence.json'), 'utf8'));
    assert.equal(saved.mode, 'scripted'); assert.equal(saved.scenario, 'reject'); assert.equal(saved.modelCalls, 0);
    assert(saved.balanceBeforeBlock); assert(saved.scope);
    const journal = JSON.parse(await readFile(join(PROJECT_ROOT, '.runtime/prototype/transactions', continuationRunId + '.json'), 'utf8'));
    const submit = journal.find(item => item.key === 'submit'); assert(submit?.hash); assert.equal(submit.state, 'broadcasting');
    marker = { runId: continuationRunId, hash: submit.hash, nonce: submit.nonce };
    before = await snapshot(BigInt(saved.balanceBeforeBlock));
    result.continuation = { runId: continuationRunId, sameOriginalSubmitHash: submit.hash,
      beforeSnapshotSource: 'Independent historical RPC read at the original archived balanceBeforeBlock; no replacement task is created' };
  } else {
    before = await snapshot(); first = child(['run-new', 'dedupe-stable-v1', 'reject', 'scripted'], 'submit');
    marker = await first.marker; assert.equal(marker.pid, first.processHandle.pid);
  }
  // Verify the actual canonical receipt while the worker is held at its known
  // post-broadcast pause; no Evaluator has been launched yet.
  const receipt = await wallet.publicClient.waitForTransactionReceipt({ hash: marker.hash, timeout: 20000, pollingInterval: 250 });
  const block = await wallet.publicClient.getBlock({ blockNumber: receipt.blockNumber });
  assert.equal(receipt.status, 'success'); assert.equal(receipt.blockHash, block.hash);
  const workLog = receipt.logs.find(log => {
    if (log.address.toLowerCase() !== manifest.escrowAddress.toLowerCase()) return false;
    try { return decodeEventLog({ abi: abis.escrow, data: log.data, topics: log.topics }).eventName === 'WorkSubmitted'; } catch { return false; }
  });
  assert(workLog); const decoded = decodeEventLog({ abi: abis.escrow, data: workLog.data, topics: workLog.topics });
  const jobId = String(decoded.args.jobId); result.runId = marker.runId; result.jobId = jobId;
  if (first) {
    process.kill(-first.processHandle.pid, 'SIGKILL'); const killed = await first.closed;
    await writeFile(join(dir, 'before-kill.stdout.log'), killed.stdout, { flag: 'wx' });
    await writeFile(join(dir, 'before-kill.stderr.log'), killed.stderr, { flag: 'wx' });
    await writeFile(join(dir, 'killed-process.json'), json({ ...killed, stdout: undefined, stderr: undefined, marker }), { flag: 'wx' });
    assert.equal(killed.signal, 'SIGKILL');
  } else assert.equal((await getRun(marker.runId, { publicView: true })).workerActive, false, 'Previously stopped original worker must remain inactive');
  assert.equal((await wallet.getJob(BigInt(jobId))).status, 2);
  const paused = await snapshot(); const evaluationPath = join(RUNTIME_ROOT, marker.runId, 'evaluator/execution.json');
  assert.equal(await exists(evaluationPath), false);
  const payload = { type: 'job:submitted', jobId, transactionHash: marker.hash, logIndex: workLog.logIndex };
  const signed = await envelope(payload);
  const original = await request('/relay/events', signed); const duplicate = await request('/relay/events', signed);
  assert.equal(original.status, 200); assert.deepEqual(duplicate, original);
  assert.equal(original.body.data.verifiedChainClaim, true);
  const repeatedClaim = await request('/relay/events', await envelope(payload)); assert.equal(repeatedClaim.status, 200);
  await new Promise(done => setTimeout(done, 2500));
  const afterNotices = await snapshot(); const pausedRun = await getRun(marker.runId, { publicView: true });
  assert.equal((await wallet.getJob(BigInt(jobId))).status, 2);
  assert.deepEqual(afterNotices.nonces, paused.nonces); assert.deepEqual(afterNotices.balances, paused.balances);
  assert.equal(await exists(evaluationPath), false); assert.equal(pausedRun.verification, null);
  assert.equal(pausedRun.logs.filter(log => log.phase === 'Evaluating').length, 0);
  result.observations.push({ name: 'AC-28 repeated actual submit notifications are idempotent and do not launch evaluation', passed: true,
    scope: 'Explicit Runtime controls evaluation; Relay notices have no automatic dispatcher', jobId, runId: marker.runId, submitHash: marker.hash,
    eventLogIndex: workLog.logIndex, original, duplicate, repeatedClaim, paused, afterNotices, privateExecutionAbsent: true });
  const restarted = child(['resume', marker.runId]); const resumed = await restarted.closed;
  await writeFile(join(dir, 'after-resume.stdout.log'), resumed.stdout, { flag: 'wx' });
  await writeFile(join(dir, 'after-resume.stderr.log'), resumed.stderr, { flag: 'wx' });
  await writeFile(join(dir, 'resumed-process.json'), json({ ...resumed, stdout: undefined, stderr: undefined }), { flag: 'wx' });
  assert.equal(resumed.code, 0); const verified = await verifyScriptedRun(marker.runId, { wallet }); const run = await getRun(marker.runId, { publicView: true });
  const after = await snapshot(); assert.equal(run.status, 'PASS'); assert.equal(run.stage, 'Rejected'); assert.equal(run.modelCalls, 0);
  assert.equal(verified.job.status, 4); assert.equal(run.verification.verdict, 'fail');
  assert.deepEqual(run.transactions.map(tx => tx.command), ['create', 'set-budget', 'approve', 'fund', 'submit', 'reject']);
  assert.equal(new Set(run.transactions.map(tx => tx.hash)).size, 6);
  assert.equal(run.transactions.find(tx => tx.command === 'submit').hash, marker.hash);
  assert.equal(run.logs.filter(log => log.phase === 'Evaluating').length, 1);
  assert.deepEqual(Object.fromEntries(Object.keys(after.nonces).map(role => [role, after.nonces[role] - before.nonces[role]])), { client: 4, provider: 1, evaluator: 1 });
  for (const role of Object.keys(before.balances)) assert.equal(after.balances[role], before.balances[role], 'Full refund leaves no role token payout');
  assert.deepEqual(verified.fundAttribution.jobAttributedDelta, { client: '0', provider: '0', evaluator: '0', treasury: '0', escrow: '0' });
  const rejection = run.transactions.find(tx => tx.command === 'reject');
  const rejectionReceipt = await wallet.publicClient.getTransactionReceipt({ hash: rejection.hash });
  const rejectEvents = rejectionReceipt.logs.filter(log => {
    if (log.address.toLowerCase() !== manifest.escrowAddress.toLowerCase()) return false;
    try { const event = decodeEventLog({ abi: abis.escrow, data: log.data, topics: log.topics }); return event.eventName === 'JobRejected' && String(event.args.jobId) === jobId; } catch { return false; }
  }); assert.equal(rejectEvents.length, 1);
  const exported = await request('/evidence/jobs/' + jobId); assert.equal(exported.status, 200); assert.equal(exported.body.verified, true);
  result.observations.push({ name: 'M4 known wrong candidate resumes the same run once and independently rejects with full refund', passed: true,
    jobId, runId: marker.runId, before, after, nonces4_1_1: true, uniqueTransactionHashes: 6, evaluationCount: 1,
    originalSubmitHash: marker.hash, rejectHash: rejection.hash, privateSummary: run.verification.summary,
    fundAttribution: verified.fundAttribution, publicEvidenceVerified: exported.body.verified });

  const failedRunId = '819a7ac7-6d03-4d7c-9f40-1c227ba34715';
  const failedPath = join(RUNTIME_ROOT, failedRunId, 'evidence.json'); const failedBytes = await readFile(failedPath);
  assert.equal((await wallet.getJob(36n)).status, 1); const beforeFake = await request('/relay/jobs/36');
  assert.equal(beforeFake.body.job.status, 'Funded');
  const attempts = [];
  for (const transactionHash of [marker.hash, '0x' + '0'.repeat(64)]) {
    const fake = { type: 'job:completed', jobId: '36', transactionHash, logIndex: workLog.logIndex };
    const attempt = await request('/relay/events', await envelope(fake)); assert(attempt.status >= 400);
    attempts.push({ transactionHash, status: attempt.status, error: attempt.body.error });
  }
  const afterFake = await request('/relay/jobs/36'); assert.equal(afterFake.body.job.status, 'Funded');
  assert.equal((await wallet.getJob(36n)).status, 1); const evidence36 = await request('/evidence/jobs/36');
  assert.equal(evidence36.body.settlement, null); assert.equal(evidence36.body.verified, false);
  assert.equal(digest(await readFile(failedPath)), digest(failedBytes), 'Original timeout evidence is never modified or retried');
  result.observations.push({ name: 'AC-19 forged completed claims are rejected while the original failed live job stays Funded', passed: true,
    jobId: '36', runId: failedRunId, beforeStatus: beforeFake.body.job.status, afterStatus: afterFake.body.job.status,
    attempts, settlement: evidence36.body.settlement, originalFailureArchiveSha256: digest(failedBytes), originalFailureArchiveUnchanged: true });
}

const args = process.argv.slice(2);
if (args[0] !== '--execute' || !(args.length === 1 || args.length === 3 && args[1] === '--continue-run')) {
  process.stderr.write('Usage: ./scripts/with-env.sh node scripts/prototype-relay-refund-check.mjs --execute [--continue-run EXISTING_SCRIPTED_REJECT_RUN] (unique serial local-chain write window required)\n'); process.exitCode = 2;
} else {
  const dir = resolve(PROJECT_ROOT, 'evidence/m4-20261011-prototype', 'relay-refund-' + iso().replace(/[:.]/g, '-'));
  await mkdir(dir, { recursive: false });
  const result = { schemaVersion: 'agentbounty.relay-refund-check.v1', startedAt: iso(), finishedAt: null, environmentId: null,
    mode: 'scripted', modelCalls: 0, observations: [], status: 'RUNNING' };
  try { await execute(dir, result, args[2]); result.status = 'PASS'; }
  catch (error) {
    result.status = 'FAIL'; result.failure = error instanceof Error ? error.message : 'Relay/refund check failed'; process.exitCode = 1;
    if (activeChild?.processHandle.pid) {
      const interrupted = activeChild; try { process.kill(-interrupted.processHandle.pid, 'SIGKILL'); } catch {}
      const stopped = await interrupted.closed;
      await writeFile(join(dir, 'failure-child.stdout.log'), stopped.stdout, { flag: 'wx' });
      await writeFile(join(dir, 'failure-child.stderr.log'), stopped.stderr, { flag: 'wx' });
      result.failureChild = { code: stopped.code, signal: stopped.signal, pid: stopped.pid, command: stopped.command };
    }
  }
  finally { result.finishedAt = iso(); await writeFile(join(dir, 'summary.json'), json(result), { flag: 'wx' });
    process.stdout.write(JSON.stringify({ status: result.status, jobId: result.jobId, runId: result.runId,
      observations: result.observations.length, failure: result.failure, evidence: join(dir, 'summary.json') }) + '\n'); }
}
