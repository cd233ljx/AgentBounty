import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { runSchema, jsonBytes, type DemoRun } from './demo-schema.js';
import { listRunIds, loadRun, runDirectory } from './evaluate.js';
import { RUNS_ROOT, LIVE_RUNS_ROOT, fixtureDir, restoreLiveGenerationContext } from './scripted.js';
import { parseVerifyArgs, verifyLiveEvidence } from './verify-scripted.js';
import { buildRepairPrompt, parseAgyStream, repairFeedback } from './agy.js';
import { PROJECT_ROOT } from './manifest.js';

const timestamp = '2026-10-10T00:00:00.000Z';
const digest = (bytes: Buffer) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const exec = promisify(execFile);
function exampleRun(mode: 'scripted' | 'live', runId: string = randomUUID()): DemoRun {
  return runSchema.parse({
    schemaVersion: 'agentbounty.scripted-run.v1', runId, scope: null, templateId: 'dedupe-stable-v1',
    mode, modelCalls: 0, scenario: 'success', title: '测试证据', status: 'IN_PROGRESS', stage: 'Preparing',
    startedAt: timestamp, logs: [], artifacts: [], transactions: [], source: { initial: '', candidate: '' },
    publicTests: null, verification: null, balanceBefore: null, balanceAfter: null,
    balanceBeforeBlock: null, balanceAfterBlock: null, settlement: null,
    ...(mode === 'live' ? { model: { provider: 'agy-cli', label: 'agy / test-model', requestedModel: 'test-model',
      reportedModel: null, invocationSemantics: 'cli-generations', binarySha256: digest(Buffer.from('test-cli')), attempts: [] } } : {}),
  });
}

test('verification CLI accepts legacy targets and explicit modes while rejecting ambiguous arguments', () => {
  const runId = randomUUID();
  assert.deepEqual(parseVerifyArgs(['all']), { target: 'all' });
  assert.deepEqual(parseVerifyArgs([runId]), { target: runId });
  assert.deepEqual(parseVerifyArgs(['all', '--mode', 'live']), { target: 'all', mode: 'live' });
  assert.deepEqual(parseVerifyArgs([runId, '--mode', 'scripted']), { target: runId, mode: 'scripted' });
  for (const args of [[], ['../foreign'], ['all', '--mode'], ['all', '--mode', 'mixed'],
    ['all', '--other', 'live'], ['--mode', 'live', 'all'], [runId, '--mode', 'live', '--mode', 'scripted'], ['all', 'live']]) {
    assert.throws(() => parseVerifyArgs(args), /Usage:/, JSON.stringify(args));
  }
});

test('verification CLI rejects an explicit UUID mode mismatch before contacting chain or Kubo', async () => {
  const run = exampleRun('live'); const dir = join(LIVE_RUNS_ROOT, run.runId);
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'evidence.json'), jsonBytes(run));
    await assert.rejects(exec(process.execPath, [join(PROJECT_ROOT, 'plugin/dist/local/verify-scripted.js'),
      run.runId, '--mode', 'scripted'], { cwd: PROJECT_ROOT }), error => {
      const failure = error as Error & { code: number; stdout: string; stderr: string };
      assert.equal(failure.code, 1);
      assert.equal(failure.stdout, '');
      assert.match(failure.stderr, /Selected run mode is live; requested mode is scripted/);
      return true;
    });
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('controlled run loader finds both modes and rejects path traversal and duplicate identities', async () => {
  const scripted = exampleRun('scripted'); const live = exampleRun('live');
  const dirs = [join(RUNS_ROOT, scripted.runId), join(LIVE_RUNS_ROOT, live.runId), join(LIVE_RUNS_ROOT, scripted.runId)];
  try {
    for (const dir of dirs.slice(0, 2)) await mkdir(dir, { recursive: true });
    await writeFile(join(dirs[0], 'evidence.json'), jsonBytes(scripted));
    await writeFile(join(dirs[1], 'evidence.json'), jsonBytes(live));
    assert.equal((await loadRun(scripted.runId)).dir, dirs[0]);
    assert.equal((await loadRun(live.runId)).dir, dirs[1]);
    const listed = await listRunIds();
    assert(listed.includes(scripted.runId) && listed.includes(live.runId));
    assert.throws(() => runDirectory('../foreign-file'));
    assert.throws(() => runDirectory(scripted.runId, tmpdir()));
    await mkdir(dirs[2]);
    await writeFile(join(dirs[2], 'evidence.json'), jsonBytes({ ...exampleRun('live', scripted.runId) }));
    await assert.rejects(loadRun(scripted.runId), /multiple controlled roots/);
  } finally {
    for (const dir of dirs) await rm(dir, { recursive: true, force: true });
  }
});

