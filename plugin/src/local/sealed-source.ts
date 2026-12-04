import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { keccak256 } from 'viem';
import { PROJECT_ROOT } from './manifest.js';

export const SEALED_SOURCE = 'application/vnd.agentbounty.source.aes-256-gcm';
const vault = join(PROJECT_ROOT, '.runtime', 'source-keys');
function folder(root: string, runId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(runId)) throw new Error('Invalid run ID');
  return join(root, runId);
}
export async function sealSource(runId: string, source: Buffer, root = vault) {
  const key = randomBytes(32), iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(runId));
  const bytes = Buffer.concat([cipher.update(source), cipher.final()]);
  const dir = folder(root, runId);
  await mkdir(dir, {recursive: true, mode: 0o700});
  await writeFile(join(dir, keccak256(bytes)), Buffer.concat([key, iv, cipher.getAuthTag()]), {flag: 'wx', mode: 0o600, flush: true});
  return bytes;
}
export async function openSource(runId: string, bytes: Buffer, root = vault) {
  const secret = await readFile(join(folder(root, runId), keccak256(bytes)));
  if (secret.length !== 60) throw new Error('Invalid source key');
  const cipher = createDecipheriv('aes-256-gcm', secret.subarray(0,32), secret.subarray(32,44));
  cipher.setAAD(Buffer.from(runId));
  cipher.setAuthTag(secret.subarray(44));
  return Buffer.concat([cipher.update(bytes), cipher.final()]);
}
