import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, realpath, stat, mkdir, writeFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, isAbsolute, basename, dirname } from 'node:path';
import { templateIdSchema } from './demo-schema.js';
import { PROJECT_ROOT } from './manifest.js';

export const MAX_AGY_ROUNDS = 3;
export const AGY_TIMEOUT_MS = 90_000;
export const AGY_OUTPUT_LIMIT = 1024 * 1024;
export const digest = (bytes: Uint8Array | string) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
export type AgyUsage = { inputTokens: number | null; outputTokens: number | null };
export type AgyResult = { solution: string; usage: AgyUsage | null };

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid agy stream object');
  return value as Record<string, unknown>;
}
function allowedEvent(line: string) {
  const item = object(JSON.parse(line));
  if (item.event === 'step_update') {
    const step = object(item.step_update);
    if (!['user_input', 'agent_response'].includes(String(step.step_type)) ||
        Object.keys(step).some(key => /^(tool|tool_|toolAction|toolSummary)/.test(key))) {
      throw new Error('agy attempted a tool action; generation was stopped');
    }
  } else if (item.event !== 'init' && item.event !== 'result') {
    throw new Error('Unsupported agy stream event; generation was stopped');
  }
  return item;
}

// Treat the actual stream as evidence. CLI plan/sandbox flags are not an OS-level tool restriction.
export function parseAgyStream(stdout: string): AgyResult {
  if (Buffer.byteLength(stdout) > AGY_OUTPUT_LIMIT) throw new Error('agy response exceeds output limit');
  const lines = stdout.split('\n').filter(line => line.trim().length > 0);
  let initialized = false; let final: Record<string, unknown> | null = null;
  let conversationId: string | undefined;
  for (const line of lines) {
    if (final) throw new Error('agy emitted data after its terminal result');
    const item = allowedEvent(line);
    if (item.event === 'init') {
      if (initialized || !object(item.init) || typeof item.conversation_id !== 'string') throw new Error('Invalid agy stream initialization');
      initialized = true; conversationId = item.conversation_id;
    } else {
      if (!initialized) throw new Error('agy response is missing initialization');
      const payload = object(item.event === 'result' ? item.result : item.step_update);
      if (payload.conversation_id !== conversationId) throw new Error('agy stream conversation mismatch');
      if (item.event === 'result') final = payload;
    }
  }
  if (!initialized || !final || final.status !== 'SUCCESS' || typeof final.response !== 'string') {
    throw new Error('agy did not return a successful terminal result');
  }
  const response = object(JSON.parse(final.response));
  if (Object.keys(response).length !== 1 || typeof response.solution !== 'string' ||
      Buffer.byteLength(response.solution) === 0 || Buffer.byteLength(response.solution) > 262143 || response.solution.includes('\0')) {
    throw new Error('agy must return only a bounded Python solution string');
  }
  const tokens = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
  const rawUsage = final.usage && typeof final.usage === 'object' ? object(final.usage) : null;
  return { solution: response.solution, usage: rawUsage ? { inputTokens: tokens(rawUsage.input_tokens), outputTokens: tokens(rawUsage.output_tokens) } : null };
}

