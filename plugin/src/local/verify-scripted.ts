import { SEALED_SOURCE, openSource } from './sealed-source.js';
import { constants } from 'node:fs';
import { readFile, lstat, open } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeFunctionData, decodeEventLog, keccak256, zeroAddress, type Abi, type Hash, type Hex } from 'viem';
import { z } from 'zod';
import { loadDeployment, PROJECT_ROOT } from './manifest.js';
import { LocalWalletAdapter, type Job } from './wallet.js';
import { listRunIds, loadRun, outputHash } from './evaluate.js';
import { fixtureDir } from './scripted.js';
import { KuboStorage, readArchivedArtifact } from './storage.js';
import { taskSchema, deliverySchema, reportSchema, templateIdSchema, type DemoRun } from './demo-schema.js';
import { buildRepairPrompt, parseAgyStream, repairFeedback } from './agy.js';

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
export async function verifyExecution(record: Buffer, suite: 'public' | 'private', template: string, candidate: Buffer,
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
// This verifies the trusted controller's CLI generation record. It does not
// claim that a local stdout archive proves a remote provider's identity.
export async function verifyLiveEvidence(dir: string, run: DemoRun, policyBytes: Buffer, imageDigest: string,
  finalCandidate?: Buffer): Promise<void> {
  if (run.mode === 'interactive') {
    check(run.modelCalls === 0 && !run.model, 'Interactive usage must remain unmeasured');
    return;
  }
  if (run.mode === 'scripted') {
    check(run.modelCalls === 0 && !run.model, 'Scripted run claims model generation');
    return;
  }
  const model = run.model;
  check(model && model.provider === 'agy-cli' && model.invocationSemantics === 'cli-generations' &&
    model.attempts.length === run.modelCalls, 'Live generation count/provider mismatch');
  check(model.reportedModel === null, 'Live run claims an unverified returned model identity');
  const initialSource = (await readFile(join(fixtureDir(run.templateId), 'src/solution.py'))).toString('utf8');
  const publicCases = (await readFile(join(fixtureDir(run.templateId), 'public-cases.json'))).toString('utf8');
  let currentSource = initialSource; let feedback: unknown = null;
  let finalAttemptCandidate: Buffer | null = null; let finalPublicRecord: Buffer | null = null;
  for (const [index, attempt] of model.attempts.entries()) {
    const base = `provider/attempts/${index + 1}`;
    check(attempt.attempt === index + 1 && attempt.requestPath === `${base}/request.txt` &&
      attempt.responsePath === `${base}/response.ndjson`, 'Live attempt request/response path mismatch');
    check(attempt.finishedAt === null ? attempt.status === 'running' :
      attempt.status !== 'running' && Date.parse(attempt.finishedAt) >= Date.parse(attempt.startedAt), 'Live attempt timing/status mismatch');
    const request = await readRunFile(dir, attempt.requestPath, true);
    check(request && request.length > 0 && sha256(request) === attempt.requestHash, 'Live request bytes/hash mismatch');
    check(request.equals(Buffer.from(buildRepairPrompt(run.templateId, initialSource, currentSource, publicCases, feedback), 'utf8')),
      'Live request differs from the frozen public task and prior test feedback');
    const response = await readRunFile(dir, attempt.responsePath, attempt.responseHash !== null);
    if (response) check(attempt.responseHash !== null && sha256(response) === attempt.responseHash, 'Live response bytes/hash mismatch');
    else check(attempt.responseHash === null, 'Live attempt is missing its response');
    const invocationRecord = await readRunFile(dir, `${base}/invocation.json`, attempt.responseHash !== null);
    const invocation = invocationRecord ? z.object({ exitCode: z.number().int().nullable(), timedOut: z.boolean(), error: z.string().nullable(),
      stderrBytes: z.number().int().nonnegative().max(65536), stdoutBytes: z.number().int().nonnegative() })
      .parse(JSON.parse(invocationRecord.toString('utf8'))) : null;
    if (invocation) check(response && invocation.stdoutBytes === response.byteLength, 'Live invocation stdout count differs from response');
    const hasCandidate = attempt.candidatePath !== null || attempt.candidateHash !== null;
    check((attempt.candidatePath === null) === (attempt.candidateHash === null), 'Live candidate path/hash mismatch');
    check((attempt.publicReportPath === null) === (attempt.publicVerdict === null), 'Live public report path/verdict mismatch');
    if (!hasCandidate) {
      check(['running', 'model_error', 'infrastructure_error'].includes(attempt.status) && attempt.publicReportPath === null,
        'Generated live attempt lacks a candidate');
      check(attempt.usage === null, 'Unparsed model response cannot claim token usage');
      continue;
    }
    check(invocation && invocation.exitCode === 0 && !invocation.timedOut && invocation.error === null,
      'Generated live candidate contradicts CLI process outcome');
    check(response && ['generated', 'pass', 'fail', 'infrastructure_error'].includes(attempt.status), 'Live candidate lacks successful CLI generation');
    check(attempt.candidatePath === `${base}/solution.py`, 'Live candidate path mismatch');
    const candidate = await readRunFile(dir, attempt.candidatePath, true, 262143);
    const generation = parseAgyStream(response.toString('utf8'));
    check(candidate && sha256(candidate) === attempt.candidateHash && candidate.equals(Buffer.from(generation.solution, 'utf8')),
      'Live candidate differs from agy response bytes');
    check(JSON.stringify(generation.usage) === JSON.stringify(attempt.usage), 'Live token usage differs from agy response');
    currentSource = candidate.toString('utf8');
    if (attempt.publicReportPath !== null) {
      check(attempt.publicReportPath === `${base}/public-execution.json`, 'Live public report path mismatch');
      const record = await readRunFile(dir, attempt.publicReportPath, true);
      check(record, 'Live attempt has no public execution evidence');
      const execution = await verifyExecution(record, 'public', run.templateId, candidate, policyBytes, imageDigest);
      check(execution.verdict === attempt.publicVerdict && attempt.status ===
        (execution.verdict === 'infrastructure_error' ? 'infrastructure_error' : execution.verdict), 'Live public verdict/status mismatch');
      feedback = repairFeedback(execution);
      finalAttemptCandidate = candidate; finalPublicRecord = record;
    } else check(attempt.status === 'generated' || attempt.status === 'infrastructure_error', 'Finished live attempt lacks its public test report');
  }
  if (finalCandidate) {
    const last = model.attempts.at(-1);
    check(last && ['pass', 'fail'].includes(last.status) && finalAttemptCandidate && finalPublicRecord,
      'Submitted live run lacks its last actual generated and tested candidate');
    const providerCandidate = await readRunFile(dir, 'provider/src/solution.py', true, 262143);
    const publicRecord = await readRunFile(dir, 'public-execution.json', true);
    check(providerCandidate && providerCandidate.equals(finalCandidate) && finalCandidate.equals(finalAttemptCandidate),
      'Final live candidate is not the last agy generated candidate');
    check(publicRecord && publicRecord.equals(finalPublicRecord), 'Final public record differs from the last live attempt');
  }
}
export async function balancesAt(wallet: LocalWalletAdapter, abi: Abi, blockNumber: bigint): Promise<Record<string, string>> {
  const roles = wallet.manifest.roles;
  const entries = [...Object.entries(roles).filter(([role]) => role !== 'deployer'), ['escrow', wallet.manifest.escrowAddress]];
  return Object.fromEntries(await Promise.all(entries.map(async ([role, address]) => [role,
    String(await wallet.publicClient.readContract({ address: wallet.manifest.tokenAddress, abi, functionName: 'balanceOf', args: [address], blockNumber })),
  ])));
}

export interface FundReceipt {
  transactionHash: Hash; status: 'success' | 'reverted'; blockNumber: bigint;
  logs: readonly { address: string; data: Hex; topics: readonly Hex[]; logIndex: number | null }[];
}
export interface FundAttribution {
  schemaVersion: 'agentbounty.fund-attribution.v1'; verified: true; jobId: string;
  fundTransactionHash: Hash; settlementTransactionHash: Hash;
  transfers: { phase: 'fund' | 'complete' | 'reject'; transactionHash: Hash; blockNumber: string;
    logIndex: number | null; from: string; to: string; valueBaseUnits: string }[];
  jobAttributedDelta: Record<string, string>; windowDelta: Record<string, string>; otherActivityDelta: Record<string, string>;
  windowContainsOtherActivity: boolean;
  escrowLiability: { fundedBaseUnits: string; releasedBaseUnits: string; remainingBaseUnits: '0' };
}

/** The caller first checks each receipt against its canonical RPC block and transaction.
 * The whole-account historical window may include other jobs. Only this job's
 * successful fund and settlement receipts establish its token attribution. */
export function verifyJobFundAttribution(input: {
  jobId: bigint; job: Pick<Job, 'client' | 'provider' | 'evaluator' | 'budget'>;
  escrowAddress: string; tokenAddress: string; treasuryAddress: string;
  platformFeeBP: number; evaluatorFeeBP: number; abis: { escrow: Abi; token: Abi };
  funding: FundReceipt; settlement: FundReceipt; command: 'complete' | 'reject';
  before: Record<string, string>; after: Record<string, string>;
}): FundAttribution {
  const { job, funding, settlement, command } = input;
  check(job.budget > 0n && funding.status === 'success' && settlement.status === 'success' &&
    funding.transactionHash !== settlement.transactionHash && funding.blockNumber < settlement.blockNumber, 'Invalid funds receipt sequence');
  check(Number.isInteger(input.platformFeeBP) && input.platformFeeBP >= 0 && Number.isInteger(input.evaluatorFeeBP) &&
    input.evaluatorFeeBP >= 0 && input.platformFeeBP + input.evaluatorFeeBP <= 10000, 'Invalid settlement fee rates');
  const decode = (receipt: FundReceipt, address: string, abi: Abi) => receipt.logs.filter(log => same(log.address, address)).map(log => {
    try { return { log, event: decodeEventLog({ abi, data: log.data, topics: log.topics as [Hex, ...Hex[]] }) }; }
    catch { return null; }
  }).filter((item): item is NonNullable<typeof item> => item !== null);
  const escrowEvent = (receipt: FundReceipt, name: string) => {
    const events = decode(receipt, input.escrowAddress, input.abis.escrow).filter(item => item.event.eventName === name);
    check(events.length === 1, 'Missing or repeated funds job event');
    const args = events[0].event.args as unknown as Record<string, unknown>;
    check(args.jobId === input.jobId, 'Funds receipt belongs to another job'); return args;
  };
  check(escrowEvent(funding, 'JobFunded').amount === job.budget, 'Funded event amount mismatch');
  const platformFee = job.budget * BigInt(input.platformFeeBP) / 10000n;
  const evaluatorFee = job.budget * BigInt(input.evaluatorFeeBP) / 10000n;
  const providerPayout = job.budget - platformFee - evaluatorFee;
  const final = escrowEvent(settlement, command === 'complete' ? 'JobCompleted' : 'JobRejected');
  if (command === 'complete') check(final.providerPayout === providerPayout && final.evaluatorPayout === evaluatorFee &&
    final.platformFee === platformFee, 'Completed event payout mismatch');
  else check(typeof final.rejectedBy === 'string' && same(final.rejectedBy, job.evaluator), 'Funded rejection is not from its evaluator');
  type Transfer = { from: string; to: string; value: bigint };
  const expectTransfers = (receipt: FundReceipt, expected: Transfer[], phase: 'fund' | 'complete' | 'reject') => {
    const actual = decode(receipt, input.tokenAddress, input.abis.token).filter(item => item.event.eventName === 'Transfer');
    check(actual.length === expected.length, 'Funds receipt token transfer count mismatch');
    const remaining = [...expected];
    return actual.map(({ log, event }) => {
      const args = event.args as unknown as Transfer;
      check(typeof args.from === 'string' && typeof args.to === 'string' && typeof args.value === 'bigint', 'Malformed token transfer');
      const index = remaining.findIndex(item => same(item.from, args.from) && same(item.to, args.to) && item.value === args.value);
      check(index >= 0, 'Funds receipt token transfer recipient/amount mismatch'); remaining.splice(index, 1);
      return { phase, transactionHash: receipt.transactionHash, blockNumber: String(receipt.blockNumber), logIndex: log.logIndex,
        from: args.from, to: args.to, valueBaseUnits: String(args.value) };
    });
  };
  const expectedFinal: Transfer[] = command === 'reject' ? [{ from: input.escrowAddress, to: job.client, value: job.budget }] : [
    ...(platformFee > 0n ? [{ from: input.escrowAddress, to: input.treasuryAddress, value: platformFee }] : []),
    ...(evaluatorFee > 0n ? [{ from: input.escrowAddress, to: job.evaluator, value: evaluatorFee }] : []),
    { from: input.escrowAddress, to: job.provider, value: providerPayout },
  ];
  const transfers = [...expectTransfers(funding, [{ from: job.client, to: input.escrowAddress, value: job.budget }], 'fund'),
    ...expectTransfers(settlement, expectedFinal, command)];
  const roles = { client: job.client, provider: job.provider, evaluator: job.evaluator, treasury: input.treasuryAddress, escrow: input.escrowAddress };
  const jobAttributedDelta: Record<string, string> = {}; const windowDelta: Record<string, string> = {}; const otherActivityDelta: Record<string, string> = {};
  for (const [role, address] of Object.entries(roles)) {
    check(typeof input.before[role] === 'string' && typeof input.after[role] === 'string', 'Missing funds historical snapshot');
    const attributed = transfers.reduce((total, transfer) => total + (same(transfer.to, address) ? BigInt(transfer.valueBaseUnits) : 0n)
      - (same(transfer.from, address) ? BigInt(transfer.valueBaseUnits) : 0n), 0n);
    const window = BigInt(input.after[role]) - BigInt(input.before[role]);
    jobAttributedDelta[role] = String(attributed); windowDelta[role] = String(window); otherActivityDelta[role] = String(window - attributed);
  }
  const released = expectedFinal.reduce((sum, transfer) => sum + transfer.value, 0n);
  check(released === job.budget && jobAttributedDelta.escrow === '0', 'This job retains an escrow liability');
  return { schemaVersion: 'agentbounty.fund-attribution.v1', verified: true, jobId: String(input.jobId),
    fundTransactionHash: funding.transactionHash, settlementTransactionHash: settlement.transactionHash, transfers,
    jobAttributedDelta, windowDelta, otherActivityDelta, windowContainsOtherActivity: Object.values(otherActivityDelta).some(value => BigInt(value) !== 0n),
    escrowLiability: { fundedBaseUnits: String(job.budget), releasedBaseUnits: String(released), remainingBaseUnits: '0' } };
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
    bytes.set(ref.kind, ref.kind === 'candidate' && ref.mediaType === SEALED_SOURCE ? await openSource(runId, original) : original);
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
  await verifyLiveEvidence(dir, run, policyBytes, versions.images.pythonSandbox, bytes.get('candidate'));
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
    check(delivery.mode === run.mode && delivery.agentMetadata.modelCalls === run.modelCalls, 'Delivery mode/model call metadata differs from run');
    if (run.mode === 'live') check(run.model && delivery.agentMetadata.controllerVersion === 'agy-cli.v1' &&
      delivery.agentMetadata.modelLabel === run.model.label && delivery.agentMetadata.attempts === run.model.attempts.length,
      'Delivery live controller/model/attempt metadata differs from generation evidence');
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
    const names: Record<string, string> = { create: 'createJob', 'set-provider': 'setProvider', 'set-budget': 'setBudget', approve: 'approve', fund: 'fund', submit: 'submit', complete: 'complete', reject: 'reject' };
    check(decoded.functionName === names[item.command], 'Transaction method differs from timeline');
    const args = decoded.args ?? [];
    if (item.command === 'create') {
      check((same(String(args[0]), job.provider) || same(String(args[0]), zeroAddress) && run.transactions.some(item => item.command === 'set-provider')) &&
        same(String(args[1]), job.evaluator) && args[2] === job.expiredAt && args[3] === ref('task').cidCommitment, 'Creation fields mismatch');
      const event = receipt.logs.filter(log => same(log.address, manifest.escrowAddress)).map(log => {
        try { return decodeEventLog({ abi: abis.escrow, data: log.data, topics: log.topics }); } catch { return null; }
      }).find(log => log?.eventName === 'JobCreated');
      check(event && (event.args as unknown as { jobId: bigint }).jobId === id, 'Creation event job ID mismatch');
    } else if (item.command === 'approve') check(same(String(args[0]), manifest.escrowAddress) && args[1] === 100000000n, 'Approve scope mismatch');
    else {
      check(args[0] === id, 'Transaction job ID mismatch');
      if (item.command === 'set-provider') check(item.role === 'client' && same(String(args[1]), job.provider), 'Provider assignment signer/scope mismatch');
      if (['set-budget', 'fund'].includes(item.command)) check(args[1] === 100000000n, 'Budget mismatch');
      if (item.command === 'submit') check(args[1] === ref('delivery').cidCommitment, 'Submit commitment mismatch');
      if (['complete', 'reject'].includes(item.command)) check(args[1] === ref('report').cidCommitment, 'Settlement report commitment mismatch');
    }
    return { item, receipt, tx, decoded };
  }));
  check(new Set(transactions.map(tx => tx.item.hash)).size === transactions.length, 'Repeated transaction in evidence');
  for (let i = 1; i < transactions.length; i++) check(transactions[i].receipt.blockNumber > transactions[i - 1].receipt.blockNumber, 'Transaction ordering mismatch');
  check(transactions.length > 0 && transactions[0].item.command === 'create', 'Run has no confirmed creation');
  const creationProvider = String(transactions[0].decoded.args?.[0]);
  const assignment = transactions.find(item => item.item.command === 'set-provider');
  if (same(creationProvider, zeroAddress)) {
    const funding = transactions.find(item => item.item.command === 'fund');
    check(assignment && funding && assignment.receipt.blockNumber < funding.receipt.blockNumber, 'Open task lacks its confirmed provider assignment before funding');
  } else check(!assignment, 'A task created with a provider cannot include another assignment');
  if (run.balanceBefore) {
    check(run.balanceBeforeBlock, 'Missing initial balance block');
    const before = await balancesAt(wallet, abis.token, BigInt(run.balanceBeforeBlock));
    for (const key of Object.keys(before)) check(before[key] === run.balanceBefore[key], 'Initial historical balance mismatch');
  }
  let fundAttribution: FundAttribution | null = null;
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
    const funding = transactions.filter(item => item.item.command === 'fund');
    check(funding.length === 1, 'Settlement requires exactly one confirmed fund receipt');
    fundAttribution = verifyJobFundAttribution({ jobId: id, job, escrowAddress: manifest.escrowAddress, tokenAddress: manifest.tokenAddress,
      treasuryAddress: manifest.treasuryAddress, platformFeeBP: manifest.platformFeeBP, evaluatorFeeBP: manifest.evaluatorFeeBP, abis,
      funding: funding[0].receipt, settlement: last.receipt, command, before: run.balanceBefore, after });
  } else check(run.status !== 'PASS', 'PASS run is missing a settlement');
  return { run, job, transactions: transactions.length, artifacts: run.artifacts.length, fundAttribution };
}

