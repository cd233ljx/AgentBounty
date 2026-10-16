#!/usr/bin/env node
// Six real worker interruptions. Run only against the existing local deployment.
// This harness never starts/stops Anvil or Kubo and never invokes a model.
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { LocalWalletAdapter } from '../plugin/dist/local/wallet.js';
import { loadDeployment, PROJECT_ROOT } from '../plugin/dist/local/manifest.js';
import { balancesAt, verifyScriptedRun } from '../plugin/dist/local/verify-scripted.js';
import { getRun, RUNTIME_ROOT } from '../plugin/dist/local/prototype/runtime.js';

const allPoints = ['create', 'set-budget', 'approve', 'fund', 'submit', 'complete'];
const args = process.argv.slice(2);
let output = process.env.AGENTBOUNTY_RECOVERY_OUTPUT;
let points = allPoints;
for (let i = 0; i < args.length; i += 2) {
  if (args[i] === '--output') output = args[i + 1];
  else if (args[i] === '--points') points = args[i + 1]?.split(',');
  else throw new Error('Usage: prototype-recovery-check.mjs [--output NEW_DIRECTORY] [--points create,set-budget,approve,fund,submit,complete]');
}
assert(points?.length && points.every(point => allPoints.includes(point)) && new Set(points).size === points.length, 'Invalid interruption points');
output ??= 'evidence/m4-20261011-prototype/recovery-' + new Date().toISOString().replace(/[:.]/g, '-');
const dir = resolve(PROJECT_ROOT, output);
assert(dir.startsWith(join(PROJECT_ROOT, 'evidence/m4-20261011-prototype') + '/'), 'Recovery evidence must use the new M4 root');
await mkdir(dir, { recursive: false }); // Refuse to overwrite a prior measurement.
const runtimeScript = fileURLToPath(new URL('../plugin/dist/local/prototype/runtime.js', import.meta.url));
const wallet = await LocalWalletAdapter.fromManifest({ role: 'client' });
const { manifest, abis } = await loadDeployment();
const iso = () => new Date().toISOString();
const safeJson = value => JSON.stringify(value, (_, item) => typeof item === 'bigint' ? String(item) : item, 2) + '\n';
const jobCount = () => wallet.publicClient.readContract({ address: manifest.escrowAddress, abi: abis.escrow, functionName: 'jobCount' });
async function snapshot() {
  const block = await wallet.publicClient.getBlock();
  const nonces = {};
  for (const role of ['client', 'provider', 'evaluator']) nonces[role] = await wallet.publicClient.getTransactionCount({ address: manifest.roles[role], blockTag: 'pending' });
  return { at: iso(), blockNumber: String(block.number), jobCount: String(await jobCount()), nonces, balances: await balancesAt(wallet, abis.token, block.number) };
}
function runChild(argv, pausePoint) {
  const env = { ...process.env };
  delete env.AGENTBOUNTY_PROTO_PAUSE_AFTER_BROADCAST;
  if (pausePoint) env.AGENTBOUNTY_PROTO_PAUSE_AFTER_BROADCAST = pausePoint;
  const child = spawn(process.execPath, [runtimeScript, ...argv], { cwd: PROJECT_ROOT, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = ''; let stderr = ''; let buffered = ''; let runId;
  let resolveMarker; let rejectMarker;
  const marker = new Promise((resolvePromise, reject) => { resolveMarker = resolvePromise; rejectMarker = reject; });
  const deadline = setTimeout(() => { rejectMarker(new Error('Worker did not reach interruption point within 180 seconds')); if (child.pid) process.kill(-child.pid, 'SIGKILL'); }, 180_000);
  child.stdout.on('data', bytes => {
    stdout += bytes; buffered += bytes;
    if (stdout.length > 8 * 1024 * 1024) { rejectMarker(new Error('Unexpected worker output size')); process.kill(-child.pid, 'SIGKILL'); return; }
    let newline;
    while ((newline = buffered.indexOf('\n')) >= 0) {
      const line = buffered.slice(0, newline); buffered = buffered.slice(newline + 1);
      try { const item = JSON.parse(line); if (item.runId && !item.interruptionPoint) runId ??= item.runId;
        if (item.interruptionPoint === pausePoint) { runId ??= item.runId; clearTimeout(deadline); resolveMarker(item); }
      } catch { /* Non-JSON tool diagnostics remain in the raw archive. */ }
    }
  });
  child.stderr.on('data', bytes => { stderr += bytes; });
  const finished = new Promise((resolvePromise, reject) => {
    child.once('error', error => { clearTimeout(deadline); rejectMarker(error); reject(error); });
    child.once('close', (code, signal) => { clearTimeout(deadline); if (pausePoint) rejectMarker(new Error('Worker exited before the requested kill point'));
      resolvePromise({ code, signal, stdout, stderr, runId, pid: child.pid }); });
  });
  // The no-pause branch has no marker consumer.
  if (!pausePoint) marker.catch(() => {});
  return { child, marker, finished };
}
const measurement = { schemaVersion: 'agentbounty.prototype-recovery-measurement.v1', startedAt: iso(), finishedAt: null,
  environmentId: manifest.environmentId, chainId: 31337, escrowAddress: manifest.escrowAddress,
  mode: 'scripted', realProcessKill: 'SIGKILL to the isolated worker process group', points, cases: [], status: 'RUNNING' };
try {
  for (let index = 0; index < points.length; index++) {
    const point = points[index]; const caseDir = join(dir, String(index + 1).padStart(2, '0') + '-' + point);
    await mkdir(caseDir); const before = await snapshot();
    const startedAt = iso(); const templateId = index % 2 ? 'merge-intervals-v1' : 'dedupe-stable-v1';
    const original = runChild(['run-new', templateId, 'success', 'scripted'], point);
    const marker = await original.marker;
    const killRequestedAt = iso(); process.kill(-original.child.pid, 'SIGKILL');
    const killed = await original.finished;
    assert.equal(killed.signal, 'SIGKILL', 'The first worker must actually be killed');
    await writeFile(join(caseDir, 'before-kill.stdout.log'), killed.stdout, { flag: 'wx' });
    await writeFile(join(caseDir, 'before-kill.stderr.log'), killed.stderr, { flag: 'wx' });
    const durableAtKill = JSON.parse(await readFile(join(PROJECT_ROOT, '.runtime/prototype/transactions', marker.runId + '.json'), 'utf8'));
    const originalEntry = durableAtKill.find(item => item.key === point);
    assert.equal(originalEntry?.hash, marker.hash); assert.equal(originalEntry?.nonce, marker.nonce);
    assert.equal(originalEntry?.state, 'broadcasting'); assert(originalEntry?.prepared?.serializedTransaction, 'Signed transaction must predate broadcasting');
    const afterKill = await snapshot(); const resumedAt = iso();
    const resumed = runChild(['resume', marker.runId]); const completed = await resumed.finished;
    await writeFile(join(caseDir, 'after-restart.stdout.log'), completed.stdout, { flag: 'wx' });
    await writeFile(join(caseDir, 'after-restart.stderr.log'), completed.stderr, { flag: 'wx' });
    assert.equal(completed.code, 0, 'Restart must finish the original job');
    const run = await getRun(marker.runId, { publicView: true }); await verifyScriptedRun(marker.runId);
    const after = await snapshot(); const commands = run.transactions.map(item => item.command);
    assert.equal(run.status, 'PASS'); assert.equal(run.stage, 'Completed'); assert.equal(run.verified, true); assert.equal(run.modelCalls, 0);
    assert.deepEqual(commands, allPoints); assert.equal(new Set(run.transactions.map(item => item.hash)).size, 6);
    assert.equal(run.transactions.find(item => item.command === point).hash, marker.hash, 'Recovery must retain the original transaction');
    assert.equal(BigInt(after.jobCount) - BigInt(before.jobCount), 1n, 'Recovery must not create another job');
    assert.deepEqual(Object.fromEntries(['client', 'provider', 'evaluator'].map(role => [role, after.nonces[role] - before.nonces[role]])), { client: 4, provider: 1, evaluator: 1 });
    for (const [role, expected] of Object.entries({ client: -100000000n, provider: 90000000n, evaluator: 5000000n, treasury: 5000000n, escrow: 0n }))
      assert.equal(BigInt(after.balances[role]) - BigInt(before.balances[role]), expected, 'No duplicate funds for ' + role);
    const recovered = run.journal.find(item => item.key === point); assert.equal(recovered.state, 'confirmed'); assert.equal(recovered.recovered, true);
    const result = { point, templateId, runId: run.runId, jobId: run.scope.jobId, startedAt, killRequestedAt, killedAt: afterKill.at, resumedAt, finishedAt: iso(),
      killedProcess: { pid: killed.pid, markerPid: marker.pid, code: killed.code, signal: killed.signal }, originalHash: marker.hash, originalNonce: marker.nonce,
      before, afterKill, after, transactions: run.transactions, recoveredEntry: recovered,
      source: join(RUNTIME_ROOT, run.runId, 'evidence.json'), assertions: { sameOriginalHash: true, oneJob: true, sixUniqueTransactions: true, nonces4_1_1: true, funds90_5_5: true, fullArtifactVerification: true }, status: 'PASS' };
    await writeFile(join(caseDir, 'result.json'), safeJson(result), { flag: 'wx' });
    measurement.cases.push(result);
    process.stdout.write(JSON.stringify({ point, runId: run.runId, jobId: run.scope.jobId, status: 'PASS', originalHash: marker.hash }) + '\n');
  }
  measurement.status = 'PASS';
} catch (error) {
  measurement.status = 'FAIL'; measurement.error = error instanceof Error ? error.message : String(error); process.exitCode = 1;
} finally {
  measurement.finishedAt = iso(); await writeFile(join(dir, 'recovery-summary.json'), safeJson(measurement), { flag: 'wx' });
  process.stdout.write(JSON.stringify({ status: measurement.status, completed: measurement.cases.length, expected: points.length, evidence: join(dir, 'recovery-summary.json'), error: measurement.error }) + '\n');
}
