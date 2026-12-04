import { SEALED_SOURCE, openSource } from '../sealed-source.js';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decodeEventLog, decodeFunctionData, type Address, type Hex } from 'viem';
import { z } from 'zod';
import { loadDeployment, PROJECT_ROOT, DEFAULT_MANIFEST_PATH } from '../manifest.js';
import { LocalWalletAdapter, type Job } from '../wallet.js';
import { KuboStorage } from '../storage.js';
import { listRunIds, loadRun } from '../evaluate.js';
import { verifyScriptedRun, type FundAttribution } from '../verify-scripted.js';
import { templateIdSchema, taskSchema, deliverySchema, cidSchema, type StoredArtifact } from '../demo-schema.js';
import { customTaskSchema } from '../custom-task.js';
import { AuthStore } from './auth.js';
import { LocalIndexer, type IndexBackend } from './indexer.js';
import { JOB_STATES, PrototypeError, jsonSafe, roleForAddress, type RuntimeAdapter, type Scope, type SignedRequest } from './types.js';

const address = z.string().regex(/^0x[0-9a-fA-F]{40}$/);
const hash = z.string().regex(/^0x[0-9a-fA-F]{64}$/);
const decimal = z.string().regex(/^(0|[1-9]\d*)$/);
const requestId = z.string().regex(/^[a-zA-Z0-9_-]{8,100}$/);
const envelope = z.object({ auth: z.object({ challengeId: z.string().uuid(), address, signature: z.string().regex(/^0x[0-9a-fA-F]+$/).max(1024) }).strict(), data: z.record(z.unknown()) }).strict();
export type ApiResponse = { status: number; body: unknown };
export type PrototypeOptions = { runtime: RuntimeAdapter; manifestPath?: string; stateDir?: string };
export const TEMPLATE_SUMMARIES = [
  { id: 'dedupe-stable-v1', title: '稳定去重', description: '保留整数首次出现顺序', expirySeconds: 3600, publicCaseCount: 4, privateCaseCount: 6 },
  { id: 'merge-intervals-v1', title: '闭区间合并', description: '合并重叠与端点相接的整数区间', expirySeconds: 3600, publicCaseCount: 4, privateCaseCount: 6 },
];
const publicFields = ['schemaVersion', 'runId', 'scope', 'templateId', 'mode', 'modelCalls', 'scenario', 'title', 'status', 'stage',
  'startedAt', 'finishedAt', 'failure', 'logs', 'artifacts', 'transactions', 'publicTests', 'verification',
  'balanceBefore', 'balanceAfter', 'balanceBeforeBlock', 'balanceAfterBlock', 'settlement', 'model', 'verified', 'verificationError',
  'cancelled', 'workerActive', 'journal'];
/** Explicit top-level allowlist; raw invocation stderr, credentials and worker state never leave this service. */
export function publicRun(value: Record<string, unknown>): Record<string, unknown> {
  const output = Object.fromEntries(publicFields.filter(key => value[key] !== undefined).map(key => [key, value[key]]));
  if (value.mode === 'scripted' || value.mode === 'live') output.source = value.source;
  if (Array.isArray(output.transactions)) output.transactions = output.transactions.map(item => {
    const tx = item as Record<string, unknown>; return Object.fromEntries(['role', 'command', 'hash', 'blockNumber', 'status'].filter(key => tx[key] !== undefined).map(key => [key, tx[key]]));
  });
  if (Array.isArray(output.journal)) output.journal = output.journal.map(item => {
    const entry = item as Record<string, unknown>; return Object.fromEntries(['key', 'role', 'state', 'hash', 'nonce', 'blockNumber', 'recovered'].filter(key => entry[key] !== undefined).map(key => [key, entry[key]]));
  });
  if (typeof output.failure === 'string') output.failure = '运行暂停；请检查工件、执行环境或原交易状态，再请求恢复。';
  if (Array.isArray(output.logs)) output.logs = output.logs.map(item => {
    const entry = item as Record<string, unknown>;
    return { at: entry.at, phase: entry.phase, message: entry.phase === 'Fault' || entry.phase === 'Cancelled' ? '运行已停止，请检查公开状态后请求恢复。' : entry.message };
  });
  if (output.model && typeof output.model === 'object') {
    const model = output.model as Record<string, unknown>;
    output.model = { provider: model.provider, label: model.label, requestedModel: model.requestedModel, reportedModel: model.reportedModel,
      invocationSemantics: model.invocationSemantics, attempts: Array.isArray(model.attempts) ? model.attempts.map(item => {
        const a = item as Record<string, unknown>; return Object.fromEntries(['attempt', 'startedAt', 'finishedAt', 'status', 'publicVerdict', 'usage'].filter(key => a[key] !== undefined).map(key => [key, a[key]]));
      }) : [] };
  }
  return jsonSafe(output);
}
export function errorResponse(error: unknown, id: string = randomUUID()): ApiResponse {
  if (error instanceof PrototypeError) return { status: error.status, body: { error: { code: error.code, message: error.message, retryable: error.retryable, requestId: id } } };
  if (error instanceof z.ZodError || error instanceof SyntaxError) return { status: 400, body: { error: { code: 'INVALID_INPUT', message: '请求参数不符合约定。', retryable: false, requestId: id } } };
  return { status: 503, body: { error: { code: 'INTERNAL_ERROR', message: '本地服务暂时不可用，请检查服务状态和原请求记录。', retryable: true, requestId: id } } };
}

