import { SEALED_SOURCE, sealSource, openSource } from '../sealed-source.js';
import { constants, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { mkdir, open, readFile, readdir, writeFile, lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeEventLog, decodeFunctionData, encodeFunctionData, keccak256, toHex, zeroAddress, type Hex } from 'viem';
import { PROJECT_ROOT, loadDeployment, DEFAULT_MANIFEST_PATH } from '../manifest.js';
import { LocalWalletAdapter, type ValidatedContractCall } from '../wallet.js';
import { KuboStorage } from '../storage.js';
import { taskSchema, deliverySchema, reportSchema, runSchema, templateIdSchema, jsonBytes, type DemoRun, type StoredArtifact } from '../demo-schema.js';
import { PRIVATE_RUNS_ROOT, PROTOTYPE_RUNS_ROOT, fixtureDir, artifactRef, executeCandidate, recordTransaction, generateLiveCandidate, jsonValue } from '../scripted.js';
import { freezeCustomTask, type CustomTask } from '../custom-task.js';
import { loadAgyConfig } from '../agy.js';
import { balancesAt, verifyScriptedRun, verifyExecution } from '../verify-scripted.js';
import { outputHash } from '../evaluate.js';
import { atomicJson, readJson, acquire, acquireWaiting, alive, readJournal, transact, PRIVATE_ROOT } from './journal.js';
import { PrototypeError, type Scope, type Preparation, type RuntimeAdapter, type RuntimeEvent } from './types.js';
import type { LocalRole } from '../roles.js';
import { readEvaluationForResume } from './execution-cache.js';

export const RUNTIME_ROOT = PROTOTYPE_RUNS_ROOT;
const PREPARATIONS = join(PROJECT_ROOT, 'evidence/m4-20261011-prototype/preparations');
const SCRIPT = fileURLToPath(import.meta.url);
const requestPath = (requestId: string) => join(PRIVATE_ROOT, 'requests', createHash('sha256').update(requestId).digest('hex') + '.json');
const uuid = (value: string) => { if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new PrototypeError('INVALID_INPUT', 'Invalid runtime identifier'); return value; };
const directory = (runId: string) => join(existsSync(join(PRIVATE_RUNS_ROOT, uuid(runId))) ? PRIVATE_RUNS_ROOT : RUNTIME_ROOT, runId);
const now = () => new Date().toISOString();
interface PreparedTask extends Preparation { taskArtifact: StoredArtifact; artifacts: StoredArtifact[]; environmentId: string; }
interface RuntimeState { preparationId: string; bootstrap: boolean; requestId: string; workerPid: number | null; evaluatorPid?: number;
  cancelled: boolean; startedWorkers: number; lastError?: string; externalFunding?: boolean; }
const load = async (runId: string) => runSchema.parse(await readJson(join(directory(runId), 'evidence.json')));
const metadata = async (runId: string) => readJson<RuntimeState>(join(directory(runId), 'runtime.json'));
const save = async (_dir: string, run: DemoRun) => { runSchema.parse(run); await atomicJson(join(directory(run.runId), 'evidence.json'), run); };
const saveMeta = async (runId: string, state: RuntimeState) => atomicJson(join(directory(runId), 'runtime.json'), state);
async function event(runId: string, type: string, message: string, data?: Record<string, unknown>) {
  const release = await acquireWaiting(join(PRIVATE_ROOT, 'locks', 'events-' + uuid(runId) + '.lock'), runId);
  try {
    const path = join(directory(runId), 'events.json');
    const events = await readJson<RuntimeEvent[]>(path);
    events.push({ seq: events.length + 1, at: now(), type, message, ...(data ? { data } : {}) });
    await atomicJson(path, events);
    console.error(`[${now()}] RUN ${runId} ${type} | ${message}${data?.hash ? ' tx=' + data.hash : ''}`);
  } finally { await release(); }
}
async function log(run: DemoRun, phase: string, message: string) {
  run.stage = phase; run.logs.push({ at: now(), phase, message });
  await save(directory(run.runId), run); await event(run.runId, phase, message);
}
async function put(run: DemoRun, bytes: Uint8Array, kind: string, path: string, mediaType: string) {
  const old = run.artifacts.find(item => item.kind === kind);
  if (old) { await new KuboStorage().get(old); return old; }
  const artifact = await new KuboStorage().put(bytes, kind, path, mediaType, directory(run.runId));
  run.artifacts.push(artifact); await save(directory(run.runId), run); return artifact;
}
async function preparation(id: string): Promise<PreparedTask> {
  const prep = await readJson<PreparedTask>(join(PREPARATIONS, uuid(id), 'preparation.json'));
  const { manifest } = await loadDeployment();
  if (prep.environmentId !== manifest.environmentId) throw new PrototypeError('CHAIN_MISMATCH', 'Preparation belongs to another deployment');
  for (const artifact of prep.artifacts) await new KuboStorage().get(artifact);
  taskSchema.parse(JSON.parse((await new KuboStorage().get(prep.taskArtifact)).toString('utf8')));
  return prep;
}
export async function prepareTask(input: { templateId: string; customTask?: CustomTask }): Promise<Preparation> {
  const template = input.customTask ? await freezeCustomTask(input.customTask) : templateIdSchema.parse(input.templateId);
  const wallet = await LocalWalletAdapter.fromManifest({ role: 'client' }); const { manifest } = await loadDeployment();
  const preparationId = randomUUID(); const dir = join(PREPARATIONS, preparationId); await mkdir(dir, { recursive: true });
  const store = new KuboStorage(); const fixture = fixtureDir(template);
  const initial = await store.put(await readFile(join(fixture, 'src/solution.py')), 'input', 'src/solution.py', 'text/x-python', dir);
  const cases = await store.put(await readFile(join(fixture, 'public-cases.json')), 'public-cases', 'tests/public-cases.json', 'application/json', dir);
  const policy = await readFile(join(fixture, 'policy.json')); const privateCases = await readFile(join(fixture, 'private-cases.json'));
  const versions = await readJson<{ images: { pythonSandbox: string } }>(join(PROJECT_ROOT, 'versions.json'));
  const customDescription = template.startsWith('custom-') ? await readJson<{ title: string; description: string }>(join(fixture, 'description.json')) : null;
  const task = taskSchema.parse({ schemaVersion: 'agentbounty.task.v1', taskType: 'python-function-repair',
    title: customDescription?.title ?? (template === 'dedupe-stable-v1' ? '稳定去重：保留首次出现顺序' : '合并整数区间：处理空输入与嵌套'),
    description: customDescription?.description ?? '只修改 src/solution.py 中的 solve(payload)，通过冻结 JSON 输入输出案例。',
    templateId: template, templateVersion: '1.0.0', client: manifest.roles.client, evaluator: manifest.roles.evaluator,
    inputArtifacts: [artifactRef(initial), artifactRef(cases)], allowedPaths: ['src/solution.py'], runtimeImageDigest: versions.images.pythonSandbox,
    evaluationPolicy: { version: '1.0.0', policyHash: keccak256(policy), casesHash: keccak256(privateCases), comparison: 'strict-json',
      interface: 'solve(payload)', resourceLimits: JSON.parse(policy.toString('utf8')) }, capabilitiesRequired: ['python', 'json-function'], createdAt: now() });
  const taskArtifact = await store.put(jsonBytes(task), 'task', 'manifests/task.json', 'application/json', dir);
  const prep: PreparedTask = { preparationId, templateId: template, taskManifestCid: taskArtifact.cid, taskCommitment: taskArtifact.cidCommitment as Hex,
    budgetBaseUnits: '100000000', expiresAfterSeconds: 3600, expirySeconds: 3600, inputArtifacts: [initial, cases],
    taskManifest: task, taskArtifact, artifacts: [initial, cases, taskArtifact], environmentId: wallet.manifest.environmentId };
  await atomicJson(join(dir, 'preparation.json'), prep); return prep;
}
export async function findPreparationByCommitment(commitment: string): Promise<Preparation | null> {
  if (!/^0x[0-9a-f]{64}$/i.test(commitment)) throw new PrototypeError('INVALID_INPUT', 'Invalid task commitment');
  let entries: string[];
  try { entries = await readdir(PREPARATIONS); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
  for (const entry of entries.filter(item => /^[0-9a-f-]{36}$/i.test(item))) {
    const saved = await readJson<PreparedTask>(join(PREPARATIONS, uuid(entry), 'preparation.json'));
    if (saved.taskCommitment.toLowerCase() === commitment.toLowerCase()) return preparation(entry);
  }
  return null;
}
async function initialize(prep: PreparedTask, mode: 'scripted' | 'live' | 'interactive', requestId: string, bootstrap: boolean, scope: Scope | null,
  scenario: 'success' | 'reject' = 'success') {
  const runId = randomUUID(); const dir = join(mode === 'interactive' ? PRIVATE_RUNS_ROOT : RUNTIME_ROOT, runId); await mkdir(dir, { recursive: true, mode: 0o700 });
  const model = mode === 'live' ? await loadAgyConfig() : null;
  const run: DemoRun = { schemaVersion: 'agentbounty.scripted-run.v1', runId, scope, templateId: templateIdSchema.parse(prep.templateId),
    mode, modelCalls: 0, scenario, title: String(prep.taskManifest?.title), status: 'IN_PROGRESS', stage: 'Preparing', startedAt: now(),
    logs: [], artifacts: prep.artifacts, transactions: [], source: { initial: '', candidate: '' }, publicTests: null, verification: null,
    balanceBefore: null, balanceAfter: null, balanceBeforeBlock: null, balanceAfterBlock: null, settlement: null,
    ...(model ? { model: { provider: 'agy-cli' as const, label: 'agy / ' + model.requestedModel, requestedModel: model.requestedModel,
      reportedModel: null, invocationSemantics: 'cli-generations' as const, binarySha256: model.binarySha256, attempts: [] } } : {}) };
  await mkdir(join(dir, 'artifacts'));
  for (const artifact of prep.artifacts) await writeFile(join(dir, 'artifacts', artifact.cid), await new KuboStorage().get(artifact), { flag: 'wx' });
  await save(dir, run); await saveMeta(runId, { preparationId: prep.preparationId, bootstrap, requestId, workerPid: null, cancelled: false, startedWorkers: 0, externalFunding: !bootstrap });
  await atomicJson(join(dir, 'events.json'), []); await event(runId, 'Queued', '运行已保存，等待受控Worker。');
  await atomicJson(requestPath(requestId), { requestId, runId, persistedAt: now() }); return run;
}
export async function withRuntimeControl<T>(runId: string, action: () => Promise<T>): Promise<T> {
  const release = await acquireWaiting(join(PRIVATE_ROOT, 'locks', 'control-' + uuid(runId) + '.lock'), runId);
  try { return await action(); } finally { await release(); }
}
async function launch(runId: string) {
  return withRuntimeControl(runId, async () => {
    const run = await load(runId); const state = await metadata(runId);
    if (run.status === 'PASS') return run;
    if (state.workerPid && alive(state.workerPid)) throw new PrototypeError('REQUEST_IN_PROGRESS', 'Worker is already running', 409, true);
    const output = await open(join(PRIVATE_ROOT, uuid(runId) + '-worker.log'), 'a', 0o600);
    try {
      const child = spawn(process.execPath, [SCRIPT, 'worker', runId], { cwd: PROJECT_ROOT, detached: true,
        env: process.env, stdio: ['ignore', output.fd, output.fd] });
      state.workerPid = child.pid ?? null; state.startedWorkers++; state.cancelled = false;
      await saveMeta(runId, state); child.unref(); return run;
    } finally { await output.close(); }
  });
}
export async function startRun(input: { scope: Scope; mode: 'scripted' | 'live' | 'interactive'; requestId: string; preparationId?: string }) {
  if (!['scripted', 'live', 'interactive'].includes(input.mode) || !/^[a-zA-Z0-9_.:-]{1,120}$/.test(input.requestId)) throw new PrototypeError('INVALID_INPUT', 'Invalid mode or requestId');
  const wallet = await LocalWalletAdapter.fromManifest({ role: 'provider', expectedEnvironmentId: input.scope.environmentId });
  if (input.scope.chainId !== 31337 || input.scope.escrowAddress.toLowerCase() !== wallet.manifest.escrowAddress.toLowerCase()) throw new PrototypeError('CHAIN_MISMATCH', 'Wrong scope');
  if (input.mode !== 'interactive') { const prepared = input.preparationId ? await preparation(input.preparationId) : null; if (prepared?.templateId.startsWith('custom-')) throw new Error('Custom tasks require interactive authoring'); }
  const id = BigInt(input.scope.jobId); const job = await wallet.getJob(id); const block = await wallet.publicClient.getBlock();
  const releaseRequest = await acquireWaiting(requestPath(input.requestId) + '.lock', input.requestId);
  let release: (() => Promise<void>) | undefined;
  try {
    release = await acquireWaiting(join(PRIVATE_ROOT, 'locks', 'start-' + input.scope.environmentId + '-' + id + '.lock'), input.requestId);
    const mapped = await findRunByRequestId(input.requestId);
    if (mapped) {
      if (mapped.scope?.jobId !== String(id) || mapped.scope.environmentId !== input.scope.environmentId ||
          mapped.scope.escrowAddress.toLowerCase() !== input.scope.escrowAddress.toLowerCase()) throw new PrototypeError('INVALID_INPUT', 'requestId is already bound to another task');
      const original = await load(mapped.runId); const binding = await metadata(mapped.runId);
      if (original.mode !== input.mode || input.preparationId && binding.preparationId !== input.preparationId) throw new PrototypeError('INVALID_INPUT', 'requestId is already bound to another mode or preparation');
      return mapped;
    }
    const previous = await listRuns({ jobId: String(id) });
    for (const item of previous) {
      const state = await metadata(item.runId);
      if (state.requestId === input.requestId) {
        if (item.mode !== input.mode || input.preparationId && state.preparationId !== input.preparationId) throw new PrototypeError('INVALID_INPUT', 'requestId binding differs from the original run');
        return { runId: item.runId, status: item.status, stage: item.stage, scope: input.scope };
      }
      if (item.status === 'IN_PROGRESS' || state.workerPid && alive(state.workerPid)) throw new PrototypeError('REQUEST_IN_PROGRESS', 'This task already has a runtime', 409, true);
    }
    if (job.status !== 1 || job.provider.toLowerCase() !== wallet.manifest.roles.provider.toLowerCase() || block.timestamp >= job.expiredAt ||
        job.budget !== 100000000n) throw new PrototypeError('CHAIN_STATE_MISMATCH', 'Runtime requires the local provider and an unexpired Funded 100 BOUNTY job', 409);
    let preparationId = input.preparationId;
    if (!preparationId) {
      for (const entry of await readdir(PREPARATIONS)) {
        const prep = await preparation(entry); if (prep.taskCommitment === job.description) { preparationId = prep.preparationId; break; }
      }
    }
    if (!preparationId) throw new PrototypeError('ARTIFACT_MISMATCH', 'No prepared task matches the chain commitment');
    const prep = await preparation(preparationId);
    if (prep.templateId.startsWith('custom-') && input.mode !== 'interactive') throw new Error('Custom tasks require interactive authoring');
    if (prep.taskCommitment !== job.description) throw new PrototypeError('ARTIFACT_MISMATCH', 'Prepared task differs from Job.description');
    const run = await initialize(prep, input.mode, input.requestId, false, input.scope);
    if (input.mode !== 'interactive') await launch(run.runId); return { runId: run.runId, status: run.status, stage: run.stage, scope: input.scope };
  } finally { await release?.(); await releaseRequest(); }
}
export async function findRunByRequestId(requestId: string) {
  if (!/^[a-zA-Z0-9_.:-]{1,120}$/.test(requestId)) throw new PrototypeError('INVALID_INPUT', 'Invalid requestId');
  let mapped: { requestId: string; runId: string };
  try { mapped = await readJson(requestPath(requestId)); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    // A crash after saving the run and before saving this index is recovered by
    // reading the immutable request binding; this lookup never starts a worker.
    for (const run of await listRuns()) {
      const state = await metadata(run.runId);
      if (state.requestId === requestId) return { runId: run.runId, status: run.status, stage: run.stage, ...(run.scope ? { scope: run.scope as Scope } : {}) };
    }
    return null;
  }
  if (mapped.requestId !== requestId) throw new Error('Persistent request binding mismatch');
  const run = await load(mapped.runId);
  return { runId: run.runId, status: run.status, stage: run.stage, ...(run.scope ? { scope: run.scope as Scope } : {}) };
}
export async function listRuns(input: { jobId?: string } = {}): Promise<(DemoRun & { workerActive: boolean; cancelled: boolean })[]> {
  const entries = (await Promise.all([RUNTIME_ROOT, PRIVATE_RUNS_ROOT].map(async root => {
    try { return await readdir(root); } catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; }
  }))).flat();
  const runs: (DemoRun & { workerActive: boolean; cancelled: boolean })[] = [];
  for (const entry of entries.filter(item => /^[0-9a-f-]{36}$/i.test(item))) {
    const run = await load(entry);
    if (!input.jobId || run.scope?.jobId === input.jobId) {
      const state = await metadata(entry);
      runs.push({ ...run, workerActive: !!state.workerPid && alive(state.workerPid), cancelled: state.cancelled });
    }
  }
  return runs.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
}
export async function getRun(runId: string, options: { publicView?: boolean } = {}) {
  const run = await load(runId); const state = await metadata(runId);
  let verified = false;
  if (run.status === 'PASS') { try { await verifyScriptedRun(runId); verified = true; } catch { /* no unverifiable completion claim */ } }
  const journal = await readJournal(runId);
  const publicJournal = journal.map(({ key, role, state, hash, nonce, blockNumber, recovered }) => ({ key, role, state, hash, nonce, blockNumber, recovered }));
  const result = { ...run, verified, cancelled: state.cancelled, workerActive: !!state.workerPid && alive(state.workerPid), journal: publicJournal };
  if (options.publicView && run.mode === 'interactive') result.source = { initial: run.source.initial, candidate: '' };
  if (options.publicView && run.failure) result.failure = '运行暂停；请检查工件、执行环境或原交易状态，再请求恢复。';
  return result;
}
export async function listRunEvents(runId: string, afterSeq = 0) {
  if (!Number.isSafeInteger(afterSeq) || afterSeq < 0) throw new PrototypeError('INVALID_INPUT', 'afterSeq must be a nonnegative integer');
  const events = await readJson<RuntimeEvent[]>(join(directory(runId), 'events.json'));
  return { events: events.filter(item => item.seq > afterSeq), nextSeq: events.at(-1)?.seq ?? 0 };
}
export async function cancelRun(runId: string, options: { address: string; requestId: string }) {
  const { manifest } = await loadDeployment();
  if (options.address.toLowerCase() !== manifest.roles.provider.toLowerCase()) throw new PrototypeError('FORBIDDEN', 'Only the assigned local provider can cancel computation', 403);
  return withRuntimeControl(runId, async () => {
    const run = await load(runId); const state = await metadata(runId);
    if (run.status === 'PASS') return { runId, status: run.status, stage: run.stage, unchanged: true };
    state.cancelled = true; await saveMeta(runId, state); await event(runId, 'CancellationRequested', '停止计算请求已保存；链上状态与预算不改变。');
    if (state.workerPid && alive(state.workerPid)) process.kill(state.workerPid, 'SIGTERM');
    else { run.status = 'FAIL'; run.stage = 'Cancelled'; run.finishedAt = now(); await save(directory(runId), run); }
    return { runId, status: 'CANCELLING', stage: 'CancellationRequested' };
  });
}
export async function resumeRun(runId: string, options: { address?: string; requestId?: string } = {}) {
  const run = await load(runId); const { manifest } = await loadDeployment();
  if (options.address && options.address.toLowerCase() !== manifest.roles.provider.toLowerCase()) throw new PrototypeError('FORBIDDEN', 'Only the assigned provider can resume', 403);
  if (run.status === 'PASS') return { runId, status: run.status, stage: run.stage, unchanged: true };
  const resumed = await launch(runId);
  if (resumed.status === 'PASS') return { runId, status: resumed.status, stage: resumed.stage, unchanged: true };
  await event(runId, 'Resuming', '先核查原交易hash、nonce、任务和工件，再接续原运行。');
  return { runId, status: 'IN_PROGRESS', stage: 'Resuming' };
}
export function createPrototypeRuntime(_options: { manifestPath?: string } = {}): RuntimeAdapter {
  if (_options.manifestPath && resolve(_options.manifestPath) !== resolve(DEFAULT_MANIFEST_PATH)) throw new Error('Prototype runtime uses the fixed local deployment manifest');
  return { prepareTask, startRun, getRun, listRunEvents, cancelRun, resumeRun, listRuns, findRunByRequestId, findPreparationByCommitment };
}
async function transaction(run: DemoRun, key: string, role: LocalRole, call: () => Promise<ValidatedContractCall>) {
  const result = await transact(run.runId, key, role, call);
  if (!run.transactions.some(item => item.hash === result.hash)) {
    run.transactions.push(await recordTransaction(result.wallet, role, key, result.hash));
    await save(directory(run.runId), run); await event(run.runId, 'TransactionConfirmed', key + ' 已确认。', { hash: result.hash, role, blockNumber: String(result.receipt.blockNumber) });
  }
  return result;
}
async function externalTransactions(run: DemoRun, wallet: LocalWalletAdapter) {
  if (!run.scope) throw new Error('Missing external scope');
  const { manifest, abis } = await loadDeployment(); const id = BigInt(run.scope.jobId);
  const logs = await wallet.publicClient.getLogs({ address: manifest.escrowAddress, fromBlock: BigInt(manifest.deployBlock), toBlock: 'latest' });
  const matches = logs.filter(item => {
    try { const event = decodeEventLog({ abi: abis.escrow, data: item.data, topics: item.topics }); return String((event.args as unknown as { jobId?: bigint }).jobId) === String(id); } catch { return false; }
  });
  const hashes = [...new Set(matches.map(item => item.transactionHash))];
  const items = [];
  for (const hash of hashes) {
    const tx = await wallet.publicClient.getTransaction({ hash }); const decoded = decodeFunctionData({ abi: abis.escrow, data: tx.input });
    const name = ({ createJob: 'create', setProvider: 'set-provider', setBudget: 'set-budget', fund: 'fund' } as Record<string, string>)[decoded.functionName];
    if (name) items.push(await recordTransaction(wallet, 'client', name, hash));
  }
  const funding = items.find(item => item.command === 'fund'); const creation = items.find(item => item.command === 'create');
  if (!funding || !creation) throw new Error('Funded task has no canonical creation/funding records');
  const approvalLogs = await wallet.publicClient.getLogs({ address: manifest.tokenAddress, fromBlock: BigInt(creation.blockNumber), toBlock: BigInt(funding.blockNumber) });
  for (const item of approvalLogs) {
    try {
      const e = decodeEventLog({ abi: abis.token, data: item.data, topics: item.topics }); const args = e.args as unknown as { owner: string; spender: string; value: bigint };
      if (e.eventName === 'Approval' && args.owner.toLowerCase() === manifest.roles.client.toLowerCase() &&
          args.spender.toLowerCase() === manifest.escrowAddress.toLowerCase() && args.value === 100000000n)
        items.push(await recordTransaction(wallet, 'client', 'approve', item.transactionHash));
    } catch { /* other token events */ }
  }
  const externalCommands = ['create', 'set-provider', 'set-budget', 'approve', 'fund'];
  run.transactions = [...items, ...run.transactions.filter(item => !externalCommands.includes(item.command))]
    .filter((item, index, all) => all.findIndex(other => other.hash === item.hash) === index)
    .sort((a, b) => Number(BigInt(a.blockNumber) - BigInt(b.blockNumber)));
  run.balanceBeforeBlock = String(BigInt(creation.blockNumber) - 1n);
  run.balanceBefore = await balancesAt(wallet, abis.token, BigInt(run.balanceBeforeBlock));
  await save(directory(run.runId), run);
}
async function providerWorker(runId: string, signal: AbortSignal, packageOnly = false) {
  let run = await load(runId); const state = await metadata(runId); const prep = await preparation(state.preparationId);
  const wallet = await LocalWalletAdapter.fromManifest({ role: state.bootstrap ? 'client' : 'provider' }); const { manifest, abis } = await loadDeployment();
  const checkCancel = () => { if (signal.aborted) throw new Error('Computation cancelled'); };
  const call = (name: string, args: readonly unknown[], jobId?: bigint): ValidatedContractCall =>
    ({ to: manifest.escrowAddress, data: encodeFunctionData({ abi: abis.escrow, functionName: name, args }), ...(jobId ? { jobId } : {}) });
  let releaseScope: (() => Promise<void>) | undefined;
  try {
    if (state.bootstrap) {
      if (!run.balanceBefore) {
        const block = await wallet.publicClient.getBlock(); run.balanceBeforeBlock = String(block.number); run.balanceBefore = await balancesAt(wallet, abis.token, block.number); await save(directory(runId), run);
      }
      const creation = await transaction(run, 'create', 'client', async () => {
        const block = await wallet.publicClient.getBlock(); return call('createJob', [manifest.roles.provider, manifest.roles.evaluator, block.timestamp + 3600n, prep.taskCommitment, zeroAddress, '0x']);
      });
      if (!run.scope) {
        const created = creation.receipt.logs.map(item => { try { return decodeEventLog({ abi: abis.escrow, data: item.data, topics: item.topics }); } catch { return null; } }).find(item => item?.eventName === 'JobCreated');
        if (!created) throw new Error('Missing confirmed JobCreated');
        run.scope = { environmentId: manifest.environmentId, chainId: 31337, escrowAddress: manifest.escrowAddress,
          jobId: String((created.args as unknown as { jobId: bigint }).jobId) }; await save(directory(runId), run);
      }
      releaseScope = await acquire(join(PRIVATE_ROOT, 'locks', 'scope-' + manifest.environmentId + '-' + run.scope.jobId + '.lock'), runId);
      const id = BigInt(run.scope.jobId); checkCancel();
      await transaction(run, 'set-budget', 'client', async () => call('setBudget', [id, 100000000n, '0x'], id)); checkCancel();
      await transaction(run, 'approve', 'client', async () => ({ to: manifest.tokenAddress, jobId: id,
        data: encodeFunctionData({ abi: abis.token, functionName: 'approve', args: [manifest.escrowAddress, 100000000n] }) })); checkCancel();
      await transaction(run, 'fund', 'client', async () => call('fund', [id, 100000000n, '0x'], id));
    } else {
      if (!run.scope) throw new Error('No funded scope');
      releaseScope = await acquire(join(PRIVATE_ROOT, 'locks', 'scope-' + manifest.environmentId + '-' + run.scope.jobId + '.lock'), runId);
      await externalTransactions(run, wallet);
    }
    checkCancel(); const provider = await LocalWalletAdapter.fromManifest({ role: 'provider' });
    if (!run.scope) throw new Error('No task scope');
    const job = await provider.getJob(BigInt(run.scope.jobId));
    if (job.description !== prep.taskCommitment || job.provider.toLowerCase() !== manifest.roles.provider.toLowerCase()) throw new Error('Provider task or input commitment mismatch');
    const store = new KuboStorage(); const initial = await store.get(prep.inputArtifacts[0]); const publicBytes = await store.get(prep.inputArtifacts[1]);
    run.source.initial = initial.toString('utf8'); await save(directory(runId), run);
    const providerSolution = join(directory(runId), 'provider/src/solution.py');
    let candidate: Buffer; let publicReport;
    try {
      try { candidate = await readFile(providerSolution); }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; candidate = await readFile(join(directory(runId), 'provider/solution.py')); }
      publicReport = await readJson<Awaited<ReturnType<typeof executeCandidate>>>(join(directory(runId), 'public-execution.json'));
      if (candidate.toString('utf8') !== run.source.candidate) throw new Error('Saved candidate changed');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      if (job.status !== 1) throw new Error('Cannot generate for a task that is not Funded');
      await mkdir(join(directory(runId), 'provider/src'), { recursive: true });
      if (run.mode === 'live') {
        const last = run.model?.attempts.at(-1);
        if (last?.status === 'running') { last.status = 'model_error'; last.finishedAt = now(); await save(directory(runId), run); }
        const generated = await generateLiveCandidate(await loadAgyConfig(), run.templateId, initial, publicBytes, directory(runId), run, provider,
          (phase, message) => log(run, phase, message), { signal, persist: save });
        candidate = generated.candidate; publicReport = generated.publicReport;
      } else if (run.mode === 'interactive') {
        throw new Error('Interactive candidate must be submitted explicitly');
      } else {
        await log(run, 'Generating', '预设修复；模型调用0，公开与私有执行仍实际运行。');
        candidate = await readFile(join(fixtureDir(run.templateId), run.scenario === 'success' ? 'reference.py' : 'src/solution.py'));
        run.source.candidate = candidate.toString('utf8'); await save(directory(runId), run);
        await writeFile(providerSolution, candidate);
        publicReport = await executeCandidate(run.templateId, providerSolution, 'public', signal);
      }
      await writeFile(providerSolution, candidate); await atomicJson(join(directory(runId), 'public-execution.json'), publicReport);
    }
    await mkdir(join(directory(runId), 'provider/src'), { recursive: true }); await writeFile(providerSolution, candidate);
    const policyBytes = await readFile(join(fixtureDir(run.templateId), 'policy.json'));
    const versions = await readJson<{ images: { pythonSandbox: string } }>(join(PROJECT_ROOT, 'versions.json'));
    await verifyExecution(jsonBytes(publicReport), 'public', run.templateId, candidate, policyBytes, versions.images.pythonSandbox);
    if (publicReport.verdict === 'infrastructure_error' || run.mode !== 'interactive' && run.scenario === 'success' && publicReport.verdict !== 'pass') throw new Error('Public tests did not permit submission');
    run.publicTests = publicReport.summary; run.source.candidate = candidate.toString('utf8'); await log(run, 'Packaging', '公开结果已记录，正在打包固定候选。'); checkCancel();
    const sealed = run.mode === 'interactive' && directory(runId) === join(PRIVATE_RUNS_ROOT, runId);
    const previous = run.artifacts.find(a => a.kind === 'candidate');
    const payload = sealed && !previous ? await sealSource(runId, candidate) : candidate;
    const solution = await put(run, payload, 'candidate', 'src/solution.py', sealed ? SEALED_SOURCE : 'text/x-python');
    if (sealed && (solution.mediaType !== SEALED_SOURCE || !(await openSource(runId, await new KuboStorage().get(solution))).equals(candidate))) throw new Error('Sealed source verification failed');
    const delivery = deliverySchema.parse({ schemaVersion: 'agentbounty.delivery.v1', scope: run.scope, taskManifestCid: prep.taskManifestCid,
      provider: manifest.roles.provider, runId, mode: run.mode, files: [artifactRef(solution)],
      publicTestSummary: { ...publicReport.summary, durationMs: Date.parse(publicReport.finishedAt) - Date.parse(publicReport.startedAt) },
      agentMetadata: { controllerVersion: run.mode === 'interactive' ? 'interactive.v1' : run.mode === 'live' ? 'agy-cli.v1' : 'scripted-demo.v1', modelLabel: run.mode === 'interactive' ? 'interactive; model usage unknown' : run.model?.label ?? 'scripted; no model',
        attempts: run.mode === 'live' ? run.modelCalls : 1, modelCalls: run.modelCalls }, createdAt: now() });
    const delivered = await put(run, jsonBytes(delivery), 'delivery', 'manifests/delivery.json', 'application/json'); checkCancel();
    if (packageOnly) { await log(run, 'ReadyForSubmission', '代码版本已固定；等待Provider浏览器钱包签名提交。'); return; }
    await transaction(run, 'submit', 'provider', async () => call('submit', [BigInt(run.scope!.jobId), delivered.cidCommitment, '0x'], BigInt(run.scope!.jobId)));
    await log(run, 'Submitted', run.mode === 'interactive' ? 'Provider提交已确认；等待操作者在Evaluator终端启动独立验收。' : 'Provider提交已确认，正在启动独立Evaluator进程。'); checkCancel();
    if (run.mode === 'interactive') return;
    await new Promise<void>((resolvePromise, reject) => {
      const child = spawn(process.execPath, [SCRIPT, 'evaluate', runId], { cwd: PROJECT_ROOT, env: process.env, stdio: ['ignore', 'inherit', 'inherit'] });
      const abort = () => { if (child.pid) process.kill(child.pid, 'SIGTERM'); };
      signal.addEventListener('abort', abort, { once: true }); if (signal.aborted) abort();
      child.once('error', reject); child.once('exit', code => { signal.removeEventListener('abort', abort); code === 0 ? resolvePromise() : reject(new Error('Evaluator stopped without a confirmed result')); });
    });
  } finally { await releaseScope?.(); }
}
async function evaluatorWorker(runId: string, signal: AbortSignal) {
  const run = await load(runId); if (!run.scope) throw new Error('Missing evaluation scope');
  const wallet = await LocalWalletAdapter.fromManifest({ role: 'evaluator', expectedEnvironmentId: run.scope.environmentId }); const { manifest, abis } = await loadDeployment();
  const job = await wallet.getJob(BigInt(run.scope.jobId)); const taskRef = run.artifacts.find(item => item.kind === 'task');
  const deliveryRef = run.artifacts.find(item => item.kind === 'delivery'); const candidateRef = run.artifacts.find(item => item.kind === 'candidate');
  if (!taskRef || !deliveryRef || !candidateRef || job.description !== taskRef.cidCommitment || job.deliverable !== deliveryRef.cidCommitment ||
      job.evaluator.toLowerCase() !== manifest.roles.evaluator.toLowerCase()) throw new Error('Independent evaluator identity or commitments mismatch');
  const store = new KuboStorage(); const task = taskSchema.parse(JSON.parse((await store.get(taskRef)).toString('utf8')));
  const delivery = deliverySchema.parse(JSON.parse((await store.get(deliveryRef)).toString('utf8')));
  if (task.templateId !== run.templateId || task.client.toLowerCase() !== job.client.toLowerCase() ||
      task.evaluator.toLowerCase() !== job.evaluator.toLowerCase() || delivery.files[0].logicalPath !== 'src/solution.py' ||
      delivery.files[0].cid !== candidateRef.cid || delivery.taskManifestCid !== taskRef.cid || delivery.runId !== runId || JSON.stringify(delivery.scope) !== JSON.stringify(run.scope) ||
      delivery.provider.toLowerCase() !== job.provider.toLowerCase() || delivery.files[0].contentHash !== candidateRef.contentHash ||
      delivery.mode !== run.mode || delivery.agentMetadata.modelCalls !== run.modelCalls) throw new Error('Independent delivery binding mismatch');
  const policy = await readFile(join(fixtureDir(run.templateId), 'policy.json'));
  const caseBytes = await readFile(join(fixtureDir(run.templateId), 'private-cases.json'));
  const versions = await readJson<{ images: { pythonSandbox: string } }>(join(PROJECT_ROOT, 'versions.json'));
  if (keccak256(policy) !== task.evaluationPolicy.policyHash || keccak256(caseBytes) !== task.evaluationPolicy.casesHash ||
      versions.images.pythonSandbox !== task.runtimeImageDigest) throw new Error('Independent frozen policy or image changed');
  if (new Set(task.inputArtifacts.map(item => item.logicalPath)).size !== 2) throw new Error('Independent task input coverage mismatch');
  for (const input of task.inputArtifacts) {
    const fixturePath = input.logicalPath === 'src/solution.py' ? 'src/solution.py' : input.logicalPath === 'tests/public-cases.json' ? 'public-cases.json' : null;
    if (!fixturePath) throw new Error('Independent task input path is outside the allowed template');
    const inputBytes = await store.get({ ...input, kind: 'input', cidCommitment: keccak256(toHex(input.cid)) });
    if (!inputBytes.equals(await readFile(join(fixtureDir(run.templateId), fixturePath)))) throw new Error('Independent task input differs from the frozen template');
  }
  const stored = await store.get(candidateRef);
  const candidate = candidateRef.mediaType === SEALED_SOURCE ? await openSource(runId, stored) : stored;
  if (candidate.toString('utf8') !== run.source.candidate) throw new Error('Independent candidate differs from saved source');
  if (run.mode === 'live') {
    if (!run.model || delivery.agentMetadata.modelLabel !== run.model.label || delivery.agentMetadata.attempts !== run.model.attempts.length) throw new Error('Independent live metadata mismatch');
    const { verifyLiveEvidence } = await import('../verify-scripted.js'); await verifyLiveEvidence(directory(runId), run, policy, versions.images.pythonSandbox, candidate);
  }
  const evalDir = join(directory(runId), 'evaluator'); await mkdir(evalDir, { recursive: true }); await writeFile(join(evalDir, 'solution.py'), candidate);
  const executionPath = join(evalDir, 'execution.json');
  let execution = await readEvaluationForResume(executionPath,
    bytes => verifyExecution(bytes, 'private', run.templateId, candidate, policy, versions.images.pythonSandbox));
  if (!execution) {
    if (signal.aborted || job.status !== 2 || (await wallet.publicClient.getBlock()).timestamp >= job.expiredAt) throw new Error('Independent evaluation requires unexpired Submitted');
    await log(run, 'Evaluating', '独立Evaluator从Kubo取回固定候选，运行私有案例。');
    execution = await executeCandidate(run.templateId, join(evalDir, 'solution.py'), 'private', signal); await atomicJson(executionPath, execution);
  }
  if (signal.aborted || execution.verdict === 'infrastructure_error') throw new Error('Evaluation unavailable; no automatic reject');
  await verifyExecution(jsonBytes(execution), 'private', run.templateId, candidate, policy, versions.images.pythonSandbox);
  const expected = JSON.parse(caseBytes.toString('utf8')) as { cases: { caseId: string; expected: unknown }[] };
  const report = reportSchema.parse({ schemaVersion: 'agentbounty.verification.v1', scope: run.scope, evaluator: manifest.roles.evaluator,
    taskManifestCid: taskRef.cid, deliveryManifestCid: deliveryRef.cid, deliveryCommitment: job.deliverable,
    evaluationPolicyHash: task.evaluationPolicy.policyHash, runtimeImageDigest: versions.images.pythonSandbox, verifierVersion: 'container-json.v1',
    verdict: execution.verdict, summary: execution.summary, cases: execution.cases.map(item => ({ caseId: item.caseId, result: item.result,
      durationMs: item.durationMs, observedOutputHash: item.observedOutputHash === null ? null : outputHash(item.observedOutput),
      expectedOutputHash: outputHash(expected.cases.find(c => c.caseId === item.caseId)!.expected) })), startedAt: execution.startedAt, finishedAt: execution.finishedAt });
  if (report.summary.total !== expected.cases.length || report.cases.length !== expected.cases.length ||
      new Set(report.cases.map(item => item.caseId)).size !== expected.cases.length ||
      report.verdict === 'pass' && (report.summary.failed !== 0 || report.summary.passed !== expected.cases.length)) throw new Error('Incomplete independent cases');
  const reportRef = await put(run, jsonBytes(report), 'report', 'reports/verification.json', 'application/json'); run.verification = report; await save(directory(runId), run);
  if (run.mode === 'scripted' && (run.scenario === 'success') !== (report.verdict === 'pass')) throw new Error('Scripted verdict differs from declared scenario; no settlement');
  if (signal.aborted) throw new Error('Evaluation cancelled; no settlement broadcast');
  const command = report.verdict === 'pass' ? 'complete' : 'reject';
  const result = await transaction(run, command, 'evaluator', async () => ({ to: manifest.escrowAddress, jobId: BigInt(run.scope!.jobId),
    data: encodeFunctionData({ abi: abis.escrow, functionName: command, args: [BigInt(run.scope!.jobId), reportRef.cidCommitment, '0x'] }) }));
  const tx = await wallet.publicClient.getTransaction({ hash: result.hash }); const decoded = decodeFunctionData({ abi: abis.escrow, data: tx.input });
  if (decoded.functionName !== command || decoded.args?.[0] !== BigInt(run.scope.jobId) || decoded.args?.[1] !== reportRef.cidCommitment) throw new Error('Final calldata does not bind the report');
  run.settlement = { reportCid: reportRef.cid, reason: reportRef.cidCommitment, decodedReason: decoded.args[1] as string, transactionHash: result.hash, verified: true };
  run.balanceAfterBlock = String(result.receipt.blockNumber); run.balanceAfter = await balancesAt(wallet, abis.token, result.receipt.blockNumber);
  const final = await wallet.getJob(BigInt(run.scope.jobId));
  if (final.status !== (command === 'complete' ? 3 : 4)) throw new Error('Unexpected chain final state');
  run.status = 'PASS'; run.finishedAt = now(); await log(run, command === 'complete' ? 'Completed' : 'Rejected', '独立结算已确认；报告与真实交易输入绑定。');
  await verifyScriptedRun(runId);
}
async function worker(runId: string, evaluator = false) {
  const abort = new AbortController(); const onSignal = () => abort.abort(); process.once('SIGTERM', onSignal); process.once('SIGINT', onSignal);
  const release = evaluator ? undefined : await acquire(join(PRIVATE_ROOT, 'locks', 'run-' + uuid(runId) + '.lock'), runId);
  if (!evaluator) await withRuntimeControl(runId, async () => {
    const state = await metadata(runId);
    if (state.workerPid && state.workerPid !== process.pid && alive(state.workerPid)) throw new Error('Runtime is owned by another worker');
    state.workerPid = process.pid; if (state.cancelled) abort.abort(); await saveMeta(runId, state);
  });
  try {
    const run = await load(runId); if (run.status === 'PASS') return;
    if (!evaluator) { run.status = 'IN_PROGRESS'; delete run.finishedAt; delete run.failure; await save(directory(runId), run); }
    await (evaluator ? evaluatorWorker(runId, abort.signal) : providerWorker(runId, abort.signal));
  } catch (error) {
    await withRuntimeControl(runId, async () => {
      const run = await load(runId); const state = await metadata(runId);
      run.status = 'FAIL'; run.stage = abort.signal.aborted || state.cancelled ? 'Cancelled' : 'Fault'; run.finishedAt = now();
      run.failure = error instanceof Error ? error.message : 'Prototype worker stopped'; state.lastError = run.failure;
      await save(directory(runId), run); await saveMeta(runId, state); await event(runId, run.stage, run.failure);
    });
    throw error;
  } finally {
    process.removeListener('SIGTERM', onSignal); process.removeListener('SIGINT', onSignal);
    if (!evaluator) await withRuntimeControl(runId, async () => {
      const state = await metadata(runId);
      if (state.workerPid === process.pid) { state.workerPid = null; await saveMeta(runId, state); }
    });
    await release?.();
  }
}
async function readCandidate(runId: string) {
  uuid(runId);
  let path = PROJECT_ROOT;
  for (const part of ['.runtime', 'interactive', runId, 'src', 'solution.py']) {
    path = join(path, part); const info = await lstat(path);
    if (info.isSymbolicLink()) throw new Error('Candidate path cannot contain symbolic links');
  }
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try { const stat = await file.stat(); if (!stat.isFile() || stat.size > 262143) throw new Error('Invalid candidate file');
    const buffer = Buffer.alloc(262144); const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
    if (bytesRead > 262143) throw new Error('Candidate too large'); return buffer.subarray(0, bytesRead);
  } finally { await file.close(); }
}
export async function candidatePreview(runId: string) {
  const run = await load(runId); if (run.mode !== 'interactive') throw new Error('Not an interactive run');
  const source = run.artifacts.some(a => a.kind === 'delivery') ? Buffer.from(run.source.candidate) : await readCandidate(runId);
  const state = await metadata(runId); const prep = await preparation(state.preparationId);
  return { runId, source: source.toString('utf8'), hash: keccak256(source),
    initial: (await new KuboStorage().get(prep.inputArtifacts[0])).toString('utf8'),
    frozen: run.artifacts.some(a => a.kind === 'delivery'), stage: run.stage };
}
export async function publicTestInteractive(runId: string, expectedHash: string) {
  return withRuntimeControl(runId, async () => {
    const run = await load(runId); if (run.mode !== 'interactive' || !run.scope) throw new Error('Invalid interactive run');
    const wallet = await LocalWalletAdapter.fromManifest({ role: 'provider' });
    if ((await wallet.getJob(BigInt(run.scope.jobId))).status !== 1) throw new Error('Only Funded tasks may self-test');
    const source = await readCandidate(runId); if (keccak256(source) !== expectedHash) throw new Error('候选代码已变化，请刷新预览后重试');
    const folder = join(directory(runId), 'self-tests', randomUUID()); await mkdir(folder, { recursive: true });
    const path = join(folder, 'solution.py'); await writeFile(path, source);
    const result = await executeCandidate(run.templateId, path, 'public');
    await atomicJson(join(folder, 'execution.json'), result);
    await event(runId, 'PublicSelfTest', `公开自测 ${result.summary.passed}/${result.summary.total}；未提交链上交易。`);
    return { ...result, previewHash: expectedHash };
  });
}
export async function evaluateSubmitted(runId: string) {
  const release = await acquire(join(PRIVATE_ROOT, 'locks', 'evaluation-' + uuid(runId) + '.lock'), runId);
  try {
    const run = await load(runId); if (run.status === 'PASS') return;
    const wallet = await LocalWalletAdapter.fromManifest({ role: 'evaluator' });
    if (!run.scope) throw new Error('Missing scope');
    const job = await wallet.getJob(BigInt(run.scope.jobId));
    const ref = run.artifacts.find(a => a.kind === 'delivery');
    if (!ref || job.deliverable !== ref.cidCommitment || ![2, 3, 4].includes(job.status)) throw new Error('No canonical matching submission');
    if (!run.transactions.some(t => t.command === 'submit')) {
      const { manifest, abis } = await loadDeployment();
      const logs = await wallet.publicClient.getLogs({ address: manifest.escrowAddress, fromBlock: BigInt(manifest.deployBlock), toBlock: 'latest' });
      for (const item of logs) {
        const decoded = decodeEventLog({ abi: abis.escrow, data: item.data, topics: item.topics });
        if (decoded.eventName === 'WorkSubmitted' && String((decoded.args as { jobId?: bigint }).jobId) === run.scope.jobId) {
          run.transactions.push(await recordTransaction(wallet, 'provider', 'submit', item.transactionHash));
        }
      }
      if (!run.transactions.some(t => t.command === 'submit')) throw new Error('Submission receipt missing');
      await save(directory(runId), run);
    }
    await worker(runId, true);
  } finally { await release(); }
}
export async function evaluatorWatch(signal: AbortSignal) {
  console.error('Evaluator ready: polling canonical interactive submissions on Anvil 31337');
  const retryAt = new Map<string, number>();
  while (!signal.aborted) {
    try {
      const wallet = await LocalWalletAdapter.fromManifest({ role: 'evaluator' });
      for (const run of await listRuns()) {
        if (signal.aborted) break;
        if (run.mode !== 'interactive' || run.status === 'PASS' || !run.scope || !run.artifacts.some(a => a.kind === 'delivery') || Date.now() < (retryAt.get(run.runId) ?? 0)) continue;
        const job = await wallet.getJob(BigInt(run.scope.jobId));
        if (![2, 3, 4].includes(job.status)) continue;
        try { console.error(`Evaluator detected job #${run.scope.jobId}, run ${run.runId}`); await evaluateSubmitted(run.runId); retryAt.delete(run.runId); }
        catch (error) { console.error(`Evaluator retry in 30s: ${run.runId}: ${error instanceof Error ? error.message : 'unavailable'}`); retryAt.set(run.runId, Date.now() + 30000); }
      }
    } catch (error) { console.error('Evaluator dependencies unavailable; retaining escrow:', error instanceof Error ? error.message : 'unknown'); }
    await new Promise<void>(done => { const timer = setTimeout(finish, 2000); function finish() { clearTimeout(timer); signal.removeEventListener('abort', finish); done(); } signal.addEventListener('abort', finish, { once: true }); });
  }
}
export async function prepareInteractive(jobId: string) {
  if (!/^[1-9]\d*$/.test(jobId)) throw new Error('Invalid job ID');
  const { manifest } = await loadDeployment();
  const result = await startRun({ scope: { environmentId: manifest.environmentId, chainId: 31337, escrowAddress: manifest.escrowAddress, jobId }, mode: 'interactive', requestId: 'interactive-' + manifest.environmentId + '-' + jobId });
  const run = await load(result.runId); const state = await metadata(run.runId); const prep = await preparation(state.preparationId);
  const workspace = join(PROJECT_ROOT, '.runtime/interactive', run.runId);
  await mkdir(workspace, { recursive: true, mode: 0o700 });
  await mkdir(join(workspace, 'src'), { recursive: true });
  for (const [name, artifact] of [['src/solution.py', prep.inputArtifacts[0]], ['public-cases.json', prep.inputArtifacts[1]]] as const) {
    try { await writeFile(join(workspace, name), await new KuboStorage().get(artifact), { flag: 'wx' }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  }
  await writeFile(join(workspace, 'TASK.md'), '# 交互式任务 ' + jobId + '\n' + String(prep.taskManifest?.description) + '\n只修改 src/solution.py 的 solve(payload)。公开案例见 public-cases.json。不要读取参考实现或私有案例。写好代码后停止，由操作者在网页公开自测并正式提交。模型使用次数未知。\n');
  return { ...result, workspace, task: prep.taskManifest };
}
export async function submitInteractive(runId: string, options: { packageOnly?: boolean; expectedHash?: string } = {}) {
  return withRuntimeControl(runId, async () => {
    const run = await load(runId); const state = await metadata(runId);
    if (run.mode !== 'interactive') throw new Error('Not an interactive run');
    if (state.workerPid && alive(state.workerPid)) throw new Error('Worker active');
    const fixed = run.artifacts.find(a => a.kind === 'delivery');
    if (options.packageOnly && fixed) return { runId, deliveryCommitment: fixed.cidCommitment, candidateHash: keccak256(Buffer.from(run.source.candidate)) };
    const wallet = await LocalWalletAdapter.fromManifest({ role: 'provider' });
    const job = await wallet.getJob(BigInt(run.scope!.jobId));
    if (job.status !== 1) return { runId, status: job.status, unchanged: true };
    const path = join(PROJECT_ROOT, '.runtime/interactive', runId, 'src/solution.py');
    const stat = await lstat(path); if (!stat.isFile() || stat.size > 262143) throw new Error('Candidate must be a regular bounded file');
    const candidate = await readCandidate(runId);
    if (options.expectedHash && keccak256(candidate) !== options.expectedHash) throw new Error('候选代码已变化，请刷新预览后重试');
    const target = join(directory(runId), 'provider/src/solution.py');
    if (run.artifacts.some(item => item.kind === 'candidate')) {
      if (candidate.toString('utf8') !== run.source.candidate) throw new Error('Packaged candidate is immutable; restore original bytes');
    }
    await mkdir(join(directory(runId), 'provider/src'), { recursive: true }); await writeFile(target, candidate);
    const report = await executeCandidate(run.templateId, target, 'public');
    await atomicJson(join(directory(runId), 'public-execution.json'), report);
    run.source.candidate = candidate.toString('utf8'); run.publicTests = report.summary; await save(directory(runId), run);
    if (report.verdict === 'infrastructure_error' || !options.packageOnly && report.verdict !== 'pass') return { runId, submitted: false, publicTests: report };
    await providerWorker(runId, new AbortController().signal, options.packageOnly);
    if (options.packageOnly) { const saved = await load(runId); return { runId, deliveryCommitment: saved.artifacts.find(a => a.kind === 'delivery')!.cidCommitment, candidateHash: keccak256(candidate) }; }
    return { runId, submitted: true, next: 'Operator runs runtime evaluate ' + runId };
  });
}
export async function runNew(templateId: string, scenario: 'success' | 'reject', mode: 'scripted' | 'live') {
  if (!['success', 'reject'].includes(scenario) || !['scripted', 'live'].includes(mode)) throw new Error('Invalid runtime scenario or mode');
  if (mode === 'live' && scenario !== 'success') throw new Error('Live uses actual output, not a predeclared error');
  const prep = await prepareTask({ templateId }) as PreparedTask;
  const run = await initialize(prep, mode, randomUUID(), true, null, scenario);
  process.stdout.write(JSON.stringify({ runId: run.runId, mode, templateId }) + '\n');
  await worker(run.runId); return getRun(run.runId);
}
async function main() {
  const [command, arg, scenario = 'success', mode = 'scripted', ...extra] = process.argv.slice(2);
  if (extra.length) throw new Error('Unexpected runtime arguments');
  if (command === 'run-new') return runNew(arg ?? 'dedupe-stable-v1', scenario as 'success' | 'reject', mode as 'scripted' | 'live');
  if (command === 'worker') return worker(uuid(arg));
  if (command === 'evaluate') return evaluateSubmitted(uuid(arg));
  if (command === 'watch-evaluator') { const stop = new AbortController(); process.once('SIGINT', () => stop.abort()); process.once('SIGTERM', () => stop.abort()); return evaluatorWatch(stop.signal); }
  if (command === 'resume') return worker(uuid(arg));
  if (command === 'inspect') return getRun(uuid(arg), { publicView: true });
  if (command === 'interactive-prepare') return prepareInteractive(arg);
  if (command === 'interactive-submit') return submitInteractive(uuid(arg));
  if (command === 'prepare') return prepareTask({ templateId: arg });
  throw new Error('Usage: runtime run-new TEMPLATE success|reject scripted|live | prepare TEMPLATE | worker|resume|inspect RUN_UUID');
}
if (process.argv[1] && resolve(process.argv[1]) === SCRIPT) {
  main().then(result => { if (result !== undefined) process.stdout.write(JSON.stringify(jsonValue(result)) + '\n'); })
    .catch(error => { process.stderr.write(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : 'Prototype runtime failure' }) + '\n'); process.exitCode = 1; });
}
