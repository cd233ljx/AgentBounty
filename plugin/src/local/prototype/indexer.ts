import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { decodeEventLog, type Abi, type Address, type Hash } from 'viem';
import type { DeploymentManifest } from '../manifest.js';
import { PrototypeError, jsonSafe } from './types.js';

export type IndexedEvent = { seq: number; id: string; source: 'chain' | 'signed'; type: string; jobId?: string;
  at: string; blockNumber?: string; blockHash?: string; transactionHash?: string; logIndex?: number;
  address?: string; data: Record<string, unknown> };
type ChainLog = { address: Address; blockNumber: bigint | null; blockHash: Hash | null; transactionHash: Hash | null;
  logIndex: number | null; data: `0x${string}`; topics: readonly `0x${string}`[] };
export interface IndexBackend {
  getBlock(input?: { blockNumber: bigint }): Promise<{ number: bigint; hash: Hash | null; timestamp: bigint }>;
  getLogs(input: { address: Address; fromBlock: bigint; toBlock: bigint }): Promise<ChainLog[]>;
}
type IndexState = { schemaVersion: 'agentbounty.index.v1'; environmentId: string; escrowAddress: string;
  nextSeq: number; epoch: number; checkpoint: { blockNumber: string; blockHash: string; updatedAt: string } | null; events: IndexedEvent[] };
export class LocalIndexer {
  private queue: Promise<unknown> = Promise.resolve();
  constructor(readonly path: string, readonly manifest: DeploymentManifest, readonly abi: Abi, readonly backend: IndexBackend) {}
  private serial<T>(work: () => Promise<T>): Promise<T> { const result = this.queue.then(work); this.queue = result.catch(() => undefined); return result; }
  private async read(): Promise<IndexState> {
    try {
      const state = JSON.parse(await readFile(this.path, 'utf8')) as IndexState;
      if (state.schemaVersion !== 'agentbounty.index.v1' || state.environmentId !== this.manifest.environmentId ||
          state.escrowAddress.toLowerCase() !== this.manifest.escrowAddress.toLowerCase() || !Number.isSafeInteger(state.nextSeq) || !Array.isArray(state.events)) {
        throw new PrototypeError('CHAIN_MISMATCH', 'Index belongs to a different deployment', 409);
      }
      state.epoch ??= 1; return state;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return { schemaVersion: 'agentbounty.index.v1', environmentId: this.manifest.environmentId,
        escrowAddress: this.manifest.escrowAddress, nextSeq: 1, epoch: 1, checkpoint: null, events: [] };
    }
  }
  private async save(state: IndexState) { await mkdir(dirname(this.path), { recursive: true }); await writeFile(this.path + '.tmp', JSON.stringify(state, null, 2) + '\n'); await rename(this.path + '.tmp', this.path); }
  async sync() {
    return this.serial(async () => {
      const state = await this.read(); const head = await this.backend.getBlock();
      if (!head.hash) throw new PrototypeError('CHAIN_MISMATCH', 'Current block has no canonical hash', 503);
      let rebuild = false;
      if (state.checkpoint) {
        const previous = BigInt(state.checkpoint.blockNumber);
        if (previous > head.number) rebuild = true;
        else { const block = await this.backend.getBlock({ blockNumber: previous }); rebuild = block.hash !== state.checkpoint.blockHash; }
      }
      if (rebuild) {
        state.events = state.events.filter(event => event.source === 'signed' && !event.transactionHash); state.checkpoint = null; state.epoch++;
        state.events.push({ id: `reset:${state.epoch}`, seq: state.nextSeq++, source: 'chain', type: 'index:reset', at: new Date().toISOString(),
          data: { epoch: state.epoch, reset: true, reason: 'canonical-checkpoint-changed', restartCursor: '0' } });
      }
      const first = state.checkpoint ? BigInt(state.checkpoint.blockNumber) + 1n : BigInt(this.manifest.deployBlock);
      const ids = new Set(state.events.map(event => event.id));
      for (let from = first; from <= head.number; from += 2000n) {
        const to = from + 1999n < head.number ? from + 1999n : head.number;
        const logs = await this.backend.getLogs({ address: this.manifest.escrowAddress, fromBlock: from, toBlock: to });
        logs.sort((a, b) => Number((a.blockNumber ?? 0n) - (b.blockNumber ?? 0n)) || (a.logIndex ?? 0) - (b.logIndex ?? 0));
        for (const log of logs) {
          if (!log.transactionHash || log.logIndex === null || log.blockNumber === null || !log.blockHash || log.address.toLowerCase() !== this.manifest.escrowAddress.toLowerCase()) continue;
          const id = `${log.transactionHash.toLowerCase()}:${log.logIndex}`; if (ids.has(id)) continue;
          let decoded;
          try { decoded = decodeEventLog({ abi: this.abi, data: log.data, topics: [...log.topics] as [Hash, ...Hash[]] }); } catch { continue; }
          if (!decoded.eventName) continue;
          const data = jsonSafe((decoded.args ?? {}) as Record<string, unknown>);
          const event: IndexedEvent = { seq: state.nextSeq++, id, source: 'chain', type: decoded.eventName,
            at: new Date().toISOString(), blockNumber: String(log.blockNumber), blockHash: log.blockHash,
            transactionHash: log.transactionHash, logIndex: log.logIndex, data,
            ...(data.jobId !== undefined ? { jobId: String(data.jobId) } : {}) };
          state.events.push(event); ids.add(id);
        }
      }
      // A moving head is harmless; a replaced sampled block is not.
      const confirmedHead = await this.backend.getBlock({ blockNumber: head.number });
      if (confirmedHead.hash !== head.hash) throw new PrototypeError('CHAIN_MISMATCH', 'Chain changed while indexing; retry the original query', 409, true);
      state.checkpoint = { blockNumber: String(head.number), blockHash: head.hash, updatedAt: new Date().toISOString() };
      await this.save(state); return { ...state.checkpoint, rebuilt: rebuild, epoch: state.epoch };
    });
  }
  async events(afterCursor = '0', limit = 100, jobId?: string) {
    if (!/^\d+$/.test(afterCursor) || !Number.isSafeInteger(Number(afterCursor)) || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 ||
      (jobId !== undefined && !/^(0|[1-9]\d*)$/.test(jobId))) throw new PrototypeError('INVALID_INPUT', 'Invalid event cursor, jobId or limit');
    await this.sync();
    return this.serial(async () => {
      const state = await this.read(); const events = state.events.filter(item => item.seq > Number(afterCursor) && (!jobId || item.jobId === jobId || item.type === 'index:reset')).sort((a, b) => a.seq - b.seq).slice(0, limit);
      return { events, nextCursor: String(events.at(-1)?.seq ?? afterCursor), sync: { ...state.checkpoint, epoch: state.epoch }, reset: events.some(event => event.type === 'index:reset') };
    });
  }
  async appendSigned(input: Omit<IndexedEvent, 'seq' | 'source' | 'at'>) {
    return this.serial(async () => {
      const state = await this.read(); const existing = state.events.find(event => event.id === input.id);
      if (existing) return existing;
      const event: IndexedEvent = { ...input, seq: state.nextSeq++, source: 'signed', at: new Date().toISOString() };
      state.events.push(event); await this.save(state); return event;
    });
  }
}
