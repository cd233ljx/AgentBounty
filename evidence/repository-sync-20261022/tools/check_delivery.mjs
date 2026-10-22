// Inspect only repository delivery candidates and this revision's public build.
import { execFileSync } from 'node:child_process';
import { lstat, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localAccount } from '../../../plugin/dist/local/roles.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const output = join(root, 'evidence/repository-sync-20261022');
const git = args => execFileSync('git', args, { cwd: root });
const baseline = '6bf174a1fc45564ddc39551cb9225dd8abba0b81';
const frozen = ['contracts/src/AgenticJobEscrow.sol', 'contracts/src/SigilGateHook.sol',
  'contracts/test/AgenticJobEscrow.t.sol', 'contracts/test/SigilGateHook.t.sol',
  'frontend/package-lock.json', 'plugin/package-lock.json', 'relay/package-lock.json'];
const issues = [];
for (const path of frozen) {
  if (!(await readFile(join(root, path))).equals(git(['show', `${baseline}:${path}`]))) issues.push({ path, kind: 'changed-upstream-baseline' });
}
const originalSpecUnchanged = (await readFile(join(root, 'docs/SPEC.md'))).equals(await readFile(join(root, 'docs/spec-bundle/AgentBounty_SPEC_v1.0.md')));
if (!originalSpecUnchanged) issues.push({ path: 'docs/SPEC.md', kind: 'changed-original-spec' });

// Derive only the public Anvil test keys in memory; never print or save them.
const needles = ['client', 'provider', 'evaluator', 'treasury', 'deployer'].map(role =>
  Buffer.from(localAccount(role).getHdKey().privateKey).toString('hex'));
needles.push(Array(11).fill('test').concat('junk').join(' '));
const tokenPatterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[A-Za-z0-9+/=\\\s]{40,}-----END (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /\bsk-(?:proj-|ant-api\d+-)?[A-Za-z0-9_-]{32,}/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bgithub_pat_[A-Za-z0-9_]{40,}/,
  /["']privateKey["']\s*:\s*["'](?:0x)?[a-fA-F0-9]{64}["']/,
];
const paths = new Set([
  ...git(['diff', 'HEAD', '--name-only', '-z']).toString().split('\0'),
  ...git(['ls-files', '--others', '--exclude-standard', '-z']).toString().split('\0'),
].filter(Boolean));
async function addPublicBuild(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await addPublicBuild(path); else paths.add(relative(root, path));
  }
}
await addPublicBuild(join(root, 'frontend/.next-demo/static'));
let bytes = 0;
for (const path of [...paths].sort()) {
  const full = join(root, path);
  const stat = await lstat(full);
  if (!stat.isFile() || stat.isSymbolicLink()) { issues.push({ path, kind: 'unexpected-file-type' }); continue; }
  if (/(?:^|\/)(?:\.env(?!\.example$)(?:\..*)?|auth\.json|credentials\.json|[^/]+\.(?:pem|key))$/.test(path)) issues.push({ path, kind: 'private-file-name' });
  const data = await readFile(full);
  bytes += data.length;
  const text = data.toString('utf8');
  if (needles.some(needle => text.toLowerCase().includes(needle)) || tokenPatterns.some(pattern => pattern.test(text))) issues.push({ path, kind: 'possible-secret' });
}
const report = {
  checkedAt: new Date().toISOString(), status: issues.length ? 'FAIL' : 'PASS',
  baselineCommit: baseline, unchangedUpstreamFiles: frozen, originalSpecUnchanged,
  scannedFiles: paths.size, scannedBytes: bytes, build: 'frontend/.next-demo/static', issues,
  limitations: ['Targeted known-development-key and token-pattern scan of pending repository files and public build; binary containers are not unpacked. This does not complete original AC-26.',
    'No host authentication files, credential stores or ignored private runtime directories were accessed.'],
};
await writeFile(join(output, 'delivery-scan.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ status: report.status, scannedFiles: paths.size, scannedBytes: bytes, baselineFiles: frozen.length, issues: issues.length }));
if (issues.length) process.exitCode = 1;
