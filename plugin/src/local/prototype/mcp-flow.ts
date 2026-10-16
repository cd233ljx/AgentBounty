/** Explicit serial integration harness. It writes only valueless local-chain jobs and is never run by node --test. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { PROJECT_ROOT } from '../manifest.js';
import { loadRuntimeAdapter } from './server.js';
import type { PrototypeRole } from './types.js';

const timeout = { timeout: 20000 };
async function connect(role: PrototypeRole) {
  const transport = new StdioClientTransport({ command: process.execPath,
    args: [join(PROJECT_ROOT, 'plugin/dist/local/prototype/mcp.js'), '--role', role], cwd: PROJECT_ROOT, stderr: 'pipe',
    env: { PATH: process.env.PATH ?? '', APP_PROFILE: 'course-local-scripted', RPC_URL: 'http://127.0.0.1:8545' } });
  transport.stderr?.on('data', () => undefined); const client = new Client({ name: 'agentbounty-mcp-flow-check', version: '1.0.0' });
  await client.connect(transport, timeout); return client;
}
async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
  const result = await client.callTool({ name, arguments: args }, undefined, timeout);
  assert(Array.isArray(result.content), 'MCP content must be an array');
  const text = (result.content as { type: string; text?: string }[]).find(item => item.type === 'text'); assert(typeof text?.text === 'string', 'MCP tool returned JSON text');
  const value = JSON.parse(text.text); assert(!result.isError, `${name} failed: ${JSON.stringify(value)}`); return value;
}
async function deny(client: Client, role: string, name: string) {
  let denied = false; try { denied = (await client.callTool({ name, arguments: {} }, undefined, timeout)).isError === true; } catch { denied = true; }
  assert(denied, role + ' must deny ' + name); return { role, tool: name, denied: true };
}
const progress = (stage: string, data: Record<string, unknown> = {}) => process.stdout.write(JSON.stringify({ stage, ...data }) + '\n');
export async function runMcpFlow() {
  const client = await connect('client'); let provider: Client | undefined; let evaluator: Client | undefined;
  try {
    provider = await connect('provider'); evaluator = await connect('evaluator');
    const permissions = [await deny(provider, 'provider', 'complete_job'), await deny(provider, 'provider', 'reject_job'),
      await deny(client, 'client', 'submit_work'), await deny(evaluator, 'evaluator', 'create_job')];
    progress('RoleDenials', { permissions });
    const creation = await call(client, 'create_job', { templateId: 'dedupe-stable-v1', expiresInHours: 1, assignProvider: false });
    const jobId = String(creation.jobId); assert.match(jobId, /^[1-9]\d*$/); progress('Created', { jobId, transactionHash: creation.transactionHash });
    const assignment = await call(client, 'set_provider', { jobId });
    const budget = await call(client, 'set_budget', { jobId, budgetBaseUnits: '100000000' });
    const funding = await call(client, 'fund_job', { jobId });
    assert.equal((await call(provider, 'get_job', { jobId })).status, 'Funded'); progress('Funded', { jobId });
    const start = await call(provider, 'submit_work', { jobId, mode: 'scripted', preparationId: creation.preparationId, requestId: 'mcp-flow-' + randomUUID() });
    const runId = String(start.runId); progress('WorkerStarted', { jobId, runId });
    const runtime = await loadRuntimeAdapter(); const deadline = Date.now() + 180000; let record: Record<string, unknown> = {};
    while (Date.now() < deadline) {
      record = await runtime.getRun(runId, { publicView: true }) as Record<string, unknown>;
      if (record.status === 'PASS' || record.status === 'FAIL') break;
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    assert.equal(record.status, 'PASS', 'independent worker must finish successfully'); assert.equal(record.verified, true, 'runtime evidence must verify');
    const job = await call(evaluator, 'get_job', { jobId }); assert.equal(job.status, 'Completed');
    const delivery = await call(provider, 'read_deliverable', { jobId, runId });
    const content = delivery.content as Record<string, unknown>; assert.equal(content.schemaVersion, 'agentbounty.delivery.v1'); assert.equal(content.runId, runId);
    const creationReceipt = creation.receipt as Record<string, unknown>;
    const notifications = await call(provider, 'get_notifications', { afterBlock: String(BigInt(String(creationReceipt.blockNumber)) - 1n) });
    const events = notifications.events as Record<string, unknown>[];
    for (const name of ['JobCreated', 'JobFunded', 'WorkSubmitted', 'JobCompleted']) assert(events.some(event => event.eventName === name && String((event.args as Record<string, unknown>).jobId) === jobId), name);
    const result = { schemaVersion: 'agentbounty.mcp-flow-check.v1', status: 'PASS', jobId, runId,
      permissions, creation, assignment, budget, funding, start, job, delivery, notifications,
      evidence: { verified: record.verified, modelCalls: record.modelCalls, settlement: record.settlement,
        balanceBefore: record.balanceBefore, balanceAfter: record.balanceAfter, transactions: record.transactions } };
    progress('Complete', result); return result;
  } finally { await evaluator?.close(); await provider?.close(); await client.close(); }
}
/** Read-only reconciliation of a previously executed flow; no create/fund/submit or resume request occurs. */
export async function inspectExistingMcpFlow(jobId: string, runId: string) {
  assert.match(jobId, /^[1-9]\d*$/); assert.match(runId, /^[0-9a-f-]{36}$/i);
  const provider = await connect('provider'); let evaluator: Client | undefined;
  try {
    evaluator = await connect('evaluator');
    const runtime = await loadRuntimeAdapter(); const record = await runtime.getRun(runId, { publicView: true }) as Record<string, unknown>;
    assert.equal((record.scope as Record<string, unknown>).jobId, jobId); assert.equal(record.status, 'PASS'); assert.equal(record.verified, true);
    const job = await call(evaluator, 'get_job', { jobId }); assert.equal(job.status, 'Completed');
    const delivery = await call(provider, 'read_deliverable', { jobId, runId });
    assert.equal((delivery.content as Record<string, unknown>).runId, runId);
    const notifications = await call(provider, 'get_notifications'); const events = (notifications.events as Record<string, unknown>[]).filter(event => String((event.args as Record<string, unknown>).jobId) === jobId);
    for (const name of ['JobCreated', 'JobFunded', 'WorkSubmitted', 'JobCompleted']) assert(events.some(event => event.eventName === name), name);
    const permissions = [await deny(provider, 'provider', 'complete_job'), await deny(provider, 'provider', 'reject_job'), await deny(evaluator, 'evaluator', 'create_job')];
    const result = { schemaVersion: 'agentbounty.mcp-flow-check.v1', status: 'PASS', reconciliationOnly: true, jobId, runId,
      permissions, job, delivery, notifications: { ...notifications, events }, evidence: { verified: record.verified, modelCalls: record.modelCalls,
        settlement: record.settlement, balanceBefore: record.balanceBefore, balanceAfter: record.balanceAfter, transactions: record.transactions } };
    progress('Reconciled', result); return result;
  } finally { await evaluator?.close(); await provider.close(); }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const command = process.argv[2];
  if (command !== '--execute' && command !== '--inspect-existing') { console.error('Use --execute for serial local-chain writes or --inspect-existing JOB_ID RUN_ID for read-only reconciliation.'); process.exitCode = 2; }
  else (command === '--execute' ? runMcpFlow() : inspectExistingMcpFlow(process.argv[3] ?? '', process.argv[4] ?? '')).catch(error => { process.stderr.write(JSON.stringify({ status: 'FAIL', message: error instanceof Error ? error.message : 'MCP flow failed' }) + '\n'); process.exitCode = 1; });
}
