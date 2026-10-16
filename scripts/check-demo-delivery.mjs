#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, writeFile, lstat, mkdir, realpath } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve, join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localAccount } from '../plugin/dist/local/roles.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const evidenceRoot = await realpath(join(root, 'evidence'));
const evidence = resolve(root, process.env.AGENTBOUNTY_EVIDENCE_DIR || 'evidence/m2-20261010-demo');
const evidenceScope = relative(evidenceRoot, evidence);
if (!evidenceScope || evidenceScope.startsWith('..') || evidenceScope.startsWith('/')) {
  throw new Error('AGENTBOUNTY_EVIDENCE_DIR must stay inside this project\'s evidence/');
}
let existingParent = evidence;
for (;;) {
  try { await lstat(existingParent); break; }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    existingParent = dirname(existingParent);
  }
}
if (await realpath(existingParent) !== existingParent) throw new Error('Evidence destination must not contain symlinks');
await mkdir(evidence, { recursive: true });
if (await realpath(evidence) !== evidence) throw new Error('Evidence destination must not contain symlinks');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const baseline = '6bf174a1fc45564ddc39551cb9225dd8abba0b81';
const unchanged = ['contracts/src/AgenticJobEscrow.sol', 'contracts/src/SigilGateHook.sol',
  'contracts/test/AgenticJobEscrow.t.sol', 'contracts/test/SigilGateHook.t.sol',
  'frontend/package-lock.json', 'plugin/package-lock.json', 'relay/package-lock.json'];
const baselineChecks = [];
for (const path of unchanged) {
  const previous = execFileSync('git', ['show', `${baseline}:${path}`], { cwd: root, maxBuffer: 8 * 1024 * 1024 });
  const current = await readFile(join(root, path));
  if (!current.equals(previous)) throw new Error(`Frozen upstream file changed: ${path}`);
  baselineChecks.push({ path, sha256: sha256(current), result: 'PASS' });
}
// Public development keys are derived only in memory and never printed or saved.
const needles = ['client', 'provider', 'evaluator', 'treasury', 'deployer'].map(role =>
  Buffer.from(localAccount(role).getHdKey().privateKey).toString('hex'));
needles.push('test test test test test test test test test test test junk');
const hits = []; let files = 0; let bytes = 0;
async function scan(path) {
  const stat = await lstat(path);
  if (stat.isSymbolicLink()) throw new Error('Unexpected symlink in delivery scan');
  if (stat.isDirectory()) { for (const name of await readdir(path)) await scan(join(path, name)); return; }
  if (!stat.isFile()) return;
  files++; bytes += stat.size; let tail = '';
  for await (const chunk of createReadStream(path)) {
    const text = tail + chunk.toString('utf8').toLowerCase();
    if (needles.some(needle => text.includes(needle))) { hits.push(relative(root, path)); break; }
    tail = text.slice(-128);
  }
}
const scanPaths = ['frontend/.next/static', 'evidence/m1-20261010-chain', 'evidence/m2-20261010-demo', 'evidence/m3-20261010-agy', 'recovery', 'deployments', 'packages/shared/abi'];
if (process.env.AGENTBOUNTY_EVIDENCE_DIR === 'evidence/m4-20261011-prototype') scanPaths.push('evidence/m4-20261011-prototype');
for (const path of scanPaths) await scan(join(root, path));
const report = { schemaVersion: 'agentbounty.delivery-scan.v1', checkedAt: new Date().toISOString(),
  baselineChecks, secretScan: { paths: scanPaths, files, bytes, knownDevelopmentKeys: 5, mnemonicChecked: true, hits, result: hits.length === 0 ? 'PASS' : 'FAIL' },
  limitations: ['Only known public development private keys/mnemonic were scanned; this is not a general secret detector.',
    'Available frontend static assets, explicitly listed public evidence roots, recovery, deployment and ABI were checked; host credentials were never read.'] };
await writeFile(join(evidence, `delivery-check-${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ ok: hits.length === 0, baselineFiles: baselineChecks.length, scannedFiles: files, hits: hits.length }));
if (hits.length) process.exitCode = 1;
