import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isAddress, keccak256, toHex, verifyMessage, type Address, type Hash } from 'viem';
import type { DeploymentManifest } from '../manifest.js';
import { PrototypeError, roleForAddress, type Challenge, type ChallengeRequest, type SignedRequest } from './types.js';

/** Matches the browser: sorted object keys, preserved arrays, finite JSON primitives. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (typeof value === 'object' && value && Object.getPrototypeOf(value) === Object.prototype) {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonicalJson((value as Record<string, unknown>)[key])).join(',') + '}';
  }
  throw new PrototypeError('INVALID_INPUT', 'Only finite JSON values are accepted');
}
export const bodyHash = (value: unknown): Hash => keccak256(toHex(canonicalJson(value)));
export function challengeMessage(challenge: Omit<Challenge, 'message'>): string {
  return ['AgentBounty local prototype authorization v1',
    `address=${challenge.address.toLowerCase()}`, `environmentId=${challenge.environmentId}`,
    `chainId=${challenge.chainId}`, `escrowAddress=${challenge.escrowAddress.toLowerCase()}`,
    `jobId=${challenge.jobId}`, `action=${challenge.action}`, `requestId=${challenge.requestId}`,
    `bodyHash=${challenge.bodyHash.toLowerCase()}`, `nonce=${challenge.nonce}`, `expiresAt=${challenge.expiresAt}`].join('\n');
}
type RequestEntry = { challenge: Challenge; status: 'issued' | 'pending' | 'done'; response?: { status: number; body: unknown } };
type AuthState = { schemaVersion: 'agentbounty.auth.v1'; environmentId: string; nextNonce: string; requests: Record<string, RequestEntry> };
export type AuthLease = { challenge: Challenge; replay?: { status: number; body: unknown }; finish(response: { status: number; body: unknown }): Promise<void> };

export class AuthStore {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(readonly path: string, readonly manifest: DeploymentManifest, private readonly clock = () => Date.now()) {}
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work); this.queue = result.catch(() => undefined); return result;
  }
  private async read(): Promise<AuthState> {
    let state: AuthState;
    try { state = JSON.parse(await readFile(this.path, 'utf8')) as AuthState; }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new PrototypeError('INTERNAL_ERROR', 'Authorization state is unavailable', 503);
      return { schemaVersion: 'agentbounty.auth.v1', environmentId: this.manifest.environmentId, nextNonce: '1', requests: {} };
    }
    if (state.schemaVersion !== 'agentbounty.auth.v1' || state.environmentId !== this.manifest.environmentId || !/^\d+$/.test(state.nextNonce) || !state.requests) {
      throw new PrototypeError('CHAIN_MISMATCH', 'Authorization state belongs to a different environment', 409);
    }
    return state;
  }
  private async save(state: AuthState) {
    await mkdir(dirname(this.path), { recursive: true });
    await writeFile(this.path + '.tmp', JSON.stringify(state, null, 2) + '\n', { mode: 0o600 });
    await rename(this.path + '.tmp', this.path);
  }
  async issue(input: ChallengeRequest): Promise<Challenge> {
    if (!isAddress(input.address) || !roleForAddress(this.manifest, input.address) || !/^(0|[1-9]\d*)$/.test(input.jobId) ||
      !/^[a-z][a-z.]{1,40}$/.test(input.action) || !/^[a-zA-Z0-9_-]{8,100}$/.test(input.requestId) || !/^0x[0-9a-f]{64}$/i.test(input.bodyHash)) {
      throw new PrototypeError('INVALID_INPUT', 'Invalid authorization challenge');
    }
    return this.serial(async () => {
      const state = await this.read(); const prior = state.requests[input.requestId];
      if (prior) {
        const c = prior.challenge;
        if (c.address.toLowerCase() !== input.address.toLowerCase() || c.jobId !== input.jobId || c.action !== input.action || c.bodyHash.toLowerCase() !== input.bodyHash.toLowerCase()) {
          throw new PrototypeError('UNAUTHORIZED', 'requestId is already bound to different parameters', 409);
        }
        if (prior.status !== 'issued' || c.expiresAt > this.clock()) return c;
        // An expired unused challenge can receive a new nonce; consumed requests never do.
      }
      if (!prior && Object.keys(state.requests).length >= 10000) throw new PrototypeError('RUN_LIMIT_REACHED', 'Authorization history quota reached', 429);
      const unsigned = { ...input, bodyHash: input.bodyHash.toLowerCase() as Hash, address: input.address.toLowerCase() as Address, challengeId: randomUUID(),
        nonce: state.nextNonce, expiresAt: this.clock() + 120_000, environmentId: this.manifest.environmentId,
        chainId: 31337 as const, escrowAddress: this.manifest.escrowAddress };
      const challenge = { ...unsigned, message: challengeMessage(unsigned) };
      state.nextNonce = String(BigInt(state.nextNonce) + 1n); state.requests[input.requestId] = { challenge, status: 'issued' };
      await this.save(state); return challenge;
    });
  }
  async begin(request: SignedRequest, expected: { action: string; jobId: string; roles: string[] }, recover?: (challenge: Challenge) => Promise<{ status: number; body: unknown } | null>): Promise<AuthLease> {
    return this.serial(async () => {
      const state = await this.read();
      const entry = Object.values(state.requests).find(item => item.challenge.challengeId === request.auth?.challengeId);
      if (!entry || !isAddress(request.auth.address) || request.auth.address.toLowerCase() !== entry.challenge.address.toLowerCase()) {
        throw new PrototypeError('UNAUTHORIZED', 'Unknown authorization challenge', 401);
      }
      const c = entry.challenge;
      if (c.environmentId !== this.manifest.environmentId || c.chainId !== this.manifest.chainId ||
        c.escrowAddress.toLowerCase() !== this.manifest.escrowAddress.toLowerCase() || c.message !== challengeMessage(c) ||
        c.action !== expected.action || c.jobId !== expected.jobId || c.bodyHash !== bodyHash(request.data) ||
        !expected.roles.includes(roleForAddress(this.manifest, c.address) ?? '')) {
        throw new PrototypeError('FORBIDDEN', 'Authorization does not match this operation or role', 403);
      }
      let valid = false;
      try { valid = await verifyMessage({ address: c.address, message: c.message, signature: request.auth.signature }); } catch { /* invalid signature */ }
      if (!valid) throw new PrototypeError('UNAUTHORIZED', 'Invalid wallet signature', 401);
      if (entry.status === 'done' && entry.response) return { challenge: c, replay: entry.response, finish: async () => undefined };
      if (entry.status === 'pending') {
        const restored = recover ? await recover(c) : null;
        if (restored) { entry.status = 'done'; entry.response = restored; await this.save(state); return { challenge: c, replay: restored, finish: async () => undefined }; }
        throw new PrototypeError('REQUEST_IN_PROGRESS', 'Original request is pending; inspect its result before retrying', 409, true);
      }
      if (c.expiresAt <= this.clock()) throw new PrototypeError('UNAUTHORIZED', 'Authorization challenge expired', 401);
      entry.status = 'pending'; await this.save(state);
      return { challenge: c, finish: async response => this.serial(async () => {
        const current = await this.read(); const original = current.requests[c.requestId];
        if (!original || original.challenge.nonce !== c.nonce || original.status !== 'pending') throw new PrototypeError('UNAUTHORIZED', 'Authorization nonce no longer belongs to this request', 409);
        original.status = 'done'; original.response = response; await this.save(current);
      }) };
    });
  }
}
