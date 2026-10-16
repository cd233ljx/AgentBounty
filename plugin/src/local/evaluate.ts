import { mkdir, readFile, writeFile, lstat, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeFunctionData, keccak256, toHex } from 'viem';
import { PROJECT_ROOT, loadDeployment } from './manifest.js';
import { LocalWalletAdapter } from './wallet.js';
import { KuboStorage, verifyArtifact } from './storage.js';
import { taskSchema, deliverySchema, reportSchema, runSchema, jsonBytes, type StoredArtifact } from './demo-schema.js';
import { RUNS_ROOT, LIVE_RUNS_ROOT, RUN_ROOTS, fixtureDir, executeCandidate, persistRun, runCli, recordTransaction } from './scripted.js';

export function runDirectory(runId: string, root = RUNS_ROOT): string {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(runId)) throw new Error('Invalid controlled run ID');
  if (!RUN_ROOTS.includes(root)) throw new Error('Unknown controlled run root');
  return join(root, runId);
}
export async function loadRun(runId: string) {
  const matches = [];
  for (const root of RUN_ROOTS) {
    const dir = runDirectory(runId, root);
    try {
      for (const path of [root, dir, join(dir, 'evidence.json')]) {
        const stat = await lstat(path);
        if (stat.isSymbolicLink() || (path.endsWith('evidence.json') ? !stat.isFile() || stat.size > 2 * 1024 * 1024 : !stat.isDirectory())) throw new Error('Unsafe run record');
      }
      const run = runSchema.parse(JSON.parse(await readFile(join(dir, 'evidence.json'), 'utf8')));
      if (run.runId !== runId || (root === RUNS_ROOT && run.mode !== 'scripted') ||
          (root === LIVE_RUNS_ROOT && run.mode !== 'live')) throw new Error('Run identity or mode differs from its controlled root');
      matches.push({ dir, run });
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  if (matches.length !== 1) throw new Error(matches.length ? 'Run ID occurs in multiple controlled roots' : 'Run record does not exist');
  return matches[0];
}
export async function listRunIds(): Promise<string[]> {
  const entries = await Promise.all(RUN_ROOTS.map(async root => {
    try {
      const stat = await lstat(root);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('Unsafe run root');
      return (await readdir(root)).filter(entry => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(entry));
    } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; }
  }));
  return [...new Set(entries.flat())].sort();
}
export const outputHash = (value: unknown) => keccak256(toHex(JSON.stringify(value)));
export async function evaluateRun(runId: string) {
  const { dir, run } = await loadRun(runId);
  if (!run.scope || run.stage !== 'Submitted' || run.status !== 'IN_PROGRESS') throw new Error('Run is not awaiting evaluator submission');
  const wallet = await LocalWalletAdapter.fromManifest({ role: 'evaluator', expectedEnvironmentId: run.scope.environmentId });
  const manifest = wallet.manifest;
  const id = BigInt(run.scope.jobId);
  if (run.scope.escrowAddress.toLowerCase() !== manifest.escrowAddress.toLowerCase()) throw new Error('Run escrow scope mismatch');
  const job = await wallet.getJob(id);
  const chainTime = (await wallet.publicClient.getBlock()).timestamp;
  if (job.status !== 2 || job.evaluator.toLowerCase() !== manifest.roles.evaluator.toLowerCase() || chainTime >= job.expiredAt) throw new Error('Evaluator requires its own unexpired Submitted job');
  const storage = new KuboStorage();
  const taskRef = run.artifacts.find(item => item.kind === 'task');
  const deliveryRef = run.artifacts.find(item => item.kind === 'delivery');
  if (!taskRef || !deliveryRef || job.description !== taskRef.cidCommitment || job.deliverable !== deliveryRef.cidCommitment) throw new Error('Chain manifest commitments do not match the run');
  const task = taskSchema.parse(JSON.parse((await storage.get(taskRef)).toString('utf8')));
  const delivery = deliverySchema.parse(JSON.parse((await storage.get(deliveryRef)).toString('utf8')));
  if (task.templateId !== run.templateId || task.client.toLowerCase() !== job.client.toLowerCase() ||
      task.evaluator.toLowerCase() !== job.evaluator.toLowerCase() || delivery.provider.toLowerCase() !== job.provider.toLowerCase() ||
      delivery.taskManifestCid !== taskRef.cid || delivery.runId !== runId || JSON.stringify(delivery.scope) !== JSON.stringify(run.scope) ||
      delivery.mode !== run.mode || delivery.agentMetadata.modelCalls !== run.modelCalls) throw new Error('Task/delivery identities, mode or scope mismatch');
  const fixture = fixtureDir(task.templateId);
  const policy = await readFile(join(fixture, 'policy.json'));
  const privateBytes = await readFile(join(fixture, 'private-cases.json'));
  const versions = JSON.parse(await readFile(join(PROJECT_ROOT, 'versions.json'), 'utf8')) as { images: { pythonSandbox: string } };
  if (keccak256(policy) !== task.evaluationPolicy.policyHash || keccak256(privateBytes) !== task.evaluationPolicy.casesHash ||
      task.runtimeImageDigest !== versions.images.pythonSandbox) throw new Error('Frozen evaluator policy or image changed');
  const frozenInitial = await readFile(join(fixture, 'src/solution.py'));
  const frozenPublic = await readFile(join(fixture, 'public-cases.json'));
  for (const input of task.inputArtifacts) {
    const stored: StoredArtifact = { ...input, kind: 'input', cidCommitment: keccak256(toHex(input.cid)) };
    if (!['src/solution.py', 'tests/public-cases.json'].includes(input.logicalPath)) throw new Error('Task input path is not allowed');
    const bytes = await storage.get(stored);
    const frozen = input.logicalPath === 'src/solution.py' ? frozenInitial : frozenPublic;
    if (!bytes.equals(frozen)) throw new Error('Task input differs from the frozen template');
  }
  if (new Set(task.inputArtifacts.map(item => item.logicalPath)).size !== 2) throw new Error('Duplicate task input paths');
  const delivered = delivery.files[0];
  if (delivered.logicalPath !== 'src/solution.py') throw new Error('Delivery path is outside the allowed solution file');
  const candidateRef: StoredArtifact = { ...delivered, kind: 'candidate', cidCommitment: keccak256(toHex(delivered.cid)) };
  const candidate = await storage.get(candidateRef); verifyArtifact(candidate, candidateRef);
  if (run.mode === 'live') {
    if (!run.model || delivery.agentMetadata.modelLabel !== run.model.label ||
        delivery.agentMetadata.attempts !== run.model.attempts.length) throw new Error('Delivery live model/attempt metadata mismatch');
    const { verifyLiveEvidence } = await import('./verify-scripted.js');
    await verifyLiveEvidence(dir, run, policy, versions.images.pythonSandbox, candidate);
  }
  const evaluatorDir = join(dir, 'evaluator');
  await mkdir(evaluatorDir, { recursive: true });
  const candidatePath = join(evaluatorDir, 'solution.py');
  await writeFile(candidatePath, candidate, { flag: 'wx' });
  run.stage = 'Evaluating'; run.logs.push({ at: new Date().toISOString(), phase: 'Evaluating', message: '独立 Evaluator 从 RPC 确认 Submitted；从 Kubo 校验交付，在全新受限容器运行冻结验收案例。' });
  await persistRun(dir, run);
  const execution = await executeCandidate(task.templateId, candidatePath, 'private');
  await writeFile(join(evaluatorDir, 'execution.json'), jsonBytes(execution));
  const expectedCases = (JSON.parse(privateBytes.toString('utf8')) as { cases: { caseId: string; expected: unknown }[] }).cases;
  const report = reportSchema.parse({
    schemaVersion: 'agentbounty.verification.v1', scope: run.scope, evaluator: manifest.roles.evaluator,
    taskManifestCid: taskRef.cid, deliveryManifestCid: deliveryRef.cid, deliveryCommitment: job.deliverable,
    evaluationPolicyHash: task.evaluationPolicy.policyHash, runtimeImageDigest: versions.images.pythonSandbox, verifierVersion: 'container-json.v1',
    verdict: execution.verdict, summary: execution.summary, cases: execution.cases.map(item => {
      const expected = expectedCases.find(test => test.caseId === item.caseId);
      if (!expected) throw new Error('Evaluator returned an unknown case');
      return { caseId: item.caseId, result: item.result, durationMs: item.durationMs,
        observedOutputHash: item.observedOutputHash === null ? null : outputHash(item.observedOutput), expectedOutputHash: outputHash(expected.expected) };
    }), startedAt: new Date(execution.startedAt).toISOString(), finishedAt: new Date(execution.finishedAt).toISOString(),
  });
  if (report.verdict !== 'infrastructure_error' && (report.summary.total !== expectedCases.length ||
      report.cases.length !== expectedCases.length || new Set(report.cases.map(item => item.caseId)).size !== expectedCases.length)) throw new Error('Evaluator case coverage mismatch');
  if (report.verdict === 'pass' && (report.summary.failed !== 0 || report.summary.passed !== expectedCases.length)) throw new Error('Evaluator pass summary mismatch');
  const reportArtifact = await storage.put(jsonBytes(report), 'report', 'reports/verification.json', 'application/json', dir);
  run.artifacts.push(reportArtifact); run.verification = report; await persistRun(dir, run);
  if (report.verdict === 'infrastructure_error') {
    run.status = 'FAIL'; run.failure = '验收基础设施错误；未自动拒绝，链上任务保留 Submitted。'; run.finishedAt = new Date().toISOString();
    await persistRun(dir, run); throw new Error(run.failure);
  }
  if (run.mode === 'scripted' && (run.scenario === 'success') !== (report.verdict === 'pass')) throw new Error('Actual verdict differs from the declared demo scenario; no automatic settlement');
  // Re-read all scope/expiry checks inside the independent evaluator CLI immediately before signing.
  const command = report.verdict === 'pass' ? 'complete' : 'reject';
  const settlement = await runCli('evaluator', command, [run.scope.jobId, reportArtifact.cidCommitment], manifest.environmentId);
  run.transactions.push(await recordTransaction(wallet, 'evaluator', command, settlement.transactionHash));
  const tx = await wallet.publicClient.getTransaction({ hash: settlement.transactionHash });
  const { abis } = await loadDeployment();
  const decoded = decodeFunctionData({ abi: abis.escrow, data: tx.input });
  if (decoded.functionName !== command || decoded.args?.[0] !== id || decoded.args?.[1] !== reportArtifact.cidCommitment) throw new Error('Confirmed settlement input does not bind the report');
  run.settlement = { reportCid: reportArtifact.cid, reason: reportArtifact.cidCommitment,
    decodedReason: decoded.args[1] as string, transactionHash: settlement.transactionHash, verified: true };
  const { balancesAt } = await import('./verify-scripted.js');
  const receipt = await wallet.publicClient.getTransactionReceipt({ hash: settlement.transactionHash });
  run.balanceAfter = await balancesAt(wallet, abis.token, receipt.blockNumber);
  run.balanceAfterBlock = String(receipt.blockNumber);
  const final = await wallet.getJob(id);
  if (final.status !== (command === 'complete' ? 3 : 4)) throw new Error('Settlement final state mismatch');
  const before = run.balanceBefore; const after = run.balanceAfter;
  if (!before || !after || after.escrow !== before.escrow) throw new Error('Escrow liability was not cleared');
  const delta = (role: string) => BigInt(after[role]) - BigInt(before[role]);
  if (command === 'complete' ? delta('client') !== -100000000n || delta('provider') !== 90000000n || delta('evaluator') !== 5000000n || delta('treasury') !== 5000000n
    : ['client', 'provider', 'evaluator', 'treasury', 'escrow'].some(role => delta(role) !== 0n)) throw new Error('Actual token balance changes mismatch');
  run.status = 'PASS'; run.stage = command === 'complete' ? 'Completed' : 'Rejected'; run.finishedAt = new Date().toISOString();
  run.logs.push({ at: run.finishedAt, phase: run.stage, message: command === 'complete'
    ? '验收通过，成功回执确认分账 90 / 5 / 5 BOUNTY，报告与交易输入一致。'
    : '验收实际失败，指定 Evaluator 拒绝，成功回执与余额确认 100 BOUNTY 全额退款。' });
  await persistRun(dir, run);
  return { ok: true, runId, jobId: run.scope.jobId, verdict: report.verdict, transactionHash: settlement.transactionHash };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) { console.error('Usage: evaluate RUN_UUID'); process.exitCode = 1; }
  else evaluateRun(process.argv[2]).then(result => console.log(JSON.stringify(result))).catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
}
