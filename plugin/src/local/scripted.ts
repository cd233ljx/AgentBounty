import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, open } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { keccak256, type Hex } from 'viem';
import { PROJECT_ROOT, loadDeployment, sha256Hex } from './manifest.js';
import { LocalWalletAdapter } from './wallet.js';
import { KuboStorage } from './storage.js';
import { taskSchema, deliverySchema, templateIdSchema, jsonBytes, runSchema, type DemoRun, type StoredArtifact } from './demo-schema.js';
import type { LocalRole } from './roles.js';

const exec = promisify(execFile);
export const RUNS_ROOT = join(PROJECT_ROOT, 'evidence/m2-20261010-demo/runs');
export const fixtureDir = (template: string) => join(PROJECT_ROOT, 'fixtures/python-function-repair', templateIdSchema.parse(template));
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
      scope: run.scope, mode: 'scripted', modelCalls: 0, deploymentManifestHash: loaded.manifestHash, roles: loaded.manifest.roles,
      stage: run.stage, artifacts: run.artifacts, transactions: run.transactions.map(item => item.hash), settlement: run.settlement,
      archive: `evidence/m2-20261010-demo/runs/${run.runId}/artifacts`,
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
export async function executeCandidate(template: string, candidate: string, suite: 'public' | 'private'): Promise<RunnerResult> {
  let stdout: string;
  try {
    ({ stdout } = await exec(join(PROJECT_ROOT, 'scripts/with-env.sh'), ['python', join(PROJECT_ROOT, 'services/executor/runner.py'),
      '--template', template, '--candidate', candidate, '--suite', suite], { cwd: PROJECT_ROOT, timeout: 120_000, maxBuffer: 2 * 1024 * 1024 }));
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

export async function runScripted(template: string, scenario: 'success' | 'reject'): Promise<string> {
  const templateId = templateIdSchema.parse(template);
  const wallet = await LocalWalletAdapter.fromManifest({ role: 'client' });
  const deployment = wallet.manifest;
  const storage = new KuboStorage();
  await mkdir(RUNS_ROOT, { recursive: true });
  // Serializes our controller invocations; a crash leaves a visible lock, never an automatic payment retry.
  const lockPath = join(PROJECT_ROOT, '.runtime/scripted-demo.lock');
  await mkdir(dirname(lockPath), { recursive: true });
  const lock = await open(lockPath, 'wx').catch(() => { throw new Error('Another scripted demo is active or unresolved; inspect the existing run before retrying'); });
  const runId = randomUUID(); const dir = join(RUNS_ROOT, runId);
  const run: DemoRun = {
    schemaVersion: 'agentbounty.scripted-run.v1', runId, scope: null, templateId, mode: 'scripted', modelCalls: 0,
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
    await log('Preparing', '脚本化演练；模型调用 0 次。链上交易与 Python 验收均实际执行。');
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
    // This explicit preset is the scripted fixture. It must never be described as model output.
    const candidate = scenario === 'success' ? await readFile(join(fixture, 'reference.py')) : initialBytes;
    await writeFile(join(providerDir, 'solution.py'), candidate, { flag: 'wx' });
    run.source.candidate = candidate.toString('utf8');
    await log('Testing', scenario === 'success' ? '预设修复已写入白名单文件，开始实际运行公开测试。' : '故意保留已知错误实现，用于展示独立验收拒绝和退款。');
    const publicReport = await executeCandidate(templateId, join(providerDir, 'solution.py'), 'public');
    await writeFile(join(dir, 'public-execution.json'), jsonBytes(publicReport));
    run.publicTests = publicReport.summary;
    if (publicReport.verdict === 'infrastructure_error') throw new Error('Public executor infrastructure error; funded job is preserved');
    if (scenario === 'success' && publicReport.verdict !== 'pass') throw new Error('Preset correct implementation failed public tests');
    await log('Packaging', '交付使用公开演示数据；文件与 manifest 已实际上传并在 Kubo 取回核验。');
    const solution = await put(candidate, 'candidate', 'src/solution.py', 'text/x-python');
    const delivery = deliverySchema.parse({ schemaVersion: 'agentbounty.delivery.v1', scope: run.scope,
      taskManifestCid: taskArtifact.cid, provider: deployment.roles.provider, runId, mode: 'scripted', files: [artifactRef(solution)],
      publicTestSummary: { ...publicReport.summary, durationMs: Date.parse(publicReport.finishedAt) - Date.parse(publicReport.startedAt) },
      agentMetadata: { controllerVersion: 'scripted-demo.v1', modelLabel: 'scripted; no model', attempts: 1, modelCalls: 0 }, createdAt: new Date().toISOString() });
    const deliveryArtifact = await put(jsonBytes(delivery), 'delivery', 'manifests/delivery.json', 'application/json');
    await transact('provider', 'submit', [creation.jobId, deliveryArtifact.cidCommitment]);
    await log('Submitted', 'Provider 已提交真实链上交付承诺；启动独立 Evaluator 进程。');
    await exec(process.execPath, [join(PROJECT_ROOT, 'plugin/dist/local/evaluate.js'), runId], { cwd: PROJECT_ROOT, timeout: 180_000, maxBuffer: 2 * 1024 * 1024 });
    const completed = runSchema.parse(JSON.parse(await readFile(join(dir, 'evidence.json'), 'utf8')));
    if (completed.status !== 'PASS') throw new Error('Evaluator did not finish a confirmed settlement');
    console.log(JSON.stringify({ ok: true, runId, templateId, scenario, mode: 'scripted', modelCalls: 0,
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
