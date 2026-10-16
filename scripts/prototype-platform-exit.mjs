#!/usr/bin/env node
// Stop only explicitly supplied, verified project Web/Relay processes; retain infrastructure.
import { spawn } from 'node:child_process';
import { readFile, readlink, mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
import { getRun } from '../plugin/dist/local/prototype/runtime.js';
import { verifyScriptedRun } from '../plugin/dist/local/verify-scripted.js';
import { LocalWalletAdapter } from '../plugin/dist/local/wallet.js';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const relayPid = Number(args[args.indexOf('--relay-pid') + 1]);
const webPid = Number(args[args.indexOf('--web-pid') + 1]);
assert(args.length === 4 && args.includes('--relay-pid') && args.includes('--web-pid') &&
  Number.isSafeInteger(relayPid) && relayPid > 1 && Number.isSafeInteger(webPid) && webPid > 1);
async function identity(pid, kind) {
  const argv = (await readFile(`/proc/${pid}/cmdline`, 'utf8')).split('\0').filter(Boolean);
  const cwd = await readlink(`/proc/${pid}/cwd`);
  assert(kind === 'relay' ? cwd === root && argv.some(item => item.endsWith('plugin/dist/local/prototype/server.js'))
    : cwd === join(root, 'frontend') && argv.join(' ').includes('next-server'), 'Refuse to stop an unrelated process');
  return { pid, kind, cwd, argv };
}
const components = [await identity(relayPid, 'relay'), await identity(webPid, 'web')];
const out = join(root, 'evidence/m4-20261011-prototype/platform-exit', new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(out, { recursive: true });
const summary = { startedAt: new Date().toISOString(), status: 'RUNNING', stopped: components,
  retained: ['Anvil RPC 127.0.0.1:8545', 'Kubo 127.0.0.1:5001', 'fixed local role signers',
    'independent CLI Provider/Evaluator', 'trusted executor and temporary candidate containers'], modelInvoked: false };
const wallet = await LocalWalletAdapter.fromManifest({ role: 'client' });
const before = await wallet.balances();
let stdout = '', stderr = '', resolveMarker, rejectMarker;
const markerPromise = new Promise((ok, bad) => { resolveMarker = ok; rejectMarker = bad; });
const child = spawn(process.execPath, [join(root, 'plugin/dist/local/prototype/runtime.js'), 'run-new', 'dedupe-stable-v1', 'success', 'scripted'],
  { cwd: root, detached: true, env: { ...process.env, AGENTBOUNTY_PROTO_PAUSE_AFTER_BROADCAST: 'submit' }, stdio: ['ignore', 'pipe', 'pipe'] });
const timer = setTimeout(() => { rejectMarker(new Error('Submit interruption timeout')); process.kill(-child.pid, 'SIGKILL'); }, 180000);
child.stdout.on('data', bytes => {
  stdout += bytes;
  for (const line of stdout.split('\n')) {
    try { const item = JSON.parse(line); if (item.interruptionPoint === 'submit') resolveMarker(item); } catch {}
  }
});
child.stderr.on('data', bytes => { stderr += bytes; });
const killed = new Promise(ok => child.once('close', (code, signal) => ok({ code, signal })));
try {
  const marker = await markerPromise; clearTimeout(timer);
  process.kill(-child.pid, 'SIGKILL'); assert.equal((await killed).signal, 'SIGKILL');
  await writeFile(join(out, 'before-exit.stdout.log'), stdout); await writeFile(join(out, 'before-exit.stderr.log'), stderr);
  summary.runId = marker.runId; summary.originalSubmitHash = marker.hash;
  for (const item of components) process.kill(item.pid, 'SIGTERM');
  async function available(port) {
    try { await fetch(`http://127.0.0.1:${port}`, { signal: AbortSignal.timeout(800) }); return true; } catch { return false; }
  }
  for (let n = 0; n < 30 && (await available(3000) || await available(8787)); n++) await new Promise(ok => setTimeout(ok, 100));
  summary.webReachable = await available(3000); summary.relayReachable = await available(8787);
  assert(!summary.webReachable && !summary.relayReachable, 'Both actual platform listeners must stop');
  const jobId = JSON.parse(await readFile(join(root, 'evidence/m4-20261011-prototype/runtime', marker.runId, 'evidence.json'))).scope.jobId;
  summary.jobId = jobId; summary.statusAtExit = (await wallet.getJob(BigInt(jobId))).status;
  assert.equal(summary.statusAtExit, 2, 'Task must be Submitted at platform exit');
  const kubo = await fetch('http://127.0.0.1:5001/api/v0/id', { method: 'POST', signal: AbortSignal.timeout(5000) });
  assert(kubo.ok); summary.kuboReachable = true; summary.rpcBlockAtExit = String(await wallet.publicClient.getBlockNumber());
  const start = Date.now();
  const env = { ...process.env }; delete env.AGENTBOUNTY_PROTO_PAUSE_AFTER_BROADCAST;
  const resumed = spawn(process.execPath, [join(root, 'plugin/dist/local/prototype/runtime.js'), 'resume', marker.runId],
    { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let recoveredOut = '', recoveredError = '';
  resumed.stdout.on('data', bytes => { recoveredOut += bytes; }); resumed.stderr.on('data', bytes => { recoveredError += bytes; });
  const exit = await new Promise(ok => resumed.once('close', ok));
  await writeFile(join(out, 'independent-cli.stdout.log'), recoveredOut); await writeFile(join(out, 'independent-cli.stderr.log'), recoveredError);
  summary.cliExitCode = exit; summary.recoverySeconds = (Date.now() - start) / 1000; assert.equal(exit, 0);
  const run = await getRun(marker.runId, { publicView: true }); await verifyScriptedRun(marker.runId);
  assert.equal(run.stage, 'Completed'); assert.equal(run.verified, true);
  assert.equal(run.transactions.find(item => item.command === 'submit').hash, marker.hash);
  assert.equal(run.transactions.length, 6); assert.equal(new Set(run.transactions.map(item => item.hash)).size, 6);
  const after = await wallet.balances();
  summary.balanceBefore = before; summary.balanceAfter = after;
  for (const [role, expected] of Object.entries({ client: -100000000n, provider: 90000000n, evaluator: 5000000n, treasury: 5000000n, escrow: 0n }))
    assert.equal(BigInt(after[role]) - BigInt(before[role]), expected);
  summary.finalStage = run.stage; summary.transactions = run.transactions; summary.verified = true; summary.status = 'PASS';
} catch (error) { summary.status = 'FAIL'; summary.error = error.message; process.exitCode = 1; }
finally {
  clearTimeout(timer); summary.finishedAt = new Date().toISOString();
  await writeFile(join(out, 'summary.json'), JSON.stringify(summary, (_, value) => typeof value === 'bigint' ? String(value) : value, 2) + '\n');
  console.log(JSON.stringify({ status: summary.status, jobId: summary.jobId, runId: summary.runId, output: out, error: summary.error }));
}
