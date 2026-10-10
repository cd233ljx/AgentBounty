import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  BaseError, ContractFunctionRevertedError, decodeFunctionData, encodeFunctionData,
  keccak256, parseUnits, toHex, zeroAddress, type Abi, type Hex,
} from 'viem';
import { LocalWalletAdapter } from './wallet.js';
import { roleAddresses, type LocalRole } from './roles.js';

const execFileAsync = promisify(execFile);
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const cliPath = join(dirname(fileURLToPath(import.meta.url)), 'cli.js');
const statuses = ['Open', 'Funded', 'Submitted', 'Completed', 'Rejected', 'Expired'];
type Scenario = 'success' | 'reject' | 'expiry';
type DemoOptions = { scenario: Scenario | 'all'; evidence: string; manifest?: string };
type CliResult = { ok: boolean; jobId?: string; transactionHash?: Hex; receipt?: { status: string } };
const json = (value: unknown) => JSON.stringify(value, (key, item: unknown) =>
  /^(privateKey|mnemonic|seedPhrase|password|apiKey|secret)$/i.test(key)
    ? '[REDACTED]' : typeof item === 'bigint' ? item.toString() : item, 2) + '\n';
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

// CIDv1/raw/sha2-256 identifies the exact local fixture bytes. It is not an IPFS upload.
export function rawFixtureCid(bytes: Uint8Array): string {
  const data = Buffer.concat([Buffer.from([1, 0x55, 0x12, 0x20]), createHash('sha256').update(bytes).digest()]);
  const alphabet = 'abcdefghijklmnopqrstuvwxyz234567';
  let result = 'b'; let bits = 0; let value = 0;
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { bits -= 5; result += alphabet[(value >>> bits) & 31]; }
  }
  if (bits > 0) result += alphabet[(value << (5 - bits)) & 31];
  return result;
}

