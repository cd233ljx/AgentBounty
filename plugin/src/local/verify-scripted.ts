import { constants } from 'node:fs';
import { readFile, readdir, lstat, open } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeFunctionData, decodeEventLog, keccak256, type Abi, type Hash } from 'viem';
import { z } from 'zod';
import { loadDeployment, PROJECT_ROOT } from './manifest.js';
import { LocalWalletAdapter, type Job } from './wallet.js';
import { loadRun, outputHash } from './evaluate.js';
import { RUNS_ROOT, fixtureDir } from './scripted.js';
import { KuboStorage, readArchivedArtifact } from './storage.js';
import { taskSchema, deliverySchema, reportSchema, templateIdSchema } from './demo-schema.js';

function check(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const sha256 = (bytes: Uint8Array) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const countSchema = z.number().int().nonnegative();
const summaryFields = ['total', 'passed', 'failed', 'timedOut'] as const;
const executionSchema = z.object({
  schemaVersion: z.literal('agentbounty.executor-report.v1'), verifierVersion: z.literal('agentbounty.executor.v1'),
  templateId: templateIdSchema, suite: z.enum(['public', 'private']), hashAlgorithm: z.literal('sha256'),
  verdict: z.enum(['pass', 'fail', 'infrastructure_error']), imageDigest: z.string(),
  policyHash: z.string().regex(/^sha256:[0-9a-f]{64}$/), candidateHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
  summary: z.object({ total: countSchema, passed: countSchema, failed: countSchema,
    timedOut: countSchema, infrastructureErrors: countSchema }),
  cases: z.array(z.object({ caseId: z.string(),
    result: z.enum(['pass', 'mismatch', 'invalid_json', 'resource_limit', 'runtime_error', 'timeout', 'output_limit', 'infrastructure_error']),
    durationMs: countSchema, expectedOutputHash: z.string().regex(/^sha256:[0-9a-f]{64}$/),
    observedOutputHash: z.string().regex(/^sha256:[0-9a-f]{64}$/).nullable(), observedOutput: z.unknown() })),
  startedAt: z.string().datetime(), finishedAt: z.string().datetime(),
});
type Execution = z.infer<typeof executionSchema>;

async function readRunFile(dir: string, relativePath: string, required: boolean, limit = 2 * 1024 * 1024): Promise<Buffer | null> {
  const parts = relativePath.split('/'); let current = dir;
  try {
    for (const [index, part] of parts.entries()) {
      current = join(current, part);
      const stat = await lstat(current);
      check(!stat.isSymbolicLink() && (index === parts.length - 1 ? stat.isFile() && stat.size <= limit : stat.isDirectory()), 'Unsafe execution evidence file');
    }
    const file = await open(current, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const stat = await file.stat();
      check(stat.isFile() && stat.size <= limit, 'Execution evidence exceeds size limit');
      const buffer = Buffer.alloc(limit + 1); let size = 0;
      while (size < buffer.byteLength) {
        const { bytesRead } = await file.read(buffer, size, buffer.byteLength - size, null);
        if (bytesRead === 0) break;
        size += bytesRead;
      }
      check(size <= limit, 'Execution evidence exceeds size limit');
      return buffer.subarray(0, size);
    } finally { await file.close(); }
  } catch (error) {
    if (!required && (error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value);
  if (typeof value === 'number') { check(Number.isFinite(value), 'Non-finite JSON output'); return JSON.stringify(value); }
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  check(value && typeof value === 'object', 'Invalid JSON output');
  const object = value as Record<string, unknown>;
  return '{' + Object.keys(object).sort().map(key => JSON.stringify(key) + ':' + canonicalJson(object[key])).join(',') + '}';
}

function matchSummary(execution: Execution, summary: { total: number; passed: number; failed: number; timedOut: number }, message: string) {
  for (const key of summaryFields) check(execution.summary[key] === summary[key], message);
}

// These checks bind records from the trusted external driver to the committed
// candidate and frozen rules. Local logs cannot cryptographically prove CPU execution.
async function verifyExecution(record: Buffer, suite: 'public' | 'private', template: string, candidate: Buffer,
  policyBytes: Buffer, imageDigest: string): Promise<Execution> {
  const execution = executionSchema.parse(JSON.parse(record.toString('utf8')));
  check(execution.suite === suite && execution.templateId === template, 'Execution suite/template mismatch');
  check(execution.candidateHash === sha256(candidate) && execution.policyHash === sha256(policyBytes) &&
    execution.imageDigest === imageDigest, 'Execution candidate, policy or image mismatch');
  check(Date.parse(execution.finishedAt) >= Date.parse(execution.startedAt), 'Invalid execution timing');
  const policy = JSON.parse(policyBytes.toString('utf8')) as { imageDigest: string; caseHashes: Record<string, string> };
  check(policy.imageDigest === imageDigest, 'Frozen policy image mismatch');
  const caseBytes = await readFile(join(fixtureDir(template), `${suite}-cases.json`));
  check(policy.caseHashes[suite] === sha256(caseBytes), 'Frozen execution case bundle changed');
  const bundle = z.object({ schemaVersion: z.literal('agentbounty.cases.v1'), templateId: templateIdSchema,
    cases: z.array(z.object({ caseId: z.string(), expected: z.unknown() })) }).parse(JSON.parse(caseBytes.toString('utf8')));
  check(bundle.templateId === template && bundle.cases.length > 0, 'Invalid frozen execution cases');
  check(execution.summary.total === execution.cases.length && execution.cases.length <= bundle.cases.length, 'Execution case count mismatch');
  let passed = 0; let infrastructureErrors = 0; let timedOut = 0;
  for (const [index, item] of execution.cases.entries()) {
    const expected = bundle.cases[index];
    check(item.caseId === expected.caseId && item.expectedOutputHash === sha256(Buffer.from(canonicalJson(expected.expected))), 'Execution case identity/expected output mismatch');
    if (item.result === 'pass' || item.result === 'mismatch') {
      check(item.observedOutputHash !== null && Object.hasOwn(item, 'observedOutput'), 'Execution lacks its observed JSON output');
      check(item.observedOutputHash === sha256(Buffer.from(canonicalJson(item.observedOutput))), 'Execution observed output hash mismatch');
      check((item.observedOutputHash === item.expectedOutputHash) === (item.result === 'pass'), 'Execution output hashes contradict result');
      if (item.result === 'pass') passed++;
    } else check(item.observedOutputHash === null && item.observedOutput === null, 'Failed execution must not claim a parsed output');
    if (item.result === 'infrastructure_error') infrastructureErrors++;
    if (item.result === 'timeout') timedOut++;
  }
  const preflightError = execution.cases.length === 0 && execution.verdict === 'infrastructure_error';
  check(execution.summary.passed === passed && execution.summary.timedOut === timedOut &&
    execution.summary.failed === execution.cases.length - passed - infrastructureErrors &&
    execution.summary.infrastructureErrors === (preflightError ? 1 : infrastructureErrors), 'Execution summary contradicts its cases');
  const verdict = execution.summary.infrastructureErrors > 0 ? 'infrastructure_error' : execution.summary.failed > 0 ? 'fail' : 'pass';
  check(execution.verdict === verdict, 'Execution verdict contradicts its summary');
  if (execution.verdict !== 'infrastructure_error') check(execution.cases.length === bundle.cases.length, 'Execution omitted frozen cases');
  return execution;
}
export async function balancesAt(wallet: LocalWalletAdapter, abi: Abi, blockNumber: bigint): Promise<Record<string, string>> {
  const roles = wallet.manifest.roles;
  const entries = [...Object.entries(roles).filter(([role]) => role !== 'deployer'), ['escrow', wallet.manifest.escrowAddress]];
  return Object.fromEntries(await Promise.all(entries.map(async ([role, address]) => [role,
    String(await wallet.publicClient.readContract({ address: wallet.manifest.tokenAddress, abi, functionName: 'balanceOf', args: [address], blockNumber })),
  ])));
}
export async function verifyScriptedRun(runId: string, options: { wallet?: LocalWalletAdapter; kubo?: boolean; blockNumber?: bigint } = {}) {
  const { dir, run } = await loadRun(runId);
  check(run.scope, 'Run has no confirmed job scope');
  const wallet = options.wallet ?? await LocalWalletAdapter.fromManifest({ role: 'client', expectedEnvironmentId: run.scope.environmentId });
  const { manifest, abis } = await loadDeployment();
  check(run.scope.environmentId === manifest.environmentId && same(run.scope.escrowAddress, manifest.escrowAddress), 'Run belongs to another deployment');
  const id = BigInt(run.scope.jobId);
  const job = await wallet.publicClient.readContract({ address: manifest.escrowAddress, abi: abis.escrow, functionName: 'getJob', args: [id], blockNumber: options.blockNumber }) as Job;
  const jobCount = await wallet.publicClient.readContract({ address: manifest.escrowAddress, abi: abis.escrow, functionName: 'jobCount', blockNumber: options.blockNumber }) as bigint;
  check(id >= 1n && id <= jobCount, 'Invalid run job ID');
  const bytes = new Map<string, Buffer>();
  const storage = options.kubo ? new KuboStorage() : null;
  for (const ref of run.artifacts) {
    check(!bytes.has(ref.kind), 'Duplicate artifact kind');
    const original = await readArchivedArtifact(dir, ref);
    if (storage) check((await storage.get(ref)).equals(original), 'Kubo differs from archived artifact');
    bytes.set(ref.kind, original);
  }
  const ref = (kind: string) => { const found = run.artifacts.find(item => item.kind === kind); check(found, `Missing ${kind} reference`); return found; };
  const task = taskSchema.parse(JSON.parse(bytes.get('task')!.toString('utf8')));
  check(job.description === ref('task').cidCommitment && same(task.client, job.client) && same(task.evaluator, job.evaluator), 'Task is not bound to the on-chain job');
  check(task.templateId === run.templateId && run.source.initial === bytes.get('input')!.toString('utf8'), 'Initial source does not match the archived input');
  for (const input of task.inputArtifacts) check(run.artifacts.some(item => item.cid === input.cid && item.contentHash === input.contentHash && item.byteLength === input.byteLength && item.logicalPath === input.logicalPath), 'Task input reference mismatch');
  const policyBytes = await readFile(join(fixtureDir(task.templateId), 'policy.json'));
  const versions = z.object({ images: z.object({ pythonSandbox: z.string().regex(/^python@sha256:[0-9a-f]{64}$/) }) })
    .parse(JSON.parse(await readFile(join(PROJECT_ROOT, 'versions.json'), 'utf8')));
  check(keccak256(policyBytes) === task.evaluationPolicy.policyHash && task.runtimeImageDigest === versions.images.pythonSandbox,
    'Task execution policy or pinned image changed');
  const publicRecord = await readRunFile(dir, 'public-execution.json', run.status === 'PASS' || run.publicTests !== null || bytes.has('delivery'));
  const privateRecord = await readRunFile(dir, 'evaluator/execution.json', run.status === 'PASS' || run.verification !== null || run.settlement !== null || bytes.has('report'));
  let publicExecution: Execution | null = null; let privateExecution: Execution | null = null;
  if (publicRecord || privateRecord) {
    check(run.source.candidate.length > 0, 'Execution exists without a prepared candidate');
    const candidate = bytes.get('candidate') ?? await readRunFile(dir, 'provider/src/solution.py', true, 262144);
    check(candidate && candidate.toString('utf8') === run.source.candidate, 'Execution candidate differs from the displayed source');
    if (publicRecord) {
      publicExecution = await verifyExecution(publicRecord, 'public', task.templateId, candidate, policyBytes, versions.images.pythonSandbox);
      if (run.publicTests) matchSummary(publicExecution, run.publicTests, 'Displayed public summary differs from execution');
    }
    if (privateRecord) privateExecution = await verifyExecution(privateRecord, 'private', task.templateId, candidate, policyBytes, versions.images.pythonSandbox);
  }
  if (bytes.has('delivery')) {
    const delivery = deliverySchema.parse(JSON.parse(bytes.get('delivery')!.toString('utf8')));
    check(delivery.taskManifestCid === ref('task').cid && delivery.runId === runId && JSON.stringify(delivery.scope) === JSON.stringify(run.scope) && same(delivery.provider, job.provider), 'Delivery scope mismatch');
    check(delivery.files[0].logicalPath === 'src/solution.py' && delivery.files[0].cid === ref('candidate').cid &&
      delivery.files[0].contentHash === ref('candidate').contentHash && run.source.candidate === bytes.get('candidate')!.toString('utf8'), 'Candidate source/reference mismatch');
    if (job.status >= 2) check(job.deliverable === ref('delivery').cidCommitment, 'Delivery is not bound to chain');
    if (run.publicTests) for (const key of ['total', 'passed', 'failed', 'timedOut'] as const) check(run.publicTests[key] === delivery.publicTestSummary[key], 'Public summary differs from delivery');
    check(publicExecution, 'Delivery lacks its actual public execution record');
    matchSummary(publicExecution, delivery.publicTestSummary, 'Delivery public summary differs from execution');
    check(delivery.publicTestSummary.durationMs === Date.parse(publicExecution.finishedAt) - Date.parse(publicExecution.startedAt), 'Delivery public timing differs from execution');
  }
  const verificationReport = bytes.has('report') ? reportSchema.parse(JSON.parse(bytes.get('report')!.toString('utf8'))) : null;
  if (run.verification) check(verificationReport && JSON.stringify(verificationReport) === JSON.stringify(run.verification), 'Displayed report differs from archived bytes');
  if (verificationReport) {
    check(privateExecution, 'Verification report lacks its actual private execution record');
    check(verificationReport.verdict === privateExecution.verdict && verificationReport.evaluationPolicyHash === task.evaluationPolicy.policyHash &&
      verificationReport.runtimeImageDigest === versions.images.pythonSandbox, 'Verification verdict/policy/image differs from execution');
    matchSummary(privateExecution, verificationReport.summary, 'Verification summary differs from execution');
    check(verificationReport.cases.length === privateExecution.cases.length &&
      Date.parse(verificationReport.startedAt) === Date.parse(privateExecution.startedAt) &&
      Date.parse(verificationReport.finishedAt) === Date.parse(privateExecution.finishedAt), 'Verification cases/timing differ from execution');
    const privateBytes = await readFile(join(fixtureDir(task.templateId), 'private-cases.json'));
    check(keccak256(privateBytes) === task.evaluationPolicy.casesHash, 'Task private case commitment changed');
    const expected = JSON.parse(privateBytes.toString('utf8')) as { cases: { caseId: string; expected: unknown }[] };
    for (const [index, item] of privateExecution.cases.entries()) {
      const reported = verificationReport.cases[index];
      const frozen = expected.cases[index];
      check(reported.caseId === item.caseId && reported.result === item.result && reported.durationMs === item.durationMs &&
        reported.expectedOutputHash === outputHash(frozen.expected) &&
        reported.observedOutputHash === (item.observedOutputHash === null ? null : outputHash(item.observedOutput)),
      'Verification case/output hashes differ from actual execution');
    }
  }
  if (run.status === 'PASS') check(publicExecution && privateExecution && verificationReport && run.verification && run.settlement,
    'PASS run requires real public/private execution, report and settlement');
  const transactions = await Promise.all(run.transactions.map(async item => {
    const [receipt, tx] = await Promise.all([wallet.publicClient.getTransactionReceipt({ hash: item.hash as Hash }), wallet.publicClient.getTransaction({ hash: item.hash as Hash })]);
    const block = await wallet.publicClient.getBlock({ blockNumber: receipt.blockNumber });
    check(receipt.status === 'success' && receipt.blockHash === block.hash && String(receipt.blockNumber) === item.blockNumber, 'Receipt is not a successful canonical confirmation');
    const role = manifest.roles[item.role as keyof typeof manifest.roles];
    check(role && same(tx.from, role) && tx.value === 0n, 'Transaction signer/value mismatch');
    const token = item.command === 'approve';
    check(tx.to && same(tx.to, token ? manifest.tokenAddress : manifest.escrowAddress), 'Transaction target mismatch');
    const decoded = decodeFunctionData({ abi: token ? abis.token : abis.escrow, data: tx.input });
    const names: Record<string, string> = { create: 'createJob', 'set-budget': 'setBudget', approve: 'approve', fund: 'fund', submit: 'submit', complete: 'complete', reject: 'reject' };
    check(decoded.functionName === names[item.command], 'Transaction method differs from timeline');
    const args = decoded.args ?? [];
    if (item.command === 'create') {
      check(same(String(args[0]), job.provider) && same(String(args[1]), job.evaluator) && args[2] === job.expiredAt && args[3] === ref('task').cidCommitment, 'Creation fields mismatch');
      const event = receipt.logs.filter(log => same(log.address, manifest.escrowAddress)).map(log => {
        try { return decodeEventLog({ abi: abis.escrow, data: log.data, topics: log.topics }); } catch { return null; }
      }).find(log => log?.eventName === 'JobCreated');
      check(event && (event.args as unknown as { jobId: bigint }).jobId === id, 'Creation event job ID mismatch');
    } else if (item.command === 'approve') check(same(String(args[0]), manifest.escrowAddress) && args[1] === 100000000n, 'Approve scope mismatch');
    else {
      check(args[0] === id, 'Transaction job ID mismatch');
      if (['set-budget', 'fund'].includes(item.command)) check(args[1] === 100000000n, 'Budget mismatch');
      if (item.command === 'submit') check(args[1] === ref('delivery').cidCommitment, 'Submit commitment mismatch');
      if (['complete', 'reject'].includes(item.command)) check(args[1] === ref('report').cidCommitment, 'Settlement report commitment mismatch');
    }
    return { item, receipt, tx, decoded };
  }));
  check(new Set(transactions.map(tx => tx.item.hash)).size === transactions.length, 'Repeated transaction in evidence');
  for (let i = 1; i < transactions.length; i++) check(transactions[i].receipt.blockNumber > transactions[i - 1].receipt.blockNumber, 'Transaction ordering mismatch');
  check(transactions.length > 0 && transactions[0].item.command === 'create', 'Run has no confirmed creation');
  if (run.balanceBefore) {
    check(run.balanceBeforeBlock, 'Missing initial balance block');
    const before = await balancesAt(wallet, abis.token, BigInt(run.balanceBeforeBlock));
    for (const key of Object.keys(before)) check(before[key] === run.balanceBefore[key], 'Initial historical balance mismatch');
  }
  if (run.settlement) {
    check(run.verification && bytes.has('report'), 'Settlement has no verification report');
    const report = reportSchema.parse(JSON.parse(bytes.get('report')!.toString('utf8')));
    check(JSON.stringify(report) === JSON.stringify(run.verification), 'Displayed report differs from archived bytes');
    check(JSON.stringify(report.scope) === JSON.stringify(run.scope) && report.taskManifestCid === ref('task').cid && report.deliveryManifestCid === ref('delivery').cid && report.deliveryCommitment === job.deliverable && same(report.evaluator, job.evaluator), 'Report scope mismatch');
    const last = transactions.at(-1)!;
    const command = report.verdict === 'pass' ? 'complete' : report.verdict === 'fail' ? 'reject' : null;
    check(command && last.item.command === command && last.item.hash === run.settlement.transactionHash &&
      run.settlement.reportCid === ref('report').cid && run.settlement.reason === ref('report').cidCommitment &&
      run.settlement.decodedReason === last.decoded.args?.[1] && job.status === (command === 'complete' ? 3 : 4), 'Settlement calldata/state mismatch');
    check(run.balanceBefore && run.balanceAfter, 'Settlement has no balance evidence');
    const after = await balancesAt(wallet, abis.token, last.receipt.blockNumber);
    check(run.balanceAfterBlock === String(last.receipt.blockNumber), 'Final balance block mismatch');
    for (const key of Object.keys(after)) check(after[key] === run.balanceAfter[key], 'Final historical balance mismatch');
    const delta = (key: string) => BigInt(after[key]) - BigInt(run.balanceBefore![key]);
    check(delta('escrow') === 0n, 'Escrow liability mismatch');
    check(command === 'complete' ? delta('client') === -100000000n && delta('provider') === 90000000n && delta('evaluator') === 5000000n && delta('treasury') === 5000000n
      : Object.keys(after).every(key => delta(key) === 0n), 'Confirmed funds mismatch');
  } else check(run.status !== 'PASS', 'PASS run is missing a settlement');
  return { run, job, transactions: transactions.length, artifacts: run.artifacts.length };
}

async function main() {
  const args = process.argv.slice(2);
  check(args.length === 1, 'Usage: verify-scripted all|RUN_UUID');
  const ids = args[0] === 'all' ? await readdir(RUNS_ROOT) : args;
  const results = [];
  for (const id of ids) {
    const { run } = await loadRun(id);
    if (args[0] === 'all' && run.status !== 'PASS') continue;
    const result = await verifyScriptedRun(id, { kubo: true });
    results.push({ runId: id, jobId: result.run.scope!.jobId, transactions: result.transactions, artifacts: result.artifacts, status: 'PASS' });
  }
  check(results.length > 0, 'No completed scripted evidence exists');
  console.log(JSON.stringify({ ok: true, mode: 'scripted', modelCalls: 0, results }));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
