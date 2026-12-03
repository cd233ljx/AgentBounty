import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, open } from 'node:fs/promises';
import { join, resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { keccak256, type Hex } from 'viem';
import { PROJECT_ROOT, loadDeployment, sha256Hex } from './manifest.js';
import { LocalWalletAdapter } from './wallet.js';
import { KuboStorage } from './storage.js';
import { taskSchema, deliverySchema, templateIdSchema, jsonBytes, runSchema, type DemoRun, type StoredArtifact } from './demo-schema.js';
import type { LocalRole } from './roles.js';
import { loadAgyConfig, buildRepairPrompt, repairFeedback, invokeAgy, parseAgyStream, saveInvocation, digest, MAX_AGY_ROUNDS, type AgyConfig } from './agy.js';

const exec = promisify(execFile);
export const RUNS_ROOT = join(PROJECT_ROOT, 'evidence/m2-20261010-demo/runs');
export const LIVE_RUNS_ROOT = join(PROJECT_ROOT, 'evidence/m3-20261010-agy/runs');
export const PROTOTYPE_RUNS_ROOT = join(PROJECT_ROOT, 'evidence/m4-20261011-prototype/runtime');
export const PRIVATE_RUNS_ROOT = join(PROJECT_ROOT, '.runtime/prototype/interactive-runs');
export const RUN_ROOTS = [RUNS_ROOT, LIVE_RUNS_ROOT, PROTOTYPE_RUNS_ROOT, PRIVATE_RUNS_ROOT];
export const fixtureDir = (template: string) => join(PROJECT_ROOT, template.startsWith('custom-') ? '.runtime/custom-tasks' : 'fixtures/python-function-repair', templateIdSchema.parse(template));
export const jsonValue = <T>(value: unknown): T => JSON.parse(jsonBytes(value).toString('utf8')) as T;
export async function persistRun(dir: string, run: DemoRun) {
  runSchema.parse(run);
  const temporary = join(dir, 'evidence.json.tmp');
  await writeFile(temporary, jsonBytes(run));
  await rename(temporary, join(dir, 'evidence.json'));
  if (run.scope) {
    const recoveryDir = join(PROJECT_ROOT, 'recovery', run.scope.environmentId);
    await mkdir(recoveryDir, { recursive: true });
    const ticket = join(recoveryDir, `job-${run.scope.jobId}.json`);
    try {
      const previous = JSON.parse(await readFile(ticket, 'utf8')) as { runId?: string };
      if (previous.runId !== run.runId) throw new Error('Recovery ticket belongs to another run');
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    const loaded = await loadDeployment();
    await writeFile(ticket + '.tmp', jsonBytes({ schemaVersion: 'agentbounty.recovery.v1', runId: run.runId,
      scope: run.scope, mode: run.mode, modelCalls: run.modelCalls, deploymentManifestHash: loaded.manifestHash, roles: loaded.manifest.roles,
      stage: run.stage, artifacts: run.artifacts, transactions: run.transactions.map(item => item.hash), settlement: run.settlement,
      archive: relative(PROJECT_ROOT, join(dir, 'artifacts')),
      retrieval: '本项目 Kubo POST /api/v0/cat?arg=<cid>；本地原始副本仍须复核 CID、keccak256 内容和链上承诺。' }));
    await rename(ticket + '.tmp', ticket);
  }
}
export async function runCli(role: LocalRole, command: string, args: string[], environment: string) {
  const { stdout } = await exec(process.execPath, [join(PROJECT_ROOT, 'plugin/dist/local/cli.js'),
    '--role', role, '--environment', environment, command, ...args], { cwd: PROJECT_ROOT, timeout: 120_000, maxBuffer: 2 * 1024 * 1024 });
  const result = JSON.parse(stdout) as { ok: boolean; jobId: string; transactionHash: Hex; receipt: { status: string } };
  if (!result.ok || result.receipt.status !== 'success') throw new Error(`${command} has no successful receipt`);
  return result;
}
export async function recordTransaction(wallet: LocalWalletAdapter, role: LocalRole, command: string, hash: Hex) {
  const receipt = await wallet.waitForReceipt(hash);
  const transaction = await wallet.publicClient.getTransaction({ hash });
  return jsonValue<DemoRun['transactions'][number]>({ role, command, hash, blockNumber: String(receipt.blockNumber), status: 'success', receipt, transaction });
}
export type RunnerResult = {
  verdict: 'pass' | 'fail' | 'infrastructure_error'; summary: { total: number; passed: number; failed: number; timedOut: number };
  cases: { caseId: string; result: string; durationMs: number; observedOutput?: unknown; observedOutputHash: string | null }[];
  startedAt: string; finishedAt: string; imageDigest: string;
  policyHash: string; candidateHash: string;
};
export async function executeCandidate(template: string, candidate: string, suite: 'public' | 'private', signal?: AbortSignal): Promise<RunnerResult> {
  let stdout: string;
  try {
    ({ stdout } = await exec(join(PROJECT_ROOT, 'scripts/with-env.sh'), ['python', join(PROJECT_ROOT, 'services/executor/runner.py'),
      '--template', template, '--candidate', candidate, '--suite', suite], { cwd: PROJECT_ROOT, timeout: 120_000, maxBuffer: 2 * 1024 * 1024, signal }));
  } catch (error) {
    const output = (error as { stdout?: string }).stdout;
    if (!output) throw new Error('Candidate executor infrastructure failed; no automatic rejection');
    stdout = output;
  }
  const result = JSON.parse(stdout) as RunnerResult;
  if (!['pass', 'fail', 'infrastructure_error'].includes(result.verdict) || !result.summary || !Array.isArray(result.cases)) {
    throw new Error('Invalid trusted executor report');
  }
  if (result.verdict !== 'infrastructure_error') {
    const versions = JSON.parse(await readFile(join(PROJECT_ROOT, 'versions.json'), 'utf8')) as { images: { pythonSandbox: string } };
    if (result.imageDigest !== versions.images.pythonSandbox || result.candidateHash !== `sha256:${sha256Hex(await readFile(candidate))}` ||
        result.policyHash !== `sha256:${sha256Hex(await readFile(join(fixtureDir(template), 'policy.json')))}`) throw new Error('Executor candidate, image or policy binding mismatch');
  }
  return result;
}
export const artifactRef = (item: StoredArtifact) => {
  const { kind: _kind, cidCommitment: _commitment, ...ref } = item; return ref;
};

export async function runDemo(template: string, scenario: 'success' | 'reject', mode: 'scripted' | 'live'): Promise<string> {
  const templateId = templateIdSchema.parse(template);
  if (mode === 'live' && scenario !== 'success') throw new Error('Known-error demonstrations use scripted; live uses actual model output');
  const agy = mode === 'live' ? await loadAgyConfig() : null;
  const wallet = await LocalWalletAdapter.fromManifest({ role: 'client' });
  const deployment = wallet.manifest;
  const storage = new KuboStorage();
  const root = mode === 'live' ? LIVE_RUNS_ROOT : RUNS_ROOT;
  await mkdir(root, { recursive: true });
  // Serializes our controller invocations; a crash leaves a visible lock, never an automatic payment retry.
  const lockPath = join(PROJECT_ROOT, '.runtime/scripted-demo.lock');
  await mkdir(dirname(lockPath), { recursive: true });
  const lock = await open(lockPath, 'wx').catch(() => { throw new Error('Another scripted demo is active or unresolved; inspect the existing run before retrying'); });
  const runId = randomUUID(); const dir = join(root, runId);
  const run: DemoRun = {
    schemaVersion: 'agentbounty.scripted-run.v1', runId, scope: null, templateId, mode, modelCalls: 0,
    ...(agy ? { model: { provider: 'agy-cli' as const, label: `agy / ${agy.requestedModel}`, requestedModel: agy.requestedModel,
      reportedModel: null, invocationSemantics: 'cli-generations' as const, binarySha256: agy.binarySha256, attempts: [] } } : {}),
    scenario, title: templateId === 'dedupe-stable-v1' ? '稳定去重：保留首次出现顺序' : '合并整数区间：处理空输入与嵌套',
    status: 'IN_PROGRESS', stage: 'Preparing', startedAt: new Date().toISOString(), logs: [], artifacts: [], transactions: [],
    source: { initial: '', candidate: '' }, publicTests: null, verification: null, balanceBefore: null, balanceAfter: null, settlement: null,
    balanceBeforeBlock: null, balanceAfterBlock: null,
  };
  const log = async (phase: string, message: string) => {
    run.stage = phase; run.logs.push({ at: new Date().toISOString(), phase, message }); await persistRun(dir, run);
  };
  const put = async (bytes: Uint8Array, kind: string, logicalPath: string, mediaType: string) => {
    const ref = await storage.put(bytes, kind, logicalPath, mediaType, dir);
    run.artifacts.push(ref); await persistRun(dir, run); return ref;
  };
  const transact = async (role: LocalRole, command: string, args: string[]) => {
    const result = await runCli(role, command, args, deployment.environmentId);
    run.transactions.push(await recordTransaction(wallet, role, command, result.transactionHash));
    await persistRun(dir, run); return result;
  };
  try {
    await mkdir(dir);
    await lock.writeFile(jsonBytes({ runId, environmentId: deployment.environmentId, startedAt: run.startedAt }));
    await log('Preparing', mode === 'live' ? '真实 agy 生成；只提供初始代码与公开案例，候选由独立容器测试。'
      : '脚本化演练；模型调用 0 次。链上交易与 Python 验收均实际执行。');
    const fixture = fixtureDir(templateId);
    const initialBytes = await readFile(join(fixture, 'src/solution.py'));
    const publicBytes = await readFile(join(fixture, 'public-cases.json'));
    const policyBytes = await readFile(join(fixture, 'policy.json'));
    const privateBytes = await readFile(join(fixture, 'private-cases.json'));
    const versions = JSON.parse(await readFile(join(PROJECT_ROOT, 'versions.json'), 'utf8')) as { images: { pythonSandbox: string } };
    const initial = await put(initialBytes, 'input', 'src/solution.py', 'text/x-python');
    const publicCases = await put(publicBytes, 'public-cases', 'tests/public-cases.json', 'application/json');
    const task = taskSchema.parse({ schemaVersion: 'agentbounty.task.v1', taskType: 'python-function-repair',
      title: run.title, description: '只修改 src/solution.py 中的 solve(payload)，通过冻结 JSON 输入输出案例。',
      templateId, templateVersion: '1.0.0', client: deployment.roles.client, evaluator: deployment.roles.evaluator,
      inputArtifacts: [artifactRef(initial), artifactRef(publicCases)], allowedPaths: ['src/solution.py'], runtimeImageDigest: versions.images.pythonSandbox,
      evaluationPolicy: { version: '1.0.0', policyHash: keccak256(policyBytes), casesHash: keccak256(privateBytes),
        comparison: 'strict-json', interface: 'solve(payload)', resourceLimits: JSON.parse(policyBytes.toString('utf8')) },
      createdAt: new Date().toISOString(), capabilitiesRequired: ['python', 'json-function'] });
    const taskArtifact = await put(jsonBytes(task), 'task', 'manifests/task.json', 'application/json');
    run.source.initial = initialBytes.toString('utf8');
    const beforeBlock = await wallet.publicClient.getBlock();
    const { balancesAt } = await import('./verify-scripted.js');
    run.balanceBefore = await balancesAt(wallet, (await loadDeployment()).abis.token, beforeBlock.number);
    run.balanceBeforeBlock = String(beforeBlock.number);
    const expiry = beforeBlock.timestamp + 3600n;
    const creation = await transact('client', 'create', [String(expiry), taskArtifact.cidCommitment]);
    run.scope = { environmentId: deployment.environmentId, chainId: 31337, escrowAddress: deployment.escrowAddress, jobId: creation.jobId };
    await persistRun(dir, run);
    await transact('client', 'set-budget', [creation.jobId, '100000000']);
    await transact('client', 'approve', [creation.jobId]);
    await transact('client', 'fund', [creation.jobId, '100000000']);
    await log('Generating', 'Client 已真实托管 100 BOUNTY；Provider 从 Kubo 校验取回初始代码与公开案例。');
    await storage.get(taskArtifact); await storage.get(initial); await storage.get(publicCases);
    const funded = await wallet.getJob(BigInt(creation.jobId));
    if (funded.status !== 1 || funded.provider.toLowerCase() !== deployment.roles.provider.toLowerCase()) throw new Error('Provider job scope or funded status mismatch');
    const providerDir = join(dir, 'provider/src'); await mkdir(providerDir, { recursive: true });
    // Only scripted reads the known reference. Live obtains every candidate from its actual CLI response.
    let candidate: Buffer; let publicReport: RunnerResult;
    if (agy) {
      ({ candidate, publicReport } = await generateLiveCandidate(agy, templateId, initialBytes, publicBytes, dir, run, wallet, log));
    } else {
      candidate = scenario === 'success' ? await readFile(join(fixture, 'reference.py')) : initialBytes;
      await log('Testing', scenario === 'success' ? '预设修复已写入白名单文件，开始实际运行公开测试。' : '故意保留已知错误实现，用于展示独立验收拒绝和退款。');
      await writeFile(join(providerDir, 'solution.py'), candidate, { flag: 'wx' });
      publicReport = await executeCandidate(templateId, join(providerDir, 'solution.py'), 'public');
    }
    if (agy) await writeFile(join(providerDir, 'solution.py'), candidate, { flag: 'wx' });
    run.source.candidate = candidate.toString('utf8');
    await writeFile(join(dir, 'public-execution.json'), jsonBytes(publicReport));
    run.publicTests = publicReport.summary;
    if (publicReport.verdict === 'infrastructure_error') throw new Error('Public executor infrastructure error; funded job is preserved');
    if (scenario === 'success' && publicReport.verdict !== 'pass') throw new Error('Preset correct implementation failed public tests');
    await log('Packaging', '交付使用公开演示数据；文件与 manifest 已实际上传并在 Kubo 取回核验。');
    const solution = await put(candidate, 'candidate', 'src/solution.py', 'text/x-python');
    const delivery = deliverySchema.parse({ schemaVersion: 'agentbounty.delivery.v1', scope: run.scope,
      taskManifestCid: taskArtifact.cid, provider: deployment.roles.provider, runId, mode, files: [artifactRef(solution)],
      publicTestSummary: { ...publicReport.summary, durationMs: Date.parse(publicReport.finishedAt) - Date.parse(publicReport.startedAt) },
      agentMetadata: { controllerVersion: agy ? 'agy-cli.v1' : 'scripted-demo.v1', modelLabel: run.model?.label ?? 'scripted; no model',
        attempts: agy ? run.modelCalls : 1, modelCalls: run.modelCalls }, createdAt: new Date().toISOString() });
    const deliveryArtifact = await put(jsonBytes(delivery), 'delivery', 'manifests/delivery.json', 'application/json');
    await assertProviderJob(wallet, run);
    await transact('provider', 'submit', [creation.jobId, deliveryArtifact.cidCommitment]);
    await log('Submitted', 'Provider 已提交真实链上交付承诺；启动独立 Evaluator 进程。');
    await exec(process.execPath, [join(PROJECT_ROOT, 'plugin/dist/local/evaluate.js'), runId], { cwd: PROJECT_ROOT, timeout: 180_000, maxBuffer: 2 * 1024 * 1024 });
    const completed = runSchema.parse(JSON.parse(await readFile(join(dir, 'evidence.json'), 'utf8')));
    if (completed.status !== 'PASS') throw new Error('Evaluator did not finish a confirmed settlement');
    console.log(JSON.stringify({ ok: true, runId, templateId, scenario, mode, modelCalls: completed.modelCalls,
      jobId: creation.jobId, verdict: completed.verification?.verdict, evidence: join(dir, 'evidence.json') }));
    return dir;
  } catch (error) {
    // Reload any evaluator progress before writing failure; never erase its report or receipt.
    let latest = run;
    try { latest = runSchema.parse(JSON.parse(await readFile(join(dir, 'evidence.json'), 'utf8'))); } catch { /* first write can fail */ }
    latest.status = 'FAIL'; latest.failure = error instanceof Error ? error.message : String(error); latest.finishedAt = new Date().toISOString();
    await persistRun(dir, latest); throw error;
  } finally {
    await lock.close();
    // Unlink only our ephemeral mutex; chain, storage, credentials and all run evidence remain.
    const { unlink } = await import('node:fs/promises'); await unlink(lockPath);
  }
}

export const runScripted = (template: string, scenario: 'success' | 'reject') => runDemo(template, scenario, 'scripted');

async function assertProviderJob(wallet: LocalWalletAdapter, run: DemoRun) {
  if (!run.scope) throw new Error('Provider has no funded job scope');
  const job = await wallet.getJob(BigInt(run.scope.jobId));
  const block = await wallet.publicClient.getBlock();
  if (job.status !== 1 || job.provider.toLowerCase() !== wallet.manifest.roles.provider.toLowerCase() || block.timestamp >= job.expiredAt) {
    throw new Error('Provider requires its own unexpired Funded job; generation/submission stopped');
  }
}

// Replay validated persisted attempts instead of treating a CLI transport error
// as a new public-test context. A saved passing attempt needs no extra model call.
export async function restoreLiveGenerationContext(dir: string, run: DemoRun, initial: Buffer) {
  const policy = await readFile(join(fixtureDir(run.templateId), 'policy.json'));
  const versions = JSON.parse(await readFile(join(PROJECT_ROOT, 'versions.json'), 'utf8')) as { images: { pythonSandbox: string } };
  const { verifyLiveEvidence } = await import('./verify-scripted.js');
  await verifyLiveEvidence(dir, run, policy, versions.images.pythonSandbox);
  let currentSource = initial.toString('utf8'); let feedback: unknown | null = null;
  let candidate: Buffer | null = null; let publicReport: Awaited<ReturnType<typeof executeCandidate>> | null = null;
  for (const attempt of run.model?.attempts ?? []) {
    if (attempt.candidatePath) { candidate = await readFile(join(dir, attempt.candidatePath)); currentSource = candidate.toString('utf8'); }
    if (attempt.publicReportPath) {
      publicReport = JSON.parse(await readFile(join(dir, attempt.publicReportPath), 'utf8')) as Awaited<ReturnType<typeof executeCandidate>>;
      feedback = repairFeedback(publicReport);
    }
  }
  const last = run.model?.attempts.at(-1);
  const completed = last?.status === 'pass' && candidate && publicReport ? { candidate, publicReport } : null;
  return { currentSource, feedback, completed };
}

export async function generateLiveCandidate(config: AgyConfig, template: string, initial: Buffer, publicCases: Buffer, dir: string,
  run: DemoRun, wallet: LocalWalletAdapter, log: (phase: string, message: string) => Promise<void>,
  options: { signal?: AbortSignal; persist?: (dir: string, run: DemoRun) => Promise<void> } = {}) {
  if (!run.model) throw new Error('Missing live model record');
  const persist = options.persist ?? persistRun;
  const restored = await restoreLiveGenerationContext(dir, run, initial);
  if (restored.completed) return restored.completed;
  let { currentSource, feedback } = restored;
  for (let index = run.model.attempts.length + 1; index <= MAX_AGY_ROUNDS; index++) {
    await assertProviderJob(wallet, run);
    const prefix = `provider/attempts/${index}`; const attemptDir = join(dir, prefix);
    await mkdir(attemptDir, { recursive: true });
    const prompt = buildRepairPrompt(template, initial.toString('utf8'), currentSource, publicCases.toString('utf8'), feedback);
    await writeFile(join(attemptDir, 'request.txt'), prompt, { flag: 'wx' });
    const attempt: NonNullable<DemoRun['model']>['attempts'][number] = { attempt: index, startedAt: new Date().toISOString(), finishedAt: null,
      status: 'running', requestPath: `${prefix}/request.txt`, responsePath: `${prefix}/response.ndjson`, requestHash: digest(prompt), responseHash: null,
      candidatePath: null, candidateHash: null, publicReportPath: null, publicVerdict: null, usage: null };
    run.model.attempts.push(attempt); run.modelCalls++;
    await log('Generating', `第 ${index} 轮 agy 真实生成；只使用任务源码、公开案例和已有公开测试反馈。`);
    const invocation = await invokeAgy(config, prompt, join(attemptDir, 'workspace'), { signal: options.signal });
    await saveInvocation(attemptDir, invocation);
    attempt.responseHash = digest(invocation.stdout); attempt.finishedAt = new Date().toISOString();
    let response;
    try {
      if (invocation.exitCode !== 0 || invocation.error || invocation.timedOut) throw new Error(invocation.error ?? 'agy CLI failed; no fallback candidate');
      response = parseAgyStream(invocation.stdout);
    } catch {
      attempt.status = 'model_error';
      await persist(dir, run);
      throw new Error(`agy 第 ${index} 轮生成失败或响应不符合受控约定；已保留原始证据，未切换脚本结果。`);
    }
    const candidate = Buffer.from(response.solution, 'utf8');
    attempt.usage = response.usage; attempt.status = 'generated'; attempt.candidatePath = `${prefix}/solution.py`; attempt.candidateHash = digest(candidate);
    await writeFile(join(dir, attempt.candidatePath), candidate, { flag: 'wx' });
    run.source.candidate = response.solution;
    await log('Testing', `第 ${index} 轮真实生成已保存；在新容器中运行公开案例。`);
    const publicReport = await executeCandidate(template, join(dir, attempt.candidatePath), 'public', options.signal);
    attempt.publicReportPath = `${prefix}/public-execution.json`; attempt.publicVerdict = publicReport.verdict;
    attempt.status = publicReport.verdict === 'infrastructure_error' ? 'infrastructure_error' : publicReport.verdict;
    await writeFile(join(dir, attempt.publicReportPath), jsonBytes(publicReport), { flag: 'wx' });
    run.publicTests = publicReport.summary; await persist(dir, run);
    if (publicReport.verdict === 'infrastructure_error') throw new Error('Live public executor infrastructure error; funded job is preserved');
    if (publicReport.verdict === 'pass') return { candidate, publicReport };
    currentSource = response.solution; feedback = repairFeedback(publicReport);
    await log('Testing', `第 ${index} 轮公开测试未通过：${publicReport.summary.passed}/${publicReport.summary.total}；保留结果并反馈给下一轮生成。`);
  }
  throw new Error('agy 已达到三轮上限，公开测试仍失败；停止生成并保留 Funded 任务，不伪造成功。');
}

async function main() {
  const args = process.argv.slice(2);
  const scenario = args[0] ?? 'all';
  const template = args[1];
  if (!['all', 'success', 'reject'].includes(scenario) || args.length > 2) throw new Error('Usage: scripted all|success|reject [dedupe-stable-v1|merge-intervals-v1]');
  if (scenario === 'all') {
    if (template) throw new Error('all does not accept a template');
    await runScripted('dedupe-stable-v1', 'success'); await runScripted('merge-intervals-v1', 'success'); await runScripted('dedupe-stable-v1', 'reject');
  } else await runScripted(template ?? 'dedupe-stable-v1', scenario as 'success' | 'reject');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
}