test('controlled run loader rejects live claims under the scripted root and symlinked evidence', async () => {
  const live = exampleRun('live'); const dir = join(RUNS_ROOT, live.runId);
  try {
    await mkdir(dir, { recursive: true });
    const evidence = join(dir, 'evidence.json');
    await writeFile(evidence, jsonBytes(live));
    await assert.rejects(loadRun(live.runId), /mode differs/);
    await rm(evidence);
    await writeFile(join(dir, 'redirect.json'), jsonBytes(exampleRun('scripted', live.runId)));
    await symlink(join(dir, 'redirect.json'), evidence);
    await assert.rejects(loadRun(live.runId), /Unsafe run record/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('live evidence checks reject invented calls, changed request bytes and redirected response files', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'agentbounty-live-evidence-test-'));
  try {
    const run = exampleRun('live');
    const policy = Buffer.from('{}');
    await verifyLiveEvidence(dir, run, policy, 'test-image');
    await assert.rejects(verifyLiveEvidence(dir, { ...run, modelCalls: 1 }, policy, 'test-image'), /count\/provider mismatch/);
    await assert.rejects(verifyLiveEvidence(dir, { ...run, model: { ...run.model!, reportedModel: 'invented-model' } }, policy, 'test-image'),
      /unverified returned model/);
    const initial = await readFile(join(fixtureDir(run.templateId), 'src/solution.py'), 'utf8');
    const publicCases = await readFile(join(fixtureDir(run.templateId), 'public-cases.json'), 'utf8');
    const request = Buffer.from(buildRepairPrompt(run.templateId, initial, initial, publicCases, null));
    const base = 'provider/attempts/1';
    await mkdir(join(dir, base), { recursive: true });
    await writeFile(join(dir, base, 'request.txt'), request);
    run.modelCalls = 1;
    run.model!.attempts.push({ attempt: 1, startedAt: timestamp, finishedAt: null, status: 'running',
      requestPath: `${base}/request.txt`, responsePath: `${base}/response.ndjson`, requestHash: digest(request), responseHash: null,
      candidatePath: null, candidateHash: null, publicReportPath: null, publicVerdict: null, usage: null });
    await verifyLiveEvidence(dir, run, policy, 'test-image');
    await writeFile(join(dir, base, 'request.txt'), Buffer.from('tampered task'));
    await assert.rejects(verifyLiveEvidence(dir, run, policy, 'test-image'), /request bytes\/hash mismatch/);
    run.model!.attempts[0].requestHash = digest(Buffer.from('tampered task'));
    await assert.rejects(verifyLiveEvidence(dir, run, policy, 'test-image'), /frozen public task/);
    await writeFile(join(dir, base, 'request.txt'), request);
    run.model!.attempts[0].requestHash = digest(request);
    const response = Buffer.from('partial generation');
    await writeFile(join(dir, 'external-response.ndjson'), response);
    await symlink(join(dir, 'external-response.ndjson'), join(dir, base, 'response.ndjson'));
    run.model!.attempts[0].responseHash = digest(response);
    await assert.rejects(verifyLiveEvidence(dir, run, policy, 'test-image'), /Unsafe execution evidence file/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('live candidate and final execution remain bound to the parsed CLI response', async () => {
  // These unit-test records only exercise evidence binding; they are never
  // published as a real model call, container execution or chain transaction.
  const dir = await mkdtemp(join(tmpdir(), 'agentbounty-live-binding-test-'));
  try {
    const run = exampleRun('live'); const fixture = fixtureDir(run.templateId);
    const initial = await readFile(join(fixture, 'src/solution.py'), 'utf8');
    const casesBytes = await readFile(join(fixture, 'public-cases.json'));
    const policyBytes = await readFile(join(fixture, 'policy.json'));
    const policy = JSON.parse(policyBytes.toString('utf8')) as { imageDigest: string };
    const candidate = await readFile(join(fixture, 'reference.py'));
    const responseText = JSON.stringify({ solution: candidate.toString('utf8') });
    const response = Buffer.from([
      { event: 'init', conversation_id: 'unit-test', init: { cwd: '/test', tools: [] } },
      { event: 'step_update', step_update: { conversation_id: 'unit-test', step_index: 0, state: 'DONE', step_type: 'user_input' } },
      { event: 'step_update', step_update: { conversation_id: 'unit-test', step_index: 1, state: 'DONE', step_type: 'agent_response', text_delta: responseText } },
      { event: 'result', result: { conversation_id: 'unit-test', status: 'SUCCESS', response: responseText,
        num_turns: 1, usage: { input_tokens: 2, output_tokens: 3 } } },
    ].map(event => JSON.stringify(event)).join('\n') + '\n');
    const parsed = parseAgyStream(response.toString('utf8'));
    const request = Buffer.from(buildRepairPrompt(run.templateId, initial, initial, casesBytes.toString('utf8'), null));
    const bundle = JSON.parse(casesBytes.toString('utf8')) as { cases: { caseId: string; expected: unknown }[] };
    const execution = jsonBytes({ schemaVersion: 'agentbounty.executor-report.v1', verifierVersion: 'agentbounty.executor.v1',
      templateId: run.templateId, suite: 'public', hashAlgorithm: 'sha256', verdict: 'pass', imageDigest: policy.imageDigest,
      policyHash: digest(policyBytes), candidateHash: digest(candidate),
      summary: { total: bundle.cases.length, passed: bundle.cases.length, failed: 0, timedOut: 0, infrastructureErrors: 0 },
      cases: bundle.cases.map(testCase => ({ caseId: testCase.caseId, result: 'pass', durationMs: 1,
        expectedOutputHash: digest(Buffer.from(JSON.stringify(testCase.expected))),
        observedOutputHash: digest(Buffer.from(JSON.stringify(testCase.expected))), observedOutput: testCase.expected })),
      startedAt: timestamp, finishedAt: timestamp });
    const base = 'provider/attempts/1';
    await mkdir(join(dir, base), { recursive: true });
    await mkdir(join(dir, 'provider/src'), { recursive: true });
    await writeFile(join(dir, base, 'request.txt'), request);
    await writeFile(join(dir, base, 'response.ndjson'), response);
    await writeFile(join(dir, base, 'invocation.json'), jsonBytes({ exitCode: 0, timedOut: false, error: null,
      stderrBytes: 0, stdoutBytes: response.byteLength }));
    await writeFile(join(dir, base, 'solution.py'), candidate);
    await writeFile(join(dir, base, 'public-execution.json'), execution);
    await writeFile(join(dir, 'provider/src/solution.py'), candidate);
    await writeFile(join(dir, 'public-execution.json'), execution);
    run.modelCalls = 1;
    run.model!.attempts.push({ attempt: 1, startedAt: timestamp, finishedAt: timestamp, status: 'pass',
      requestPath: `${base}/request.txt`, responsePath: `${base}/response.ndjson`, requestHash: digest(request), responseHash: digest(response),
      candidatePath: `${base}/solution.py`, candidateHash: digest(candidate),
      publicReportPath: `${base}/public-execution.json`, publicVerdict: 'pass', usage: parsed.usage });
    await verifyLiveEvidence(dir, run, policyBytes, policy.imageDigest, candidate);
    // Simulate a crash after persisting the passing attempt but before copying
    // the top-level files: resume must reuse the validated attempt, not call a
    // fourth generation at the round limit.
    await rm(join(dir, 'provider/src/solution.py'));
    await rm(join(dir, 'public-execution.json'));
    const resumed = await restoreLiveGenerationContext(dir, run, Buffer.from(initial));
    assert(resumed.completed);
    assert(resumed.completed.candidate.equals(candidate));
    assert.deepEqual(resumed.feedback, repairFeedback(JSON.parse(execution.toString('utf8'))));
    assert.equal(run.modelCalls, 1);
    const limitDir = join(dir, 'round-limit'); const atLimit = structuredClone(run);
    atLimit.model!.attempts = []; atLimit.modelCalls = 3;
    for (const round of [1, 2, 3]) {
      const prefix = `provider/attempts/${round}`; await mkdir(join(limitDir, prefix), { recursive: true });
      await writeFile(join(limitDir, prefix, 'request.txt'), request);
      if (round < 3) atLimit.model!.attempts.push({ attempt: round, startedAt: timestamp, finishedAt: timestamp, status: 'model_error',
        requestPath: `${prefix}/request.txt`, responsePath: `${prefix}/response.ndjson`, requestHash: digest(request), responseHash: null,
        candidatePath: null, candidateHash: null, publicReportPath: null, publicVerdict: null, usage: null });
      else {
        for (const file of ['response.ndjson', 'invocation.json', 'solution.py', 'public-execution.json'])
          await writeFile(join(limitDir, prefix, file), await readFile(join(dir, base, file)));
        atLimit.model!.attempts.push({ ...run.model!.attempts[0], attempt: 3, requestPath: `${prefix}/request.txt`, responsePath: `${prefix}/response.ndjson`,
          candidatePath: `${prefix}/solution.py`, publicReportPath: `${prefix}/public-execution.json` });
      }
    }
    const resumedAtLimit = await restoreLiveGenerationContext(limitDir, atLimit, Buffer.from(initial));
    assert(resumedAtLimit.completed?.candidate.equals(candidate));
    assert.equal(atLimit.modelCalls, 3, 'passing third attempt must never start a fourth generation');
    // A transport-only failed attempt preserves the previous candidate and
    // public context. These records are unit fixtures, never measured calls.
    const publicFailure = JSON.parse(execution.toString('utf8'));
    publicFailure.verdict = 'fail'; publicFailure.summary.passed--; publicFailure.summary.failed++;
    publicFailure.cases[0] = { ...publicFailure.cases[0], result: 'mismatch', observedOutput: null, observedOutputHash: digest(Buffer.from('null')) };
    await writeFile(join(dir, base, 'public-execution.json'), jsonBytes(publicFailure));
    run.model!.attempts[0].status = 'fail'; run.model!.attempts[0].publicVerdict = 'fail';
    const failedContext = await restoreLiveGenerationContext(dir, run, Buffer.from(initial));
    const failedBase = 'provider/attempts/2';
    await mkdir(join(dir, failedBase), { recursive: true });
    const failedRequest = Buffer.from(buildRepairPrompt(run.templateId, initial, candidate.toString('utf8'), casesBytes.toString('utf8'), failedContext.feedback));
    await writeFile(join(dir, failedBase, 'request.txt'), failedRequest);
    run.model!.attempts.push({ attempt: 2, startedAt: timestamp, finishedAt: timestamp, status: 'model_error',
      requestPath: `${failedBase}/request.txt`, responsePath: `${failedBase}/response.ndjson`, requestHash: digest(failedRequest), responseHash: null,
      candidatePath: null, candidateHash: null, publicReportPath: null, publicVerdict: null, usage: null });
    run.modelCalls = 2;
    const afterTransportError = await restoreLiveGenerationContext(dir, run, Buffer.from(initial));
    assert.equal(afterTransportError.currentSource, candidate.toString('utf8'));
    assert.deepEqual(afterTransportError.feedback, failedContext.feedback);
    assert.equal(afterTransportError.completed, null);
    run.model!.attempts.pop(); run.modelCalls = 1;
    run.model!.attempts[0].status = 'pass'; run.model!.attempts[0].publicVerdict = 'pass';
    await writeFile(join(dir, base, 'public-execution.json'), execution);
    await writeFile(join(dir, 'provider/src/solution.py'), candidate);
    await writeFile(join(dir, 'public-execution.json'), execution);
    await writeFile(join(dir, base, 'invocation.json'), jsonBytes({ exitCode: 0, timedOut: true, error: 'generation timeout',
      stderrBytes: 0, stdoutBytes: response.byteLength }));
    await assert.rejects(verifyLiveEvidence(dir, run, policyBytes, policy.imageDigest, candidate), /CLI process outcome/);
    await writeFile(join(dir, base, 'invocation.json'), jsonBytes({ exitCode: 0, timedOut: false, error: null,
      stderrBytes: 0, stdoutBytes: response.byteLength }));
    const replaced = Buffer.from('def solve(payload):\n    return []\n');
    await writeFile(join(dir, base, 'solution.py'), replaced);
    run.model!.attempts[0].candidateHash = digest(replaced);
    await assert.rejects(verifyLiveEvidence(dir, run, policyBytes, policy.imageDigest, replaced), /differs from agy response/);
    await writeFile(join(dir, base, 'solution.py'), candidate);
    run.model!.attempts[0].candidateHash = digest(candidate);
    await writeFile(join(dir, 'provider/src/solution.py'), replaced);
    await assert.rejects(verifyLiveEvidence(dir, run, policyBytes, policy.imageDigest, candidate), /Final live candidate/);
    await writeFile(join(dir, 'provider/src/solution.py'), candidate);
    await writeFile(join(dir, 'public-execution.json'), Buffer.from('{}'));
    await assert.rejects(verifyLiveEvidence(dir, run, policyBytes, policy.imageDigest, candidate), /Final public record/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
