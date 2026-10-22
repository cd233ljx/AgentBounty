import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { PROJECT_ROOT } from '../manifest.js';
import { toolNamesForRole } from './mcp.js';
import type { PrototypeRole } from './types.js';

const required = ['get_wallet_info', 'create_job', 'set_provider', 'set_budget', 'fund_job', 'get_job', 'list_jobs',
  'submit_work', 'complete_job', 'reject_job', 'claim_refund', 'read_deliverable', 'get_notifications', 'prepare_interactive_task', 'submit_interactive_work'];
test('role tool union covers required tools and interactive tools without exposing evaluator decisions to Provider', () => {
  const union = new Set((['client', 'provider', 'evaluator', 'treasury'] as const).flatMap(toolNamesForRole));
  assert.deepEqual([...union].sort(), required.sort());
  assert(!toolNamesForRole('provider').includes('complete_job')); assert(!toolNamesForRole('provider').includes('reject_job'));
  assert(toolNamesForRole('evaluator').includes('complete_job')); assert(!toolNamesForRole('evaluator').includes('create_job'));
});
test('real SDK stdio initialization, tool enumeration, read-only call and role denial', {
  skip: process.env.RUN_PROTOTYPE_MCP_READONLY !== '1', timeout: 60000,
}, async () => {
  const union = new Set<string>();
  for (const role of ['client', 'provider', 'evaluator', 'treasury'] as PrototypeRole[]) {
    const transport = new StdioClientTransport({ command: process.execPath,
      args: [join(PROJECT_ROOT, 'plugin/dist/local/prototype/mcp.js'), '--role', role], cwd: PROJECT_ROOT, stderr: 'pipe',
      env: { PATH: process.env.PATH ?? '', APP_PROFILE: 'course-local-scripted', RPC_URL: 'http://127.0.0.1:8545' } });
    let stderr = ''; transport.stderr?.on('data', chunk => { stderr += String(chunk); });
    const client = new Client({ name: 'agentbounty-readonly-check', version: '1.0.0' });
    try {
      await client.connect(transport, { timeout: 15000 });
      const listed = await client.listTools({}, { timeout: 15000 });
      const actual = listed.tools.map(tool => tool.name); actual.forEach(name => union.add(name));
      assert.deepEqual(actual.sort(), toolNamesForRole(role).sort());
      assert(listed.tools.every(tool => tool.inputSchema.type === 'object'));
      const info = await client.callTool({ name: 'get_wallet_info', arguments: {} }, undefined, { timeout: 15000 });
      assert.equal(info.isError, undefined); assert(Array.isArray(info.content));
      const text = (info.content as { type: string; text?: string }[]).find(item => item.type === 'text'); assert(typeof text?.text === 'string');
      const data = JSON.parse(text.text); assert.equal(data.role, role); assert.equal(data.chainId, 31337); assert.equal(data.tokenSymbol, 'BOUNTY');
      assert(!JSON.stringify(data).match(/privateKey|mnemonic|rawTransaction/));
      const forbidden = role === 'client' ? 'submit_work' : role === 'provider' ? 'complete_job' : 'create_job';
      let denied = false;
      try { const response = await client.callTool({ name: forbidden, arguments: {} }, undefined, { timeout: 15000 }); denied = response.isError === true; }
      catch { denied = true; }
      assert(denied, role + ' must reject ' + forbidden);
      assert.match(stderr, new RegExp('local ' + role + ' MCP running on stdio'));
    } finally { await client.close(); }
  }
  assert.deepEqual([...union].sort(), required.sort());
});