export function parseVerifyArgs(args: string[]): { target: string; mode?: 'live' | 'scripted' } {
  const usage = 'Usage: verify-scripted all|RUN_UUID [--mode live|scripted]';
  check((args.length === 1 || args.length === 3) &&
    (args[0] === 'all' || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(args[0])), usage);
  if (args.length === 1) return { target: args[0] };
  check(args[1] === '--mode' && (args[2] === 'live' || args[2] === 'scripted'), usage);
  return { target: args[0], mode: args[2] };
}
async function main() {
  const args = parseVerifyArgs(process.argv.slice(2));
  const ids = args.target === 'all' ? await listRunIds() : [args.target];
  const results = [];
  for (const id of ids) {
    const { run } = await loadRun(id);
    if (args.mode && run.mode !== args.mode) {
      check(args.target === 'all', `Selected run mode is ${run.mode}; requested mode is ${args.mode}`);
      continue;
    }
    if (args.target === 'all' && run.status !== 'PASS') continue;
    const result = await verifyScriptedRun(id, { kubo: true });
    results.push({ runId: id, jobId: result.run.scope!.jobId, mode: result.run.mode, modelCalls: result.run.modelCalls,
      transactions: result.transactions, artifacts: result.artifacts, status: 'PASS' });
  }
  check(results.length > 0, 'No completed demo evidence exists');
  const modes = [...new Set(results.map(result => result.mode))].sort();
  console.log(JSON.stringify({ ok: true, mode: modes.length === 1 ? modes[0] : 'mixed', modes,
    modelCalls: results.reduce((total, result) => total + result.modelCalls, 0), results }));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
