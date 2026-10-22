#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { keccak256, toHex, zeroAddress, decodeEventLog, type Hex } from 'viem';
import { z } from 'zod';
import { LocalWalletAdapter } from '../wallet.js';
import { loadDeployment } from '../manifest.js';
import { KuboStorage } from '../storage.js';
import { loadRun, listRunIds } from '../evaluate.js';
import { cidSchema, templateIdSchema } from '../demo-schema.js';
import { prepareInteractive, submitInteractive } from './runtime.js';
import { loadRuntimeAdapter } from './server.js';
import { JOB_STATES, PrototypeError, jsonSafe, type PrototypeRole, type RuntimeAdapter, type Scope } from './types.js';

const COMMON = ['get_wallet_info', 'get_job', 'list_jobs', 'claim_refund', 'read_deliverable', 'get_notifications'];
export function toolNamesForRole(role: PrototypeRole): string[] {
  return [...COMMON, ...(role === 'client' ? ['create_job', 'set_provider', 'set_budget', 'fund_job', 'reject_job'] : []),
    ...(role === 'provider' ? ['set_budget', 'submit_work', 'prepare_interactive_task', 'submit_interactive_work'] : []), ...(role === 'evaluator' ? ['complete_job', 'reject_job'] : [])];
}
const decimal = z.string().regex(/^[1-9]\d*$/);
export async function createLocalMcp(options: { role: PrototypeRole; runtime: RuntimeAdapter; manifestPath?: string }) {
  const role = options.role; const { runtime } = options;
  const wallet = await LocalWalletAdapter.fromManifest({ role, manifestPath: options.manifestPath });
  const { manifest, abis } = await loadDeployment(options.manifestPath); const storage = new KuboStorage();
  const server = new McpServer({ name: `agentbounty-local-${role}`, version: '1.0.0' });
  const permitted = new Set(toolNamesForRole(role));
  const scopeFor = (jobId: string): Scope => ({ environmentId: manifest.environmentId, chainId: 31337, escrowAddress: manifest.escrowAddress, jobId });
  async function record(runId: string) {
    let value: Record<string, unknown>;
    try { value = await runtime.getRun(runId, { publicView: true }) as Record<string, unknown>; }
    catch { value = (await loadRun(runId)).run as unknown as Record<string, unknown>; }
    const scope = value.scope as Scope | undefined;
    if (!scope || scope.environmentId !== manifest.environmentId || scope.escrowAddress.toLowerCase() !== manifest.escrowAddress.toLowerCase()) throw new PrototypeError('CHAIN_MISMATCH', 'Run belongs to a different deployment', 409);
    return value;
  }
  async function confirmed(submission: Awaited<ReturnType<LocalWalletAdapter['submit']>>) {
    const receipt = await wallet.waitForReceipt(submission); return jsonSafe({ transactionHash: submission.transactionHash, receipt });
  }
  const handlers = new Map<string, (args: Record<string, unknown>) => Promise<unknown>>();
  function register(name: string, description: string, schema: z.ZodRawShape, handler: (args: Record<string, unknown>) => Promise<unknown>) {
    if (!permitted.has(name)) return;
    handlers.set(name, handler);
    server.registerTool(name, { description, inputSchema: schema }, async args => {
      try { const result = await handler(args as Record<string, unknown>); return { content: [{ type: 'text' as const, text: JSON.stringify(jsonSafe(result)) }] }; }
      catch (error) { return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify({ error: { code: error instanceof PrototypeError ? error.code : 'LOCAL_OPERATION_FAILED', message: error instanceof PrototypeError ? error.message : 'Local operation failed; inspect the original transaction or runtime record.' } }) }] }; }
    });
  }
  register('get_wallet_info', 'Read the fixed local role, deployment and valueless BOUNTY balances. No keys are returned.', {}, async () => ({ role, address: await wallet.getAddress(), environmentId: manifest.environmentId, chainId: 31337, tokenSymbol: 'BOUNTY', tokenDecimals: 6, balances: await wallet.balances() }));
  register('create_job', 'Client prepares a frozen template and creates a real local task. Does not fund it.', { templateId: templateIdSchema, expiresInHours: z.number().int().min(1).max(24 * 365).default(1), assignProvider: z.boolean().default(true) }, async args => {
    const preparation = await runtime.prepareTask({ templateId: String(args.templateId) }); const block = await wallet.publicClient.getBlock();
    const submission = await wallet.createJob({ expiredAt: (block.timestamp > BigInt(Math.floor(Date.now() / 1000)) ? block.timestamp : BigInt(Math.floor(Date.now() / 1000))) + BigInt(Number(args.expiresInHours) * 3600), description: preparation.taskCommitment,
      provider: args.assignProvider ? manifest.roles.provider : zeroAddress });
    const result = await confirmed(submission); const receipt = result.receipt;
    const event = receipt.logs.map((log: { address: string; data: Hex; topics: readonly Hex[] }) => {
      if (log.address.toLowerCase() !== manifest.escrowAddress.toLowerCase()) return null;
      try { return decodeEventLog({ abi: abis.escrow, data: log.data, topics: [...log.topics] as [Hex, ...Hex[]] }); } catch { return null; }
    }).find((item: { eventName?: string } | null) => item?.eventName === 'JobCreated');
    if (!event) throw new PrototypeError('CHAIN_STATE_MISMATCH', 'Confirmed task creation event is missing', 409);
    const id = String((event.args as unknown as { jobId: bigint }).jobId); return { ...result, preparationId: preparation.preparationId, taskManifestCid: preparation.taskManifestCid, jobId: id, scope: scopeFor(id) };
  });
  register('set_provider', 'Client assigns the fixed local Provider once while the task is Open.', { jobId: decimal }, async args => confirmed(await wallet.setProvider(BigInt(String(args.jobId)), manifest.roles.provider)));
  register('set_budget', 'Client or assigned Provider sets a positive budget in integer token base units while Open.', { jobId: decimal, budgetBaseUnits: decimal.default('100000000') }, async args => confirmed(await wallet.setBudget(BigInt(String(args.jobId)), BigInt(String(args.budgetBaseUnits)))));
  register('fund_job', 'Client confirms approve and fund separately. Unknown receipt status stops the operation.', { jobId: decimal }, async args => {
    const id = BigInt(String(args.jobId)); const current = await wallet.getJob(id);
    if (current.budget <= 0n) throw new PrototypeError('CHAIN_STATE_MISMATCH', 'Budget must be agreed before funding', 409);
    const approval = await confirmed(await wallet.approve(id)); const funding = await confirmed(await wallet.fund(id, current.budget)); return { approval, funding };
  });
  register('get_job', 'Read a real task directly from RPC without Relay.', { jobId: decimal }, async args => { const id = String(args.jobId); const value = await wallet.getJob(BigInt(id)); return { scope: scopeFor(id), jobId: id, ...jsonSafe(value), status: JOB_STATES[value.status] }; });
  register('list_jobs', 'List chain tasks with bounded pagination directly from RPC.', { cursor: decimal.optional(), limit: z.number().int().min(1).max(100).default(20), status: z.enum(JOB_STATES).optional() }, async args => {
    const count = await wallet.publicClient.readContract({ address: manifest.escrowAddress, abi: abis.escrow, functionName: 'jobCount' }) as bigint;
    let id = args.cursor ? BigInt(String(args.cursor)) : count; if (id > count) throw new PrototypeError('INVALID_INPUT', 'Cursor is beyond jobCount');
    const jobs = []; for (; id >= 1n && jobs.length < Number(args.limit); id--) { const value = await wallet.getJob(id); if (args.status && JOB_STATES[value.status] !== args.status) continue; jobs.push({ jobId: String(id), scope: scopeFor(String(id)), ...jsonSafe(value), status: JOB_STATES[value.status] }); }
    return { jobs, nextCursor: id >= 1n ? String(id) : null };
  });
  register('submit_work', 'Provider starts the controlled generation/test/package/submit worker for its funded task.', { jobId: decimal, mode: z.enum(['scripted', 'live']).default('scripted'), preparationId: z.string().optional(), requestId: z.string().min(8).max(100).optional() }, async args => {
    const id = String(args.jobId); const value = await wallet.getJob(BigInt(id)); const block = await wallet.publicClient.getBlock();
    if (value.status !== 1 || value.provider.toLowerCase() !== (await wallet.getAddress()).toLowerCase() || block.timestamp >= value.expiredAt) throw new PrototypeError('CHAIN_STATE_MISMATCH', 'Provider requires its own unexpired Funded job', 409);
    return runtime.startRun({ scope: scopeFor(id), mode: args.mode as 'scripted' | 'live', preparationId: args.preparationId as string | undefined, requestId: String(args.requestId ?? randomUUID()) });
  });
  register('prepare_interactive_task', 'Prepare public inputs for the current interactive agent. Does not invoke another model.', { jobId: decimal }, async args => prepareInteractive(String(args.jobId)));
  register('submit_interactive_work', 'Test and submit the current interactive workspace candidate. Stops at Submitted; operator starts independent evaluation.', { runId: z.string().uuid() }, async args => submitInteractive(String(args.runId)));
  async function verdictReason(args: Record<string, unknown>, expected: 'pass' | 'fail') {
    const run = await record(String(args.runId)); const scope = run.scope as Scope; const report = run.verification as { verdict?: string; scope?: Scope } | undefined;
    const refs = run.artifacts as { kind: string; cid: string; cidCommitment: Hex }[];
    const ref = refs?.find(item => item.kind === 'report');
    if (scope.jobId !== String(args.jobId) || report?.verdict !== expected || report.scope?.jobId !== scope.jobId || !ref) throw new PrototypeError('CHAIN_STATE_MISMATCH', 'A matching independent verification report is required', 409);
    await storage.get(ref as never); return ref.cidCommitment;
  }
  register('complete_job', 'Evaluator completes only a task with a matching independently produced pass report.', { jobId: decimal, runId: z.string().uuid() }, async args => confirmed(await wallet.complete(BigInt(String(args.jobId)), await verdictReason(args, 'pass'))));
  register('reject_job', role === 'client' ? 'Client rejects an unfunded Open task using an existing reason CID.' : 'Evaluator rejects only a task with a matching independently produced fail report.', { jobId: decimal, runId: z.string().uuid().optional(), reasonCid: cidSchema.optional() }, async args => {
    const id = BigInt(String(args.jobId)); const value = await wallet.getJob(id);
    const reason = role === 'client' && value.status === 0 && args.reasonCid ? keccak256(toHex(String(args.reasonCid))) : role === 'evaluator' && args.runId ? await verdictReason(args, 'fail') : null;
    if (!reason) throw new PrototypeError('CHAIN_STATE_MISMATCH', 'Role, state or independent rejection report is missing', 409);
    return confirmed(await wallet.reject(id, reason));
  });
  register('claim_refund', 'Any local role may trigger an expired Funded/Submitted refund; recipient remains Client.', { jobId: decimal }, async args => confirmed(await wallet.claimRefund(BigInt(String(args.jobId)))));
  register('read_deliverable', 'Read and validate the actual delivery reference; CID cannot be recovered from bytes32.', { jobId: decimal, runId: z.string().uuid().optional() }, async args => {
    const id = String(args.jobId); const value = await wallet.getJob(BigInt(id)); let run;
    if (args.runId) run = await record(String(args.runId));
    else {
      const current = runtime.listRuns ? await runtime.listRuns({ jobId: id }) : [];
      if (current.length) run = current.at(-1) as Record<string, unknown>;
      else for (const entry of await listRunIds()) { const item = await record(entry).catch(() => null); if ((item?.scope as Scope | undefined)?.jobId === id) run = item; }
    }
    const scope = run?.scope as Scope | undefined; const refs = run?.artifacts as { kind: string; cid: string; cidCommitment: Hex }[] | undefined;
    const delivery = refs?.find(item => item.kind === 'delivery');
    if (!scope || scope.jobId !== id || !delivery || delivery.cidCommitment !== value.deliverable) throw new PrototypeError('ARTIFACT_MISMATCH', 'No saved CID reference matches the chain deliverable', 409);
    const bytes = await storage.get(delivery as never); return { jobId: id, cid: delivery.cid, content: JSON.parse(bytes.toString('utf8')) };
  });
  register('get_notifications', 'Read canonical escrow logs from RPC; messages never replace chain state.', { afterBlock: z.string().regex(/^\d+$/).optional() }, async args => {
    const block = await wallet.publicClient.getBlock(); const fromBlock = args.afterBlock ? BigInt(String(args.afterBlock)) + 1n : BigInt(manifest.deployBlock);
    if (fromBlock > block.number) return { events: [], nextBlock: String(block.number) };
    if (block.number - fromBlock > 10000n) throw new PrototypeError('INVALID_INPUT', 'Notification range is limited to 10000 blocks');
    const logs = await wallet.publicClient.getLogs({ address: manifest.escrowAddress, fromBlock, toBlock: block.number });
    return { events: logs.map(log => { try { return jsonSafe({ transactionHash: log.transactionHash, logIndex: log.logIndex, blockNumber: log.blockNumber, ...decodeEventLog({ abi: abis.escrow, data: log.data, topics: log.topics }) }); } catch { return null; } }).filter(Boolean), nextBlock: String(block.number) };
  });
  return { server, wallet, toolNames: [...handlers.keys()], execute: async (name: string, args: Record<string, unknown>) => {
    const handler = handlers.get(name); if (!handler) throw new PrototypeError('FORBIDDEN', 'Tool is not registered for this role', 403); return handler(args);
  } };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const value = process.argv[2]; const role = (value === '--role' ? process.argv[3] : value) ?? 'provider';
  if (!['client', 'provider', 'evaluator', 'treasury'].includes(role)) { console.error('Usage: mcp [--role] client|provider|evaluator|treasury'); process.exitCode = 1; }
  else loadRuntimeAdapter().then(runtime => createLocalMcp({ role: role as PrototypeRole, runtime })).then(async app => {
    await app.server.connect(new StdioServerTransport()); console.error(`AgentBounty local ${role} MCP running on stdio`);
  }).catch(() => { console.error('Local MCP startup failed'); process.exitCode = 1; });
}