export async function createPrototypeApp(options: PrototypeOptions) {
  const loaded = await loadDeployment(options.manifestPath); const { manifest, manifestHash, abis } = loaded;
  const wallet = await LocalWalletAdapter.fromManifest({ role: 'client', manifestPath: options.manifestPath });
  const storage = new KuboStorage();
  const stateDir = options.stateDir ?? join(PROJECT_ROOT, '.runtime/prototype', manifest.environmentId);
  const auth = new AuthStore(join(stateDir, 'auth.json'), manifest);
  const indexer = new LocalIndexer(join(stateDir, 'index.json'), manifest, abis.escrow, wallet.publicClient as unknown as IndexBackend);
  const runtime = options.runtime;
  const scopeFor = (jobId: string): Scope => ({ environmentId: manifest.environmentId, chainId: 31337, escrowAddress: manifest.escrowAddress, jobId });
  async function job(id: string, blockNumber?: bigint) {
    decimal.parse(id); const count = await wallet.publicClient.readContract({ address: manifest.escrowAddress, abi: abis.escrow, functionName: 'jobCount', blockNumber }) as bigint;
    if (BigInt(id) < 1n || BigInt(id) > count) throw new PrototypeError('JOB_NOT_FOUND', '任务不存在。', 404);
    const value = blockNumber === undefined ? await wallet.getJob(BigInt(id)) : await wallet.publicClient.readContract({ address: manifest.escrowAddress, abi: abis.escrow, functionName: 'getJob', args: [BigInt(id)], blockNumber }) as Job;
    return { jobId: id, scope: scopeFor(id), status: JOB_STATES[value.status], budgetBaseUnits: String(value.budget), expiredAt: String(value.expiredAt),
      client: value.client, provider: value.provider, evaluator: value.evaluator, description: value.description, deliverable: value.deliverable };
  }
  async function allRuns(jobId?: string) {
    const found = new Map<string, Record<string, unknown>>();
    for (const id of await listRunIds()) {
      try { const { run } = await loadRun(id); if (run.scope?.environmentId === manifest.environmentId && run.scope.escrowAddress.toLowerCase() === manifest.escrowAddress.toLowerCase() && (!jobId || run.scope.jobId === jobId)) found.set(run.runId, run as unknown as Record<string, unknown>); } catch { /* corrupt history is not a chain fact */ }
    }
    if (runtime.listRuns) for (const record of await runtime.listRuns({ jobId })) {
      const value = record as Record<string, unknown>; const scope = value.scope as Scope | undefined;
      if (scope?.environmentId === manifest.environmentId && scope.escrowAddress.toLowerCase() === manifest.escrowAddress.toLowerCase() && (!jobId || scope.jobId === jobId)) found.set(String(value.runId), value);
    }
    return [...found.values()].sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt)));
  }
  async function run(id: string) {
    z.string().uuid().parse(id);
    try { return publicRun(await runtime.getRun(id, { publicView: true }) as Record<string, unknown>); }
    catch {
      try { return publicRun((await loadRun(id)).run as unknown as Record<string, unknown>); }
      catch { throw new PrototypeError('RUN_NOT_FOUND', '运行记录不存在。', 404); }
    }
  }
  async function publicTask(current: Awaited<ReturnType<typeof job>>, records: Record<string, unknown>[]) {
    const ref = (records.at(-1)?.artifacts as StoredArtifact[] | undefined)?.find(item => item.kind === 'task');
    const preparation = !ref && runtime.findPreparationByCommitment ? await runtime.findPreparationByCommitment(current.description) : null;
    const cid = ref?.cid ?? preparation?.taskManifestCid;
    if (!cid) return null;
    const { keccak256, toHex } = await import('viem');
    if (keccak256(toHex(cid)) !== current.description) throw new PrototypeError('ARTIFACT_MISMATCH', '任务清单CID与链上描述承诺不一致。', 409);
    let bytes: Buffer;
    if (ref) bytes = await storage.get(ref);
    else {
      cidSchema.parse(cid);
      const response = await fetch(new URL(`/api/v0/cat?arg=${cid}`, storage.url), { method: 'POST', signal: AbortSignal.timeout(15000), redirect: 'error' });
      if (!response.ok) throw new PrototypeError('STORAGE_UNAVAILABLE', '任务清单暂不可用。', 503, true);
      bytes = await boundedBody(response, 262143);
      const { rawFixtureCid } = await import('../demo.js');
      if (rawFixtureCid(bytes) !== cid) throw new PrototypeError('ARTIFACT_MISMATCH', '任务清单内容与CID不一致。', 409);
    }
    const task = taskSchema.parse(JSON.parse(bytes.toString('utf8')));
    if (task.client.toLowerCase() !== current.client.toLowerCase() || task.evaluator.toLowerCase() !== current.evaluator.toLowerCase()) throw new PrototypeError('ARTIFACT_MISMATCH', '任务清单角色与链上任务不一致。', 409);
    return { ...task, taskManifestCid: cid, descriptionCommitment: current.description, verified: true };
  }
  async function evidence(id: string) {
    const current = await job(id); const records = await allRuns(id); const latest = records.at(-1);
    const missing: { field: string; reason: string }[] = [];
    if (!latest) missing.push({ field: 'run', reason: '未找到同一环境和任务的运行记录。' });
    const transactions = [];
    for (const raw of (latest?.transactions as Record<string, unknown>[] | undefined) ?? []) {
      const txHash = hash.parse(raw.hash) as Hex;
      try {
        const tx = await wallet.publicClient.getTransaction({ hash: txHash }); const receipt = await wallet.publicClient.getTransactionReceipt({ hash: txHash });
        const block = await wallet.publicClient.getBlock({ blockNumber: receipt.blockNumber });
        if (receipt.status !== 'success' || block.hash !== receipt.blockHash) throw new Error('Noncanonical receipt');
        let call = null;
        try { call = jsonSafe(decodeFunctionData({ abi: tx.to?.toLowerCase() === manifest.tokenAddress.toLowerCase() ? abis.token : abis.escrow, data: tx.input })); } catch { /* explicitly missing below */ }
        if (!call) missing.push({ field: `transactions.${txHash}.call`, reason: '交易输入无法按固定ABI解码。' });
        transactions.push(jsonSafe({ role: raw.role, command: raw.command, hash: txHash, blockNumber: String(receipt.blockNumber), status: receipt.status, receipt, transaction: tx, call }));
      } catch { missing.push({ field: `transactions.${txHash}`, reason: '回执或规范区块不可核对。' }); }
    }
    const artifacts = [];
    for (const raw of (latest?.artifacts as Record<string, unknown>[] | undefined) ?? []) {
      try { await storage.get(raw as never); artifacts.push({ ...raw, available: true, verified: true }); }
      catch { artifacts.push({ ...raw, available: false, verified: false }); missing.push({ field: `artifacts.${String(raw.cid)}`, reason: '工件未取回或内容校验失败。' }); }
    }
    const report = latest?.verification ?? null; const settlement = latest?.settlement as Record<string, unknown> | undefined;
    if (!report) missing.push({ field: 'report', reason: '尚无独立验收报告。' });
    let settlementVerified = false;
    if (settlement) {
      const tx = transactions.find(item => item.hash === settlement.transactionHash); const call = tx?.call;
      if (call && (call.functionName === 'complete' || call.functionName === 'reject') && String(call.args?.[0]) === id && call.args?.[1] === settlement.reason &&
        typeof settlement.reportCid === 'string') {
        const { keccak256, toHex } = await import('viem'); settlementVerified = settlement.reason === keccak256(toHex(settlement.reportCid));
      }
    }
    if (!settlementVerified && (current.status === 'Completed' || current.status === 'Rejected')) missing.push({ field: 'settlement', reason: '未获得与报告CID一致的真实裁定输入。' });
    if (!latest?.balanceBefore || !latest?.balanceAfter) missing.push({ field: 'balances', reason: '尚无完整固定区块余额记录。' });
    let fundAttribution: FundAttribution | null = null;
    if (latest?.status === 'PASS' || latest?.settlement) {
      try { fundAttribution = (await verifyScriptedRun(String(latest.runId), { wallet })).fundAttribution; }
      catch { missing.push({ field: 'run.verification', reason: '运行归档、交易顺序、报告或固定区块余额未通过独立复核。' }); }
    }
    if (latest && latest.status !== 'PASS') missing.push({ field: 'run.completion', reason: '运行尚未完成可独立复核的归档。' });
    return { schemaVersion: 'agentbounty.evidence.export.v1', scope: scopeFor(id), job: current,
      runs: records.map(item => publicRun(item)), artifacts, report, settlement: settlement ? { ...settlement, verified: settlementVerified } : null,
      transactions, balances: { before: latest?.balanceBefore ?? null, after: latest?.balanceAfter ?? null, beforeBlock: latest?.balanceBeforeBlock ?? null, afterBlock: latest?.balanceAfterBlock ?? null,
        jobAttributedDelta: fundAttribution?.jobAttributedDelta ?? null, windowDelta: fundAttribution?.windowDelta ?? null,
        otherActivityDelta: fundAttribution?.otherActivityDelta ?? null, windowContainsOtherActivity: fundAttribution?.windowContainsOtherActivity ?? null,
        attribution: fundAttribution },
      versions: { upstreamCommit: manifest.upstreamCommit, manifestHash, abiFileHash: manifest.abiFileHash }, missing, verified: missing.length === 0 };
  }
  async function jobs(url: URL) {
    const limit = Number(url.searchParams.get('limit') ?? 20); if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new PrototypeError('INVALID_INPUT', 'limit必须为1到100');
    const status = url.searchParams.get('status'); if (status && !JOB_STATES.includes(status as never)) throw new PrototypeError('INVALID_INPUT', '任务状态无效');
    const sync = await indexer.sync(); const blockNumber = BigInt(sync.blockNumber);
    const count = await wallet.publicClient.readContract({ address: manifest.escrowAddress, abi: abis.escrow, functionName: 'jobCount', blockNumber }) as bigint;
    const cursor = url.searchParams.get('cursor'); if (cursor) decimal.parse(cursor);
    let id = cursor ? BigInt(cursor) : count; if (id > count) throw new PrototypeError('INVALID_INPUT', 'cursor超过任务数量');
    const records = await allRuns(); const items = [];
    for (; id >= 1n && items.length < limit; id--) {
      const current = await job(String(id), blockNumber); if (status && current.status !== status) continue;
      const latest = records.filter(item => (item.scope as Scope).jobId === current.jobId).at(-1);
      items.push({ ...current, title: latest?.title ?? `任务 #${current.jobId}`, templateId: latest?.templateId ?? null, mode: latest?.mode ?? null, runId: latest?.runId ?? null });
    }
    return { jobs: items, nextCursor: id >= 1n ? String(id) : null, sync };
  }
  async function agents(selected?: string) {
    const block = await wallet.publicClient.getBlock();
    const count = await wallet.publicClient.readContract({ address: manifest.escrowAddress, abi: abis.escrow, functionName: 'jobCount', blockNumber: block.number }) as bigint;
    const all: Awaited<ReturnType<typeof job>>[] = []; for (let i = 1n; i <= count; i++) all.push(await job(String(i), block.number));
    const runs = await allRuns();
    const values = (['client', 'provider', 'evaluator', 'treasury'] as const).map(role => {
      const addr = manifest.roles[role]; const related = all.filter(item => role === 'treasury' ? item.status === 'Completed' : item[role].toLowerCase() === addr.toLowerCase());
      const capabilities = [...new Set(runs.filter(item => related.some(j => j.jobId === (item.scope as Scope).jobId && j.status === 'Completed')).map(item => String(item.templateId)))];
      return { address: addr, role, totalJobs: related.length, jobsCompleted: related.filter(item => item.status === 'Completed').length,
        jobsRejected: related.filter(item => item.status === 'Rejected').length, capabilities, capabilitySource: 'confirmed-completed-jobs', declaredCapabilities: ['python', 'json-function'] };
    });
    if (!selected) return { agents: values };
    const value = values.find(item => item.address.toLowerCase() === selected.toLowerCase()); if (!value) throw new PrototypeError('JOB_NOT_FOUND', '本地角色地址不存在。', 404);
    const related = all.filter(item => value.role === 'treasury' ? item.status === 'Completed' : item[value.role].toLowerCase() === selected.toLowerCase());
    return { agent: value, jobs: related, runs: runs.filter(item => related.some(j => j.jobId === (item.scope as Scope).jobId)).map(publicRun) };
  }
  async function authenticated(data: unknown, action: string, jobId: string, roles: string[], work: (body: Record<string, unknown>, identity: Address, id: string) => Promise<unknown>): Promise<ApiResponse> {
    const parsed = envelope.parse(data) as SignedRequest;
    const lease = await auth.begin(parsed, { action, jobId, roles }, async challenge => {
      if (action !== 'runs.start' || !runtime.findRunByRequestId) return null;
      const original = await runtime.findRunByRequestId(challenge.requestId); return original ? { status: 200, body: original } : null;
    });
    if (lease.replay) return lease.replay;
    let response: ApiResponse;
    try {
      if (parsed.data.requestId !== undefined && parsed.data.requestId !== lease.challenge.requestId) throw new PrototypeError('UNAUTHORIZED', 'requestId不匹配', 403);
      response = { status: 200, body: await work(parsed.data, lease.challenge.address, lease.challenge.requestId) };
    } catch (error) { response = errorResponse(error, lease.challenge.requestId); }
    // Never put plaintext reads in the persistent idempotency/replay cache.
    const privateRead = action === 'interactive.candidate' || action === 'interactive.download';
    await lease.finish(privateRead ? { status: 403, body: { error: { code: 'FORBIDDEN', message: '请重新签名读取。' } } } : response);
    return response;
  }
  async function dispatch(method: string, path: string, body?: unknown): Promise<ApiResponse> {
    try {
      const url = new URL(path, 'http://127.0.0.1:8787'); const pathname = url.pathname;
      if (method === 'GET' && pathname === '/health') {
        await wallet.assertDeployment(); await indexer.sync();
        const response = await fetch(new URL('/api/v0/version', storage.url), { method: 'POST', signal: AbortSignal.timeout(3000), redirect: 'error' });
        return { status: response.ok ? 200 : 503, body: { service: 'agentbounty-local-prototype', ready: response.ok, chainId: 31337, environmentId: manifest.environmentId, dependencies: { chain: 'ready', storage: response.ok ? 'ready' : 'unavailable' } } };
      }
      if (method === 'GET' && pathname === '/config') return { status: 200, body: { schemaVersion: 'agentbounty.prototype.config.v1', deployment: manifest, manifestHash, abis, roles: manifest.roles, token: { symbol: 'BOUNTY', decimals: 6 }, templates: TEMPLATE_SUMMARIES, capabilities: { browserTransactions: true, localMcp: true, indexer: true } } };
      if (method === 'POST' && pathname === '/auth/challenge') return { status: 200, body: await auth.issue(z.object({ address, jobId: decimal, action: z.string(), requestId, bodyHash: hash }).strict().parse(body) as never) };
      if (method === 'GET' && pathname === '/relay/jobs') return { status: 200, body: await jobs(url) };
      const detail = pathname.match(/^\/relay\/jobs\/(\d+)$/);
      if (method === 'GET' && detail) { const current = await job(detail[1]); const records = await allRuns(detail[1]); return { status: 200, body: { job: current, task: await publicTask(current, records), runs: records.map(publicRun), evidence: { url: `/evidence/jobs/${detail[1]}` } } }; }
      if (method === 'GET' && pathname === '/relay/agents') return { status: 200, body: await agents() };
      const agent = pathname.match(/^\/relay\/agents\/(0x[0-9a-fA-F]{40})$/); if (method === 'GET' && agent) return { status: 200, body: await agents(agent[1]) };
      if (method === 'GET' && pathname === '/relay/events') return { status: 200, body: await indexer.events(url.searchParams.get('afterCursor') ?? '0', Number(url.searchParams.get('limit') ?? 100), url.searchParams.get('jobId') ?? undefined) };
      if (method === 'POST' && pathname === '/tasks/prepare') return authenticated(body, 'tasks.prepare', '0', ['client'], async input => {
        const data = z.object({ templateId: templateIdSchema, customTask: customTaskSchema.optional(), provider: address.optional(), evaluator: address.optional(), budgetBaseUnits: decimal.optional(), expiredAt: decimal.optional(), requestId: requestId.optional() }).strict().parse(input);
        if ((data.provider && data.provider.toLowerCase() !== manifest.roles.provider.toLowerCase()) || (data.evaluator && data.evaluator.toLowerCase() !== manifest.roles.evaluator.toLowerCase()) || (data.budgetBaseUnits && data.budgetBaseUnits !== '100000000')) throw new PrototypeError('INVALID_INPUT', '完整本地原型使用固定角色与100 BOUNTY预算。');
        const block = await wallet.publicClient.getBlock(); const expiry = data.expiredAt ? BigInt(data.expiredAt) : block.timestamp + 3600n;
        if (expiry <= block.timestamp || expiry > block.timestamp + 31_536_000n) throw new PrototypeError('INVALID_INPUT', '到期时间必须在未来一年内。');
        const preparation = await runtime.prepareTask({ templateId: data.templateId, customTask: data.customTask });
        const { keccak256, toHex } = await import('viem'); const { rawFixtureCid } = await import('../demo.js');
        cidSchema.parse(preparation.taskManifestCid);
        const response = await fetch(new URL(`/api/v0/cat?arg=${preparation.taskManifestCid}`, storage.url), { method: 'POST', signal: AbortSignal.timeout(15000), redirect: 'error' });
        const bytes = Buffer.from(await boundedBody(response, 262143));
        if (!response.ok || rawFixtureCid(bytes) !== preparation.taskManifestCid || keccak256(toHex(preparation.taskManifestCid)) !== preparation.taskCommitment) throw new PrototypeError('ARTIFACT_MISMATCH', '准备清单内容或承诺不一致。');
        const taskManifest = taskSchema.parse(JSON.parse(bytes.toString('utf8')));
        if (taskManifest.templateId !== preparation.templateId || taskManifest.client.toLowerCase() !== manifest.roles.client.toLowerCase() || taskManifest.evaluator.toLowerCase() !== manifest.roles.evaluator.toLowerCase()) throw new PrototypeError('ARTIFACT_MISMATCH', '准备清单角色或模板不一致。');
        return { ...preparation, taskManifest, descriptionCommitment: preparation.taskCommitment, client: manifest.roles.client, provider: manifest.roles.provider, evaluator: manifest.roles.evaluator, expiredAt: String(expiry), budgetBaseUnits: '100000000' };
      });
      if (method === 'POST' && pathname === '/pin') return authenticated(body, 'pin', String((body as SignedRequest)?.data?.jobId ?? '0'), ['client', 'provider', 'evaluator', 'treasury'], async (input, _identity, id) => {
        const data = z.object({ bytesBase64: z.string().max(349528), kind: z.string().max(60), logicalPath: z.string().max(120), mediaType: z.enum(['application/json', 'text/x-python', 'text/plain']), requestId: requestId.optional(), jobId: decimal.optional() }).strict().parse(input);
        if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(data.bytesBase64)) throw new PrototypeError('INVALID_INPUT', '文件Base64编码无效。');
        return storage.put(Buffer.from(data.bytesBase64, 'base64'), data.kind, data.logicalPath, data.mediaType, join(stateDir, 'uploads', id));
      });
      const ipfs = pathname.match(/^\/ipfs\/([^/]+)$/);
      if (method === 'GET' && ipfs) {
        const cid = cidSchema.parse(ipfs[1]); const response = await fetch(new URL(`/api/v0/cat?arg=${cid}`, storage.url), { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new PrototypeError('STORAGE_UNAVAILABLE', '工件暂不可用。', 503, true);
        const bytes = await boundedBody(response, 262143); const { rawFixtureCid } = await import('../demo.js');
        if (rawFixtureCid(bytes) !== cid) throw new PrototypeError('ARTIFACT_MISMATCH', '工件CID不匹配。', 409);
        return { status: 200, body: { cid, byteLength: bytes.length, bytesBase64: Buffer.from(bytes).toString('base64') } };
      }
      if (method === 'POST' && pathname === '/runs') {
        const id = String((body as SignedRequest)?.data?.jobId ?? ''); decimal.parse(id);
        return authenticated(body, 'runs.start', id, ['provider'], async (input, identity, reqId) => {
          const data = z.object({ jobId: decimal, preparationId: z.string().optional(), mode: z.enum(['scripted', 'live']), requestId: requestId.optional() }).strict().parse(input);
          const current = await job(data.jobId); const block = await wallet.publicClient.getBlock();
          if (current.provider.toLowerCase() !== identity.toLowerCase() || current.status !== 'Funded' || block.timestamp >= BigInt(current.expiredAt)) throw new PrototypeError('CHAIN_STATE_MISMATCH', '只有未到期Funded任务的指定Provider可以启动。', 409);
          return runtime.startRun({ scope: scopeFor(id), mode: data.mode, requestId: reqId, preparationId: data.preparationId });
        });
      }
      const interactiveRoute = pathname.match(/^\/interactive\/([0-9a-f-]{36})\/(candidate|test|package|download)$/i);
      if (interactiveRoute) {
        const id = interactiveRoute[1]; const action = interactiveRoute[2];
        const record = await run(id); const scope = record.scope as Scope;
        if (!scope || record.mode !== 'interactive') throw new PrototypeError('INVALID_INPUT', '不是交互式任务');
        const module = await import('./runtime.js');
        if (method === 'POST' && (action === 'candidate' || action === 'download')) {
          const role = action === 'download' ? 'client' : 'provider';
          return authenticated(body, 'interactive.' + action, scope.jobId, [role], async (input, identity) => {
            z.object({ runId: z.literal(id) }).strict().parse(input);
            const current = await job(scope.jobId);
            if (scope.environmentId !== manifest.environmentId || scope.chainId !== 31337 ||
                scope.escrowAddress.toLowerCase() !== manifest.escrowAddress.toLowerCase() ||
                current[role].toLowerCase() !== identity.toLowerCase()) throw new PrototypeError('FORBIDDEN', '钱包与任务不匹配。', 403);
            if (action === 'candidate') return module.candidatePreview(id);
            const refs = record.artifacts as StoredArtifact[];
            const delivery = refs.find(a => a.kind === 'delivery');
            if (current.status !== 'Completed' || !delivery || current.deliverable !== delivery.cidCommitment)
              throw new PrototypeError('FORBIDDEN', '仅已成功结算的交付可以下载。', 403);
            const fixed = deliverySchema.parse(JSON.parse((await storage.get(delivery)).toString('utf8')));
            const file = fixed.files[0];
            if (fixed.runId !== id || fixed.scope.jobId !== current.jobId || fixed.provider.toLowerCase() !== current.provider.toLowerCase() ||
                file.mediaType !== SEALED_SOURCE || file.logicalPath !== 'src/solution.py') throw new PrototypeError('ARTIFACT_MISMATCH', '交付版本不匹配。', 409);
            const ref = refs.find(a => a.kind === 'candidate' && a.cid === file.cid && a.contentHash === file.contentHash);
            if (!ref) throw new PrototypeError('ARTIFACT_MISMATCH', '未找到已提交的源码工件。', 409);
            return { bytesBase64: (await openSource(id, await storage.get(ref))).toString('base64') };
          });
        }
        if (method === 'POST' && (action === 'test' || action === 'package')) {
          return authenticated(body, `interactive.${action}`, scope.jobId, ['provider'], async (input, identity) => {
            const data = z.object({ candidateHash: hash, requestId: requestId.optional() }).strict().parse(input);
            const current = await job(scope.jobId);
            if (current.provider.toLowerCase() !== identity.toLowerCase() || current.status !== 'Funded') throw new PrototypeError('FORBIDDEN', '仅Funded任务的Provider可以执行', 403);
            return action === 'test' ? module.publicTestInteractive(id, data.candidateHash) : module.submitInteractive(id, { packageOnly: true, expectedHash: data.candidateHash });
          });
        }
      }
      const runRoute = pathname.match(/^\/runs\/([0-9a-f-]{36})(?:\/(events|cancel|resume))?$/i);
      if (runRoute) {
        const id = runRoute[1]; const suffix = runRoute[2];
        if (method === 'GET' && !suffix) return { status: 200, body: await run(id) };
        if (method === 'GET' && suffix === 'events') {
          const after = Number(url.searchParams.get('afterSeq') ?? 0); if (!Number.isSafeInteger(after) || after < 0) throw new PrototypeError('INVALID_INPUT', '事件序号无效。');
          const result = await runtime.listRunEvents(id, after);
          return { status: 200, body: { ...result, events: result.events.map(event => event.type === 'Fault' || event.type === 'Cancelled' ? { ...event, message: '运行已停止，请检查公开状态后请求恢复。', data: undefined } : event) } };
        }
        if (method === 'POST' && (suffix === 'cancel' || suffix === 'resume')) {
          const record = await run(id); const scope = record.scope as Scope | undefined; if (!scope) throw new PrototypeError('CHAIN_STATE_MISMATCH', '运行尚未绑定任务。', 409);
          return authenticated(body, `runs.${suffix}`, scope.jobId, ['provider'], async (input, identity, reqId) => {
            z.object({ requestId: requestId.optional() }).strict().parse(input); const current = await job(scope.jobId);
            if (current.provider.toLowerCase() !== identity.toLowerCase()) throw new PrototypeError('FORBIDDEN', '仅指定Provider可管理运行。', 403);
            return suffix === 'cancel' ? runtime.cancelRun(id, { address: identity, requestId: reqId }) : runtime.resumeRun(id, { address: identity, requestId: reqId });
          });
        }
      }
      const evidenceRoute = pathname.match(/^\/evidence\/jobs\/(\d+)(?:\/export)?$/); if (method === 'GET' && evidenceRoute) return { status: 200, body: await evidence(evidenceRoute[1]) };
      if (method === 'POST' && pathname === '/relay/events') {
        const id = String((body as SignedRequest)?.data?.jobId ?? '0'); decimal.parse(id);
        return authenticated(body, 'relay.events', id, ['client', 'provider', 'evaluator', 'treasury'], async (input, identity, reqId) => {
          const data = z.object({ type: z.string().regex(/^[a-zA-Z][a-zA-Z0-9:_-]{1,60}$/), jobId: decimal,
            message: z.string().max(1000).optional(), transactionHash: hash.optional(), logIndex: z.number().int().nonnegative().optional(), requestId: requestId.optional() }).strict().parse(input);
          const current = await job(data.jobId); const role = roleForAddress(manifest, identity);
          if (role !== 'treasury' && current[role as 'client' | 'provider' | 'evaluator'].toLowerCase() !== identity.toLowerCase()) throw new PrototypeError('FORBIDDEN', '消息发送者不属于该任务。', 403);
          const chainTypes: Record<string, string> = { 'job:created': 'JobCreated', 'job:funded': 'JobFunded', 'job:submitted': 'WorkSubmitted', 'job:completed': 'JobCompleted', 'job:rejected': 'JobRejected', 'job:refunded': 'RefundClaimed' };
          let claim: Record<string, unknown> = {};
          if (chainTypes[data.type] || data.transactionHash || data.logIndex !== undefined) {
            if (!chainTypes[data.type] || !data.transactionHash || data.logIndex === undefined) throw new PrototypeError('INVALID_INPUT', '链上消息必须指定已知事件、交易和logIndex。');
            const receipt = await wallet.publicClient.getTransactionReceipt({ hash: data.transactionHash as Hex }); const tx = await wallet.publicClient.getTransaction({ hash: data.transactionHash as Hex });
            const block = await wallet.publicClient.getBlock({ blockNumber: receipt.blockNumber });
            const log = receipt.logs.find(item => item.logIndex === data.logIndex && item.address.toLowerCase() === manifest.escrowAddress.toLowerCase());
            if (receipt.status !== 'success' || block.hash !== receipt.blockHash || tx.from.toLowerCase() !== identity.toLowerCase() || !log) throw new PrototypeError('CHAIN_STATE_MISMATCH', '链上事件的身份、回执或规范区块不匹配。', 409);
            const decoded = decodeEventLog({ abi: abis.escrow, data: log.data, topics: log.topics });
            if (decoded.eventName !== chainTypes[data.type] || String((decoded.args as { jobId?: bigint }).jobId) !== data.jobId) throw new PrototypeError('CHAIN_STATE_MISMATCH', '事件类型或任务编号不一致。', 409);
            claim = { transactionHash: data.transactionHash, logIndex: data.logIndex, blockNumber: String(receipt.blockNumber), blockHash: receipt.blockHash };
          } else if (!data.type.startsWith('run:') && data.type !== 'agent:ready') throw new PrototypeError('INVALID_INPUT', '未知消息类型。');
          if (data.type.startsWith('run:') && role !== 'provider' && role !== 'evaluator') throw new PrototypeError('FORBIDDEN', '该角色不能发布执行消息。', 403);
          return indexer.appendSigned({ id: `signed:${reqId}`, type: data.type, jobId: data.jobId, address: identity, data: { message: data.message ?? '', verifiedChainClaim: Boolean(data.transactionHash) }, ...claim });
        });
      }
      return { status: 404, body: { error: { code: 'INVALID_INPUT', message: '接口不存在。', retryable: false, requestId: randomUUID() } } };
    } catch (error) { return errorResponse(error); }
  }
  return { dispatch, wallet, storage, auth, indexer, manifest, manifestHash, abis };
}

