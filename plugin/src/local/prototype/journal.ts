import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PROJECT_ROOT } from '../manifest.js';
import { jsonBytes } from '../demo-schema.js';
import { LocalWalletAdapter, type PreparedLocalTransaction, type ValidatedContractCall } from '../wallet.js';
import type { LocalRole } from '../roles.js';

export const PRIVATE_ROOT = join(PROJECT_ROOT, '.runtime/prototype');
export async function atomicJson(path: string, value: unknown) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = path + '.tmp-' + process.pid;
  const file = await open(temporary, 'w', 0o600);
  try { await file.writeFile(jsonBytes(value)); await file.sync(); } finally { await file.close(); }
  await rename(temporary, path);
  const directory = await open(dirname(path), 'r');
  try { await directory.sync(); } finally { await directory.close(); }
}
export async function readJson<T>(path: string): Promise<T> { return JSON.parse(await readFile(path, 'utf8')) as T; }
export function alive(pid: number) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    // A killed evaluator can briefly remain a zombie until its parent reaps it;
    // it cannot compute or own a signer mutex during that interval.
    if (process.platform === 'linux') {
      const status = readFileSync('/proc/' + pid + '/stat', 'utf8');
      if (status.slice(status.lastIndexOf(')') + 2, status.lastIndexOf(')') + 3) === 'Z') return false;
    }
    return true;
  } catch { return false; }
}
export async function acquire(path: string, runId: string) {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  for (let i = 0; i < 2; i++) {
    try {
      const file = await open(path, 'wx', 0o600);
      await file.writeFile(jsonBytes({ runId, pid: process.pid, acquiredAt: new Date().toISOString() })); await file.sync(); await file.close();
      return async () => {
        const current = await readJson<{ runId: string; pid: number }>(path);
        if (current.runId === runId && current.pid === process.pid) await unlink(path);
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const owner = await readJson<{ runId: string; pid: number }>(path);
      if (alive(owner.pid)) throw new Error('Scope or signer is already owned by an active worker');
      await unlink(path); // Only this prototype's stale ephemeral mutex; journals remain.
    }
  }
  throw new Error('Could not acquire prototype mutex');
}

export interface JournalEntry {
  key: string; role: LocalRole; state: 'intent' | 'signed' | 'broadcasting' | 'confirmed' | 'unknown' | 'reverted';
  createdAt: string; prepared?: PreparedLocalTransaction; hash?: string; nonce?: number;
  confirmedAt?: string; blockNumber?: string; recovered?: boolean;
  call?: ValidatedContractCall;
}
export async function acquireWaiting(path: string, runId: string, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    try { return await acquire(path, runId); }
    catch (error) {
      if (!(error instanceof Error) || !error.message.includes('already owned') || Date.now() >= deadline) throw error;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
  }
}
export async function readJournal(runId: string): Promise<JournalEntry[]> {
  try { return await readJson<JournalEntry[]>(join(PRIVATE_ROOT, 'transactions', runId + '.json')); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []; throw error; }
}
async function saveJournal(runId: string, entries: JournalEntry[]) { await atomicJson(join(PRIVATE_ROOT, 'transactions', runId + '.json'), entries); }

export async function transact(runId: string, key: string, role: LocalRole, call: () => Promise<ValidatedContractCall>) {
  const wallet = await LocalWalletAdapter.fromManifest({ role });
  let entries = await readJournal(runId); let entry = entries.find(item => item.key === key);
  if (entry?.hash) {
    const hash = entry.hash as `0x${string}`;
    const receipt = await wallet.publicClient.getTransactionReceipt({ hash }).catch(error => {
      if ((error as Error).name === 'TransactionReceiptNotFoundError') return null; throw error;
    });
    if (receipt) {
      if (!entry.prepared || entry.role !== role || entry.hash !== entry.prepared.transactionHash || entry.nonce !== entry.prepared.nonce) throw new Error('Recovered journal identity mismatch');
      await wallet.verifyPreparedTransaction(entry.prepared);
      await wallet.waitForReceipt(entry.prepared);
      entry.state = 'confirmed'; entry.recovered = true; entry.blockNumber = String(receipt.blockNumber); entry.confirmedAt = new Date().toISOString();
      await saveJournal(runId, entries); return { wallet, receipt, hash };
    }
    const transaction = await wallet.publicClient.getTransaction({ hash }).catch(error => {
      if ((error as Error).name === 'TransactionNotFoundError') return null; throw error;
    });
    const nonce = await wallet.publicClient.getTransactionCount({ address: await wallet.getAddress(), blockTag: 'pending' });
    if (transaction || entry.state !== 'signed' || nonce !== entry.nonce) {
      entry.state = 'unknown'; await saveJournal(runId, entries);
      throw new Error('Original transaction pending or unresolved; no new signature or rebroadcast is permitted');
    }
  }
  const release = await acquireWaiting(join(PRIVATE_ROOT, 'locks', 'signer-' + role + '.lock'), runId);
  try {
    if (!entry) { entry = { key, role, state: 'intent', createdAt: new Date().toISOString() }; entries.push(entry); await saveJournal(runId, entries); }
    if (entry.role !== role || entry.state === 'unknown' || entry.state === 'reverted') throw new Error('Unresolved transaction journal requires inspection');
    if (!entry.prepared) {
      entry.call ??= await call();
      if (typeof entry.call.jobId === 'string') entry.call.jobId = BigInt(entry.call.jobId);
      if (typeof entry.call.value === 'string') entry.call.value = BigInt(entry.call.value);
      await saveJournal(runId, entries);
      entry.prepared = await wallet.prepareSignedCall(entry.call); entry.hash = entry.prepared.transactionHash;
      entry.nonce = entry.prepared.nonce; entry.state = 'signed'; await saveJournal(runId, entries);
    }
    const prepared = entry.prepared;
    if (typeof prepared.call.jobId === 'string') prepared.call.jobId = BigInt(prepared.call.jobId);
    if (typeof prepared.call.value === 'string') prepared.call.value = BigInt(prepared.call.value);
    entry.state = 'broadcasting'; await saveJournal(runId, entries);
    await wallet.broadcastPreparedCall(prepared);
    // Deliberate interruption hook: the harness kills the real worker after this
    // message; the signed hash/nonce were durably stored before network send.
    if (process.env.AGENTBOUNTY_PROTO_PAUSE_AFTER_BROADCAST === key) {
      process.stdout.write(JSON.stringify({ interruptionPoint: key, runId, hash: entry.hash, nonce: entry.nonce, pid: process.pid }) + '\n');
      await new Promise<void>(() => { setInterval(() => {}, 1000); });
    }
    const receipt = await wallet.waitForReceipt(prepared);
    entry.state = 'confirmed'; entry.confirmedAt = new Date().toISOString(); entry.blockNumber = String(receipt.blockNumber);
    await saveJournal(runId, entries); return { wallet, receipt, hash: prepared.transactionHash };
  } finally { await release(); }
}
