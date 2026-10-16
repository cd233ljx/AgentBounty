/** Explicit serial local-chain harness. No transactions run without --execute. */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { encodeFunctionData, decodeEventLog, zeroAddress } from '../plugin/node_modules/viem/_esm/index.js';
import { loadDeployment } from '../plugin/dist/local/manifest.js';
import { LocalWalletAdapter } from '../plugin/dist/local/wallet.js';
import { verifyScriptedRun } from '../plugin/dist/local/verify-scripted.js';
import { createPrototypeRuntime } from '../plugin/dist/local/prototype/runtime.js';

const out = resolve(import.meta.dirname, '../evidence/m4-20261011-prototype/fund-attribution');
const observations = []; const jobs = []; const runs = [];
const startedAt = new Date().toISOString();
const progress = (stage, data = {}) => process.stdout.write(JSON.stringify({ stage, ...data }) + '\n');
async function execute() {
  const { manifest, abis } = await loadDeployment();
  assert.equal(manifest.chainId, 31337); assert.equal(manifest.rpcPublicUrl, 'http://127.0.0.1:8545');
  const wallet = await LocalWalletAdapter.fromManifest({ role: 'client' }); const runtime = createPrototypeRuntime();
  async function send(name, args, jobId, token = false) {
    const submission = await wallet.sendContractCall({ to: token ? manifest.tokenAddress : manifest.escrowAddress,
      data: encodeFunctionData({ abi: token ? abis.token : abis.escrow, functionName: name, args }), ...(jobId ? { jobId } : {}) });
    return wallet.waitForReceipt(submission);
  }
  async function fund(templateId) {
    const prep = await runtime.prepareTask({ templateId }); const block = await wallet.publicClient.getBlock();
    const receipt = await send('createJob', [manifest.roles.provider, manifest.roles.evaluator, block.timestamp + 3600n, prep.taskCommitment, zeroAddress, '0x']);
    const created = receipt.logs.filter(log => log.address.toLowerCase() === manifest.escrowAddress.toLowerCase()).map(log => {
      try { return decodeEventLog({ abi: abis.escrow, data: log.data, topics: log.topics }); } catch { return null; }
    }).find(log => log?.eventName === 'JobCreated');
    assert(created); const jobId = created.args.jobId;
    await send('setBudget', [jobId, 100000000n, '0x'], jobId);
    await send('approve', [manifest.escrowAddress, 100000000n], jobId, true);
    const funding = await send('fund', [jobId, 100000000n, '0x'], jobId);
    const task = { jobId: String(jobId), preparationId: prep.preparationId, templateId, fundingHash: funding.transactionHash };
    jobs.push(task); progress('Funded', task); return task;
  }
  async function finish(task) {
    const scope = { environmentId: manifest.environmentId, chainId: 31337, escrowAddress: manifest.escrowAddress, jobId: task.jobId };
    const accepted = await runtime.startRun({ scope, preparationId: task.preparationId, mode: 'scripted', requestId: 'attribution-' + randomUUID() });
    runs.push({ jobId: task.jobId, runId: accepted.runId }); progress('Started', { jobId: task.jobId, runId: accepted.runId });
    const deadline = Date.now() + 180000; let run;
    while (Date.now() < deadline) {
      run = await runtime.getRun(accepted.runId, { publicView: true });
      if (run.status === 'PASS' || run.status === 'FAIL') break;
      await new Promise(done => setTimeout(done, 500));
    }
    assert.equal(run?.status, 'PASS', 'interleaved job must finish without a balance-window false fault');
    const verified = await verifyScriptedRun(accepted.runId, { wallet }); assert(verified.fundAttribution);
    assert.equal(verified.job.status, 3); assert.equal(verified.fundAttribution.escrowLiability.remainingBaseUnits, '0');
    return { runId: accepted.runId, run: verified.run, attribution: verified.fundAttribution };
  }
  // Both tasks use the same four actual role accounts. A is funded first;
  // B's funding falls inside A's window, and A's payout falls inside B's window.
  const a = await fund('dedupe-stable-v1'); const b = await fund('merge-intervals-v1');
  const first = await finish(a);
  assert.deepEqual(first.attribution.jobAttributedDelta, { client: '-100000000', provider: '90000000', evaluator: '5000000', treasury: '5000000', escrow: '0' });
  assert.equal(first.attribution.windowDelta.escrow, '100000000');
  assert.equal(first.attribution.otherActivityDelta.client, '-100000000');
  assert.equal(first.attribution.otherActivityDelta.escrow, '100000000');
  assert.equal((await wallet.getJob(BigInt(b.jobId))).status, 1);
  observations.push({ name: 'A settles while B remains Funded; only A liability clears', passed: true, jobId: a.jobId, runId: first.runId,
    before: first.run.balanceBefore, after: first.run.balanceAfter, beforeBlock: first.run.balanceBeforeBlock, afterBlock: first.run.balanceAfterBlock, attribution: first.attribution });
  progress('FirstVerified', { jobId: a.jobId, windowDelta: first.attribution.windowDelta, otherActivityDelta: first.attribution.otherActivityDelta });
  const second = await finish(b);
  assert.equal(second.attribution.jobAttributedDelta.provider, '90000000');
  assert.equal(second.attribution.windowDelta.provider, '180000000');
  assert.equal(second.attribution.otherActivityDelta.provider, '90000000');
  assert.equal(second.attribution.otherActivityDelta.escrow, '-100000000');
  observations.push({ name: 'B restores its original funding window after A pays out; role income stays attributed', passed: true, jobId: b.jobId, runId: second.runId,
    before: second.run.balanceBefore, after: second.run.balanceAfter, beforeBlock: second.run.balanceBeforeBlock, afterBlock: second.run.balanceAfterBlock, attribution: second.attribution });
  // Real HTTP export uses the same verified attribution. No signed HTTP mutation occurs here.
  for (const completed of [first, second]) {
    const jobId = completed.attribution.jobId;
    const response = await fetch('http://127.0.0.1:8787/evidence/jobs/' + jobId);
    assert.equal(response.status, 200); const data = await response.json(); assert.equal(data.verified, true);
    assert.deepEqual(data.balances.jobAttributedDelta, completed.attribution.jobAttributedDelta);
    assert.deepEqual(data.balances.windowDelta, completed.attribution.windowDelta);
    assert.deepEqual(data.balances.otherActivityDelta, completed.attribution.otherActivityDelta);
    assert.equal(data.balances.attribution.verified, true);
    observations.push({ name: 'HTTP export preserves real snapshots and separates this job from other activity', passed: true, jobId, runId: completed.runId,
      balances: data.balances, exportVerified: data.verified });
  }
  return manifest.environmentId;
}
if (process.argv.length !== 3 || process.argv[2] !== '--execute') {
  process.stderr.write('Usage: ./scripts/with-env.sh node scripts/prototype-fund-attribution-check.mjs --execute (serial local-chain writes; RPC/Kubo/API must already be ready)\n');
  process.exitCode = 2;
} else {
  await mkdir(out, { recursive: true }); let failure = null; let environmentId = null;
  try { environmentId = await execute(); } catch (error) { failure = error instanceof Error ? error.message : 'Attribution check failed'; process.exitCode = 1; }
  const result = { schemaVersion: 'agentbounty.fund-attribution-check.v1', startedAt, finishedAt: new Date().toISOString(), environmentId,
    status: failure ? 'FAIL' : 'PASS', observations, jobs, runs, failure };
  await writeFile(resolve(out, 'summary.json'), JSON.stringify(result, null, 2) + '\n'); progress('Summary', result);
}