export async function boundedBody(response: Response, limit: number): Promise<Buffer> {
  const reader = response.body?.getReader(); if (!reader) throw new PrototypeError('STORAGE_UNAVAILABLE', '响应为空。', 503);
  const parts: Uint8Array[] = []; let size = 0;
  try { while (true) { const item = await reader.read(); if (item.done) break; size += item.value.length; if (size > limit) throw new PrototypeError('INVALID_INPUT', '工件超出大小限制。', 413); parts.push(item.value); } }
  finally { await reader.cancel(); }
  return Buffer.concat(parts);
}
async function requestBody(request: IncomingMessage) {
  let size = 0; const parts = []; for await (const chunk of request) { size += chunk.length; if (size > 512 * 1024) throw new PrototypeError('INVALID_INPUT', '请求体超出限制。', 413); parts.push(chunk); }
  return size ? JSON.parse(Buffer.concat(parts).toString('utf8')) : undefined;
}
export async function createPrototypeServer(options: PrototypeOptions) {
  const app = await createPrototypeApp(options);
  const lastReads = new Map<string, number>();
  const server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
    const started = Date.now();
    let result: ApiResponse;
    try {
      const origin = request.headers.origin;
      if (origin) { const url = new URL(origin); if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') throw new PrototypeError('FORBIDDEN', '仅允许本地来源。', 403); }
      result = await app.dispatch(request.method ?? 'GET', request.url ?? '/', await requestBody(request));
    } catch (error) { result = errorResponse(error); }
    const method = request.method ?? 'GET';
    const path = (request.url ?? '/').split('?')[0].replace(/[^a-zA-Z0-9/_-]/g, '').slice(0, 160);
    const key = method + ' ' + path;
    if (method !== 'GET' || result.status >= 400 || path !== '/health' && Date.now() - (lastReads.get(key) ?? 0) > 15000) {
      console.error(`[${new Date().toISOString()}] API ${key} → ${result.status} (${Date.now() - started} ms)`);
      if (lastReads.size >= 256) lastReads.clear();
      lastReads.set(key, Date.now());
    }
    response.writeHead(result.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); response.end(JSON.stringify(result.body));
  });
  return { ...app, server, listen: () => new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(8787, '127.0.0.1', () => resolve()); }) };
}
export async function loadRuntimeAdapter(manifestPath = DEFAULT_MANIFEST_PATH): Promise<RuntimeAdapter> {
  const runtimeUrl = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'runtime.js')).href;
  const module = await import(runtimeUrl) as { createPrototypeRuntime?: (input: { manifestPath: string }) => Promise<RuntimeAdapter> | RuntimeAdapter };
  if (!module.createPrototypeRuntime) throw new PrototypeError('INTERNAL_ERROR', 'Runtime adapter is not installed', 503);
  return module.createPrototypeRuntime({ manifestPath });
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  loadRuntimeAdapter().then(runtime => createPrototypeServer({ runtime })).then(async app => {
    await app.listen(); console.error('AgentBounty prototype listening on http://127.0.0.1:8787');
    for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => app.server.close(() => process.exit(0)));
  }).catch(() => { console.error('Prototype startup failed; inspect local deployment and runtime'); process.exitCode = 1; });
}
