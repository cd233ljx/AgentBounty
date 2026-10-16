import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseAgyStream, invokeAgy, generationEnvironment, buildRepairPrompt, digest, type AgyConfig } from './agy.js';

// These streams are explicitly unit fixtures, never retained as live model evidence.
const response = (value: unknown = { solution: 'def solve(value):\n    return value' }, usage: unknown = { input_tokens: 20, output_tokens: 10 }) => [
  { event: 'init', conversation_id: 'unit-fixture', init: { tools: ['view_file'], permission_mode: 'always-proceed' } },
  { event: 'step_update', step_update: { conversation_id: 'unit-fixture', step_type: 'agent_response', state: 'DONE' } },
  { event: 'result', result: { conversation_id: 'unit-fixture', status: 'SUCCESS', response: JSON.stringify(value), usage } },
].map(item => JSON.stringify(item)).join('\n') + '\n';

test('strict stream parsing binds final source and real usage without trusting advertised tools', () => {
  assert.deepEqual(parseAgyStream(response()), { solution: 'def solve(value):\n    return value', usage: { inputTokens: 20, outputTokens: 10 } });
  assert.equal(parseAgyStream(response(undefined, null)).usage, null);
  assert.deepEqual(parseAgyStream(response(undefined, { input_tokens: -1, output_tokens: 'unknown' })).usage, { inputTokens: null, outputTokens: null });
});
test('tool steps, incomplete/error results, extra keys, wrong conversation and duplicate results are rejected', () => {
  assert.throws(() => parseAgyStream(response().replace('"step_type":"agent_response"', '"step_type":"tool_call"')), /tool/);
  assert.throws(() => parseAgyStream(response().replace('"status":"SUCCESS"', '"status":"FAILURE"')), /successful/);
  assert.throws(() => parseAgyStream(response().split('\n').slice(0, 2).join('\n')), /successful/);
  assert.throws(() => parseAgyStream(response({ solution: 'print(1)', path: '/tmp/other.py' })), /only/);
  assert.throws(() => parseAgyStream(response({ solution: 'x\0y' })), /bounded/);
  assert.throws(() => parseAgyStream(response() + response()), /terminal/);
  assert.throws(() => parseAgyStream(response().replace('"result":{"conversation_id":"unit-fixture"', '"result":{"conversation_id":"different"')), /conversation/);
});
test('generation environment drops role/model secrets and project Wrangler configuration', () => {
  const env = generationEnvironment({ PATH: '/test', HOME: '/existing-home', XDG_CONFIG_HOME: '/project-wrangler',
    PROVIDER_KEY: 'unit-fake', EVALUATOR_KEY: 'unit-fake', OPENAI_API_KEY: 'unit-fake', MODEL_API_KEY: 'unit-fake', DOCKER_HOST: 'unit-fake' });
  assert.deepEqual(env, { PATH: '/test', HOME: '/existing-home' });
});
test('repair prompt contains only explicitly provided public inputs and names one allowed file', () => {
  const prompt = buildRepairPrompt('dedupe-stable-v1', 'initial', 'candidate', '{"cases":[]}', { summary: 'public feedback' });
  const payload = JSON.parse(prompt.slice(prompt.indexOf('{')));
  assert.equal(payload.allowedPath, 'src/solution.py');
  assert.equal(payload.initialSource, 'initial'); assert.equal(payload.currentSource, 'candidate');
  assert.deepEqual(payload.publicCases, { cases: [] });
  assert.deepEqual(payload.feedback, { summary: 'public feedback' });
  assert.throws(() => buildRepairPrompt('../private', '', '', '{}', null));
});

async function stub(source: string, callback: (config: AgyConfig, cwd: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'agentbounty-agy-unit-'));
  try {
    const executable = join(root, 'cli-fixture');
    await writeFile(executable, '#!/usr/bin/env node\n' + source, { mode: 0o700 });
    await callback({ executable, requestedModel: 'unit-fixture', binarySha256: digest(source) }, join(root, 'workspace'));
  } finally { await rm(root, { recursive: true, force: true }); }
}
test('actual child process capture enforces exit status, an empty workspace and no secret env', async () => {
  await stub(`process.stdout.write(${JSON.stringify(response())});`, async (config, cwd) => {
    const result = await invokeAgy(config, 'unit fixture request', cwd);
    assert.equal(result.exitCode, 0); assert.equal(result.error, null);
    assert.equal(parseAgyStream(result.stdout).solution, 'def solve(value):\n    return value');
    await writeFile(join(cwd, 'existing.txt'), 'fixture');
    await assert.rejects(invokeAgy(config, 'fixture', cwd), /fresh empty/);
  });
  await stub('process.exit(7);', async (config, cwd) => {
    const result = await invokeAgy(config, 'fixture', cwd);
    assert.equal(result.exitCode, 7); assert.throws(() => parseAgyStream(result.stdout));
  });
});
test('watchdog kills a stalled CLI and response-size limits stop runaway output', async () => {
  await stub('setInterval(() => {}, 1000);', async (config, cwd) => {
    const result = await invokeAgy(config, 'fixture', cwd, { timeoutMs: 100 });
    assert.equal(result.timedOut, true); assert.match(result.error!, /timed out/);
  });
  await stub('process.stdout.write("x".repeat(8192));setInterval(() => {}, 1000);', async (config, cwd) => {
    const result = await invokeAgy(config, 'fixture', cwd, { outputLimit: 1024 });
    assert.match(result.error!, /output limit/); assert.equal(result.stdout.length, 0);
  });
});
test('a tool event terminates the CLI while preserving the received evidence', async () => {
  await stub(`process.stdout.write(${JSON.stringify(response().replace('"step_type":"agent_response"', '"step_type":"run_command"'))});setInterval(() => {}, 1000);`, async (config, cwd) => {
    const result = await invokeAgy(config, 'fixture', cwd);
    assert.match(result.error!, /tools/); assert.match(result.stdout, /run_command/);
    assert.throws(() => parseAgyStream(result.stdout), /tool/);
  });
});