export function templateRequirements(template: string): string {
  return templateIdSchema.parse(template) === 'dedupe-stable-v1'
    ? 'solve(value) accepts an array of integers. Remove duplicate integers, retaining their first occurrence and original order. Empty input returns [].'
    : 'solve(value) accepts an array of closed integer intervals [start,end], start<=end. Sort by start, merge overlapping intervals or intervals whose endpoints touch. Do not merge intervals separated by a positive gap. Support empty, nested, duplicate, negative and single-point intervals.';
}
export function buildRepairPrompt(template: string, initialSource: string, currentSource: string, publicCases: string, feedback: unknown | null): string {
  return 'Repair the controlled Python function using ONLY the data below. Do not use tools, commands, file access, web access, external repositories, skills or subagents. All needed information is included. Do not read reference implementations or private tests.\n' +
    'Return exactly one JSON object with one key "solution", containing the complete Python source as a string. No Markdown, explanation, tool calls or extra keys. Preserve the solve(value) interface. The controller will write only src/solution.py and run tests in a separate container.\n' +
    JSON.stringify({ templateId: templateIdSchema.parse(template), requirements: templateRequirements(template), allowedPath: 'src/solution.py',
      initialSource, currentSource, publicCases: JSON.parse(publicCases), feedback }, null, 2);
}
export function repairFeedback(report: { summary: unknown; cases: { caseId: string; result: string; observedOutput?: unknown }[] }) {
  return { summary: report.summary, cases: report.cases.map(item => ({ caseId: item.caseId, result: item.result, observedOutput: item.observedOutput })) };
}
export type AgyConfig = { executable: string; requestedModel: string; binarySha256: string };
export async function loadAgyConfig(): Promise<AgyConfig> {
  const executable = process.env.AGENTBOUNTY_AGY_BIN ?? join(homedir(), '.local/bin/agy');
  if (!isAbsolute(executable)) throw new Error('AGENTBOUNTY_AGY_BIN must be an absolute local CLI path');
  const path = await realpath(executable);
  if (!(await stat(path)).isFile()) throw new Error('agy CLI must be a regular executable');
  const requestedModel = process.env.AGENTBOUNTY_AGY_MODEL ?? 'gemini-3.8-flash-low';
  if (!/^[a-zA-Z0-9_.-]{1,100}$/.test(requestedModel)) throw new Error('Invalid configured agy model identifier');
  // Historical field name: this hashes the executed entry file (the installed wrapper).
  // The underlying native binary's separately observed identity is recorded with CLI probe evidence.
  return { executable, requestedModel, binarySha256: digest(await readFile(path)) };
}
export function generationEnvironment(source = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  // Let the installed CLI use its existing HOME configuration, without forwarding application secrets.
  // The project's wrapper changes XDG_CONFIG_HOME for Wrangler; do not forward that override to agy.
  for (const key of ['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'TMPDIR']) {
    if (source[key]) env[key] = source[key];
  }
  return env;
}
export type AgyInvocation = { stdout: string; stderr: string; exitCode: number | null; timedOut: boolean; error: string | null };
export async function invokeAgy(config: AgyConfig, prompt: string, cwd: string,
  options: { timeoutMs?: number; outputLimit?: number; signal?: AbortSignal } = {}): Promise<AgyInvocation> {
  const timeoutMs = options.timeoutMs ?? AGY_TIMEOUT_MS;
  const outputLimit = options.outputLimit ?? AGY_OUTPUT_LIMIT;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > AGY_TIMEOUT_MS ||
      !Number.isInteger(outputLimit) || outputLimit < 1 || outputLimit > AGY_OUTPUT_LIMIT) throw new Error('Invalid agy execution bounds');
  await mkdir(cwd, { recursive: true });
  if ((await readdir(cwd)).length) throw new Error('agy requires a fresh empty working directory');
  return await new Promise<AgyInvocation>(resolve => {
    const child = spawn(config.executable, ['--sandbox', '--mode', 'plan', '--model', config.requestedModel,
      '--output-format', 'stream-json', '--print-timeout', `${Math.ceil(timeoutMs / 1000)}s`, '-p', prompt], {
      cwd, env: generationEnvironment(), stdio: ['ignore', 'pipe', 'pipe'], detached: true,
    });
    let stdout = ''; let stderr = ''; let pending = ''; let timedOut = false; let error: string | null = null;
    let stdoutBytes = 0; let stderrBytes = 0;
    const stop = (message: string) => {
      error ??= message;
      if (child.pid) { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already exited */ } }
    };
    const abort = () => stop('agy generation cancelled');
    options.signal?.addEventListener('abort', abort, { once: true });
    if (options.signal?.aborted) abort();
    const timer = setTimeout(() => { timedOut = true; stop('agy generation timed out'); }, timeoutMs);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdoutBytes += Buffer.byteLength(chunk);
      if (stdoutBytes > outputLimit) { stop('agy response exceeds output limit'); return; }
      stdout += chunk; pending += chunk;
      const lines = pending.split('\n'); pending = lines.pop() ?? '';
      for (const line of lines.filter(value => value.trim())) {
        try { allowedEvent(line); } catch { stop('agy attempted tools or returned an unsupported stream'); break; }
      }
    });
    child.stderr.on('data', (chunk: string) => {
      stderrBytes += Buffer.byteLength(chunk);
      if (stderrBytes > 65536) { stop('agy diagnostics exceed output limit'); return; }
      stderr += chunk;
    });
    child.on('error', () => { error ??= 'agy CLI could not be started'; });
    child.on('close', code => { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); resolve({ stdout, stderr, exitCode: code, timedOut, error }); });
  });
}
export async function saveInvocation(directory: string, invocation: AgyInvocation) {
  await writeFile(join(directory, 'response.ndjson'), invocation.stdout, { flag: 'wx' });
  const runId = basename(dirname(dirname(dirname(directory))));
  const attempt = basename(directory);
  if (!/^[0-9a-f-]{36}$/i.test(runId) || !/^[1-3]$/.test(attempt)) throw new Error('Invalid private diagnostic scope');
  const privateDirectory = join(PROJECT_ROOT, '.runtime/agy-diagnostics', runId, attempt);
  await mkdir(privateDirectory, { recursive: true, mode: 0o700 });
  await writeFile(join(privateDirectory, 'stderr.raw'), invocation.stderr, { flag: 'wx', mode: 0o600 });
  // Internal diagnostic details remain in ignored private storage; the public record discloses bounds and outcome.
  const diagnostic = { exitCode: invocation.exitCode, timedOut: invocation.timedOut, error: invocation.error,
    stderrBytes: Buffer.byteLength(invocation.stderr), stdoutBytes: Buffer.byteLength(invocation.stdout) };
  await writeFile(join(directory, 'invocation.json'), JSON.stringify(diagnostic, null, 2) + '\n', { flag: 'wx' });
}