export async function runDemo(options: DemoOptions): Promise<string> {
  const manifestPath = resolve(options.manifest ?? join(projectRoot, 'deployments/course-local.json'));
  const wallet = await LocalWalletAdapter.fromManifest({ manifestPath, role: 'client' });
  const manifest = wallet.manifest;
  const roles = roleAddresses();
  const abi = JSON.parse(await readFile(join(projectRoot, 'packages/shared/abi/AgenticJobEscrow.json'), 'utf8')) as Abi;
  const tokenAbi = JSON.parse(await readFile(join(projectRoot, 'packages/shared/abi/MockBounty.json'), 'utf8')) as Abi;
  const budget = parseUnits('100', 6);
  const evidenceRoot = resolve(options.evidence);
  await mkdir(evidenceRoot, { recursive: true });
  const runDir = await mkdtemp(join(evidenceRoot, `demo-${new Date().toISOString().replace(/[:.]/g, '-')}-`));
  const evidencePath = join(runDir, 'evidence.json');
  const steps: Record<string, unknown>[] = [];
  const results: Record<string, unknown>[] = [];
  const artifacts: Record<string, unknown>[] = [];
  const evidence: Record<string, unknown> = {
    schema: 'agentbounty-m1-demo-v1', status: 'IN_PROGRESS', startedAt: new Date().toISOString(),
    environmentId: manifest.environmentId, chainId: 31337, manifestPath, deployment: manifest,
    mode: 'synthetic-chain-demo',
    scope: '真实本地合约交易；合成任务、交付和报告；未执行 AI 或独立验收器，未上传 IPFS。',
    acceptance: '本文件只证明记录的链上演示，不代表完整 SPEC 或全部 AC 通过。',
    roles, budgetRaw: budget, steps, results, artifacts,
  };
  const persist = () => writeFile(evidencePath, json(evidence));
  async function snapshot(jobId?: bigint) {
    const block = await wallet.publicClient.getBlock();
    const balances = await wallet.balances();
    const job = jobId === undefined ? null : await wallet.getJob(jobId);
    const allowance = await wallet.publicClient.readContract({
      address: manifest.tokenAddress, abi: tokenAbi, functionName: 'allowance',
      args: [roles.client, manifest.escrowAddress],
    }) as bigint;
    return { blockNumber: block.number, timestamp: block.timestamp, balances, allowance, job,
      status: job === null ? null : statuses[job.status] };
  }
  async function cli(role: LocalRole, command: string, args: string[], jobId?: bigint) {
    const before = await snapshot(jobId);
    const commandArgs = ['--role', role, '--manifest', manifestPath, '--environment', manifest.environmentId, command, ...args];
    const { stdout } = await execFileAsync(process.execPath, [cliPath, ...commandArgs], {
      cwd: projectRoot, maxBuffer: 4 * 1024 * 1024, timeout: 120_000,
    });
    const result = JSON.parse(stdout) as CliResult;
    assert(result.ok, `${role} ${command} failed`);
    const nextId = jobId ?? (result.jobId ? BigInt(result.jobId) : undefined);
    if (result.transactionHash) {
      assert(result.receipt?.status === 'success', `${command} has no successful receipt`);
      const receipt = await wallet.publicClient.getTransactionReceipt({ hash: result.transactionHash });
      assert(receipt.status === 'success', `${command} reverted on chain`);
      const transaction = await wallet.publicClient.getTransaction({ hash: result.transactionHash });
      const after = await snapshot(nextId);
      steps.push({ kind: 'transaction', role, command, args, jobId: nextId, before, after, result, receipt, transaction });
    } else {
      steps.push({ kind: 'anvil-dev-time', role, command, args, jobId: nextId, before, after: await snapshot(nextId), result });
    }
    await persist();
    return result;
  }
  async function expectRevert(name: string, role: LocalRole, functionName: string, args: readonly unknown[], jobId: bigint) {
    const before = await snapshot(jobId);
    let error: unknown;
    try {
      await wallet.publicClient.simulateContract({ address: manifest.escrowAddress, abi,
        functionName, args, account: roles[role] });
    } catch (caught) { error = caught; }
    const cause = error instanceof BaseError
      ? error.walk(item => item instanceof ContractFunctionRevertedError) : null;
    const actual = cause instanceof ContractFunctionRevertedError ? cause.data?.errorName : undefined;
    const after = await snapshot(jobId);
    steps.push({ kind: 'contract-simulation-revert', role, functionName, jobId,
      callData: encodeFunctionData({ abi, functionName, args }),
      expectedError: name, actualError: actual ?? null,
      error: error instanceof Error ? error.message : String(error), before, after,
      note: '真实 RPC eth_call 的合约 revert；未广播失败交易，没有伪造交易回执。' });
    await persist();
    assert(actual === name, `Expected ${name}, received ${actual ?? 'no decoded contract revert'}`);
    assert(json(before.balances) === json(after.balances), `${name} unexpectedly changed balances`);
    assert(before.status === after.status, `${name} unexpectedly changed job status`);
  }
  async function fixture(scenario: Scenario, kind: string) {
    const bytes = Buffer.from(json({ schema: 'agentbounty-m1-synthetic-fixture-v1', scenario, kind,
      synthetic: true, aiExecuted: false, independentEvaluatorExecuted: false,
      note: '只用于演示合约状态和资金流；不声称运行模型或验收代码。' }));
    const file = `${scenario}-${kind}.json`;
    await writeFile(join(runDir, file), bytes, { flag: 'wx' });
    const cid = rawFixtureCid(bytes);
    const commitment = keccak256(toHex(cid));
    artifacts.push({ scenario, kind, file, cid, commitment, contentHash: keccak256(bytes),
      sha256: createHash('sha256').update(bytes).digest('hex'), storage: 'local-evidence-file', ipfsUploaded: false });
    return { cid, commitment };
  }
  async function scenarioRun(scenario: Scenario) {
    const description = await fixture(scenario, 'task');
    const deliverable = await fixture(scenario, 'delivery');
    const report = await fixture(scenario, 'report');
    const initial = await snapshot();
    const expiresAt = initial.timestamp + 3600n;
    const created = await cli('client', 'create', [String(expiresAt), description.commitment,
      scenario === 'success' ? zeroAddress : roles.provider]);
    assert(created.jobId, 'create did not return JobCreated jobId');
    const id = BigInt(created.jobId);
    await cli('client', 'set-budget', [String(id), String(budget)], id);
    if (options.scenario === 'all' && scenario === 'success') {
      await expectRevert('ProviderNotSet', 'client', 'fund', [id, budget, '0x'], id);
    }
    if (scenario === 'success') await cli('client', 'set-provider', [String(id), roles.provider], id);
    if (options.scenario === 'all' && scenario === 'reject') {
      await cli('provider', 'set-budget', [String(id), String(budget + 1n)], id);
      await expectRevert('BudgetMismatch', 'client', 'fund', [id, budget, '0x'], id);
      await cli('client', 'set-budget', [String(id), String(budget)], id);
    }
    await cli('client', 'approve', [String(id)], id);
    const approved = await snapshot(id);
    assert(approved.status === 'Open', 'approve must not fund the job');
    assert(approved.allowance >= budget, 'approve did not create the required allowance');
    assert(json(approved.balances) === json(initial.balances), 'approve changed token balances');
    steps.push({ kind: 'approve-process-exit-check', jobId: id, approved,
      note: 'approve CLI 进程已经退出。任务仍为 Open，下一独立 CLI 进程才发起 fund。' });
    await persist();
    await cli('client', 'fund', [String(id), String(budget)], id);
    const funded = await snapshot(id);
    assert(funded.status === 'Funded', 'fund must reach Funded');
    assert(funded.balances.client === initial.balances.client - budget, 'fund client debit mismatch');
    assert(funded.balances.escrow === initial.balances.escrow + budget, 'fund escrow credit mismatch');
    if (scenario !== 'expiry') await cli('provider', 'submit', [String(id), deliverable.commitment], id);
    if (scenario === 'success') {
      await expectRevert('NotEvaluator', 'client', 'complete', [id, report.commitment, '0x'], id);
      const completed = await cli('evaluator', 'complete', [String(id), report.commitment], id);
      assert(completed.transactionHash, 'complete has no transaction hash');
      const tx = await wallet.publicClient.getTransaction({ hash: completed.transactionHash });
      const decoded = decodeFunctionData({ abi, data: tx.input });
      assert(decoded.functionName === 'complete' && decoded.args?.[0] === id
        && decoded.args?.[1] === report.commitment, 'complete calldata does not bind the report CID commitment');
      steps.push({ kind: 'report-calldata-binding', jobId: id, transactionHash: completed.transactionHash,
        input: tx.input, decoded, reportCid: report.cid, expectedReason: report.commitment,
        source: 'decoded confirmed transaction input; JobCompleted event does not contain reason' });
      if (options.scenario === 'all') await expectRevert('InvalidStatus', 'evaluator', 'complete', [id, report.commitment, '0x'], id);
    } else if (scenario === 'reject') {
      await cli('evaluator', 'reject', [String(id), report.commitment], id);
    } else {
      await expectRevert('NotExpired', 'treasury', 'claimRefund', [id], id);
      const now = (await wallet.publicClient.getBlock()).timestamp;
      await cli('treasury', 'dev-time', [String(expiresAt - now + 1n)], id);
      await cli('treasury', 'claim-refund', [String(id)], id);
    }
    const final = await snapshot(id);
    const expectedStatus = scenario === 'success' ? 'Completed' : scenario === 'reject' ? 'Rejected' : 'Expired';
    assert(final.status === expectedStatus, `${scenario} ended at ${final.status}`);
    assert(final.balances.escrow === initial.balances.escrow, `${scenario} did not clear its escrow liability`);
    if (scenario === 'success') {
      assert(final.balances.client === initial.balances.client - budget, 'success client debit mismatch');
      assert(final.balances.provider === initial.balances.provider + parseUnits('90', 6), 'provider must receive 90 BOUNTY');
      assert(final.balances.evaluator === initial.balances.evaluator + parseUnits('5', 6), 'evaluator must receive 5 BOUNTY');
      assert(final.balances.treasury === initial.balances.treasury + parseUnits('5', 6), 'treasury must receive 5 BOUNTY');
    } else assert(json(final.balances) === json(initial.balances), `${scenario} must refund the full budget without fees`);
    results.push({ scenario, jobId: id, status: final.status, result: 'PASS', initial, final,
      reportCid: report.cid, reportCommitment: report.commitment });
    await persist();
  }
  await persist();
  try {
    assert(await wallet.publicClient.readContract({ address: manifest.escrowAddress, abi, functionName: 'owner' }) === zeroAddress,
      'Demo escrow owner must be renounced before business transactions');
    const platformFee = await wallet.publicClient.readContract({ address: manifest.escrowAddress, abi, functionName: 'platformFeeBP' });
    const evaluatorFee = await wallet.publicClient.readContract({ address: manifest.escrowAddress, abi, functionName: 'evaluatorFeeBP' });
    assert(platformFee === 500n && evaluatorFee === 500n, 'Demo requires 500/500 basis point fee split');
    for (const scenario of options.scenario === 'all' ? ['success', 'reject', 'expiry'] as const : [options.scenario]) {
      await scenarioRun(scenario);
    }
    evidence.status = 'PASS';
    evidence.finishedAt = new Date().toISOString();
    await persist();
    console.log('AgentBounty 本地链上演示通过（合成数据，未执行 AI / 独立验收器）');
    for (const result of results) console.log(`  ${result.scenario}: job ${result.jobId} → ${result.status}`);
    console.log('  成功分账：Provider 90 / Evaluator 5 / Treasury 5 BOUNTY；拒绝与到期：全额退款。');
    console.log(`  真实回执、交易输入、余额与状态证据：${evidencePath}`);
    return evidencePath;
  } catch (error) {
    evidence.status = 'FAIL';
    evidence.finishedAt = new Date().toISOString();
    evidence.failure = error instanceof Error ? error.message : String(error);
    await persist();
    console.error(`失败证据已保留：${evidencePath}`);
    throw error;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const options: DemoOptions = { scenario: 'all', evidence: join(projectRoot, 'evidence/m1-20261010-chain') };
  while (args.length > 0) {
    const arg = args.shift(); const value = args.shift();
    if (!value) throw new Error('Usage: demo --scenario all|success|reject|expiry --evidence /absolute/path [--manifest /absolute/path]');
    if (arg === '--scenario' && ['all', 'success', 'reject', 'expiry'].includes(value)) options.scenario = value as DemoOptions['scenario'];
    else if (arg === '--evidence') options.evidence = value;
    else if (arg === '--manifest') options.manifest = value;
    else throw new Error(`Unknown option/value: ${arg} ${value}`);
  }
  await runDemo(options);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
}
