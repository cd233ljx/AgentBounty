import { mkdir, readFile, writeFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { keccak256, toHex } from 'viem';
import { rawFixtureCid } from './demo.js';
import { artifactSchema, cidSchema, storedArtifactSchema, type StoredArtifact } from './demo-schema.js';

const LIMIT = 262143;
export function validateKuboUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.pathname !== '/' ||
      url.username || url.password || url.search || url.hash) throw new Error('Kubo API must be an HTTP loopback URL without credentials');
  return url;
}
export function verifyArtifact(bytes: Uint8Array, reference: unknown): StoredArtifact {
  const ref = storedArtifactSchema.parse(reference);
  if (bytes.byteLength !== ref.byteLength || keccak256(bytes) !== ref.contentHash || rawFixtureCid(bytes) !== ref.cid ||
      keccak256(toHex(ref.cid)) !== ref.cidCommitment) throw new Error('Artifact CID, size or content hash mismatch');
  return ref;
}

export class KuboStorage {
  readonly url: URL;
  constructor(url = process.env.KUBO_API_URL ?? 'http://127.0.0.1:5001') { this.url = validateKuboUrl(url); }
  async #request(method: string, query: Record<string, string>, body?: FormData): Promise<Uint8Array> {
    const url = new URL(`/api/v0/${method}`, this.url);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
    const response = await fetch(url, { method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(15_000) });
    if (!response.ok) throw new Error(`Kubo ${method} failed (${response.status}); no settlement is allowed`);
    const reader = response.body?.getReader();
    if (!reader) throw new Error('Kubo returned no body');
    const chunks: Uint8Array[] = []; let size = 0;
    try {
      while (true) {
        const part = await reader.read(); if (part.done) break;
        size += part.value.byteLength;
        if (size > LIMIT) throw new Error('Kubo response exceeds artifact size limit');
        chunks.push(part.value);
      }
    } finally { await reader.cancel(); }
    return Buffer.concat(chunks);
  }
  async put(bytes: Uint8Array, kind: string, logicalPath: string, mediaType: string, archiveDir: string): Promise<StoredArtifact> {
    if (bytes.byteLength < 1 || bytes.byteLength > LIMIT) throw new Error('Artifact must be nonempty and smaller than 256 KiB');
    const body = new FormData();
    body.append('file', new Blob([new Uint8Array(bytes)], { type: mediaType }), 'artifact');
    const result = JSON.parse(Buffer.from(await this.#request('add', {
      'cid-version': '1', hash: 'sha2-256', 'raw-leaves': 'true', chunker: 'size-262144', 'wrap-with-directory': 'false', pin: 'true',
    }, body)).toString('utf8')) as { Hash: string };
    const ref = storedArtifactSchema.parse({ ...artifactSchema.parse({ cid: result.Hash,
      contentHash: keccak256(bytes), hashAlgorithm: 'keccak256', byteLength: bytes.byteLength, mediaType, logicalPath }),
      kind, cidCommitment: keccak256(toHex(result.Hash)) });
    verifyArtifact(bytes, ref);
    await mkdir(join(archiveDir, 'artifacts'), { recursive: true });
    const file = join(archiveDir, 'artifacts', ref.cid);
    try { await writeFile(file, bytes, { flag: 'wx' }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; verifyArtifact(await readFile(file), ref); }
    // Execution never trusts the upload response alone.
    await this.get(ref);
    return ref;
  }
  async get(reference: StoredArtifact): Promise<Buffer> {
    cidSchema.parse(reference.cid);
    const bytes = await this.#request('cat', { arg: reference.cid });
    verifyArtifact(bytes, reference);
    return Buffer.from(bytes);
  }
}

export async function readArchivedArtifact(archiveDir: string, reference: StoredArtifact): Promise<Buffer> {
  cidSchema.parse(reference.cid);
  const directory = join(archiveDir, 'artifacts');
  const file = join(directory, reference.cid);
  for (const path of [archiveDir, directory, file]) {
    const stat = await lstat(path);
    if (stat.isSymbolicLink() || (path === file && (!stat.isFile() || stat.size > LIMIT))) throw new Error('Unsafe archive file');
  }
  const bytes = await readFile(file);
  verifyArtifact(bytes, reference);
  return bytes;
}
