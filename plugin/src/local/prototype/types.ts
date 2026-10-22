import type { Address, Hash, Hex } from 'viem';
import type { DemoRun, StoredArtifact } from '../demo-schema.js';
import type { DeploymentManifest } from '../manifest.js';

export type Scope = { environmentId: string; chainId: 31337; escrowAddress: Address; jobId: string };
export type PrototypeRole = 'client' | 'provider' | 'evaluator' | 'treasury';
export type RuntimeEvent = { seq: number; at: string; type: string; message?: string; data?: Record<string, unknown> };
export type Preparation = {
  preparationId: string; templateId: string; taskManifestCid: string; taskCommitment: Hex;
  budgetBaseUnits: string; inputArtifacts: StoredArtifact[]; taskManifest?: Record<string, unknown>;
  expiresAfterSeconds?: number; expirySeconds?: number;
};
export type RunStartResult = { runId: string; status: string; stage: string; scope?: Scope };
export interface RuntimeAdapter {
  prepareTask(input: { templateId: string; customTask?: import("../custom-task.js").CustomTask }): Promise<Preparation>;
  startRun(input: { scope: Scope; mode: 'scripted' | 'live'; requestId: string; preparationId?: string }): Promise<RunStartResult>;
  getRun(runId: string, options?: { publicView?: boolean }): Promise<DemoRun | Record<string, unknown>>;
  listRunEvents(runId: string, afterSeq: number): Promise<{ events: RuntimeEvent[]; nextSeq: number }>;
  cancelRun(runId: string, options: { address: Address; requestId: string }): Promise<Record<string, unknown>>;
  resumeRun(runId: string, options: { address?: Address; requestId?: string }): Promise<Record<string, unknown>>;
  listRuns?(input?: { jobId?: string }): Promise<(DemoRun | Record<string, unknown>)[]>;
  findRunByRequestId?(requestId: string): Promise<RunStartResult | null>;
  findPreparationByCommitment?(commitment: Hex): Promise<Preparation | null>;
}
export type ChallengeRequest = {
  address: Address; jobId: string; action: string; requestId: string; bodyHash: Hash;
};
export type Challenge = ChallengeRequest & {
  challengeId: string; nonce: string; expiresAt: number; environmentId: string;
  chainId: 31337; escrowAddress: Address; message: string;
};
export type SignedRequest<T = Record<string, unknown>> = {
  auth: { challengeId: string; address: Address; signature: Hex }; data: T;
};
export type ApiErrorCode = 'INVALID_INPUT' | 'UNAUTHORIZED' | 'FORBIDDEN' | 'JOB_NOT_FOUND' |
  'RUN_NOT_FOUND' | 'CHAIN_MISMATCH' | 'CHAIN_STATE_MISMATCH' | 'TX_REVERTED' |
  'TX_STATUS_UNKNOWN' | 'ARTIFACT_MISMATCH' | 'STORAGE_UNAVAILABLE' | 'RUN_LIMIT_REACHED' |
  'SANDBOX_ERROR' | 'MODEL_UNAVAILABLE' | 'REQUEST_IN_PROGRESS' | 'INTERNAL_ERROR';
export class PrototypeError extends Error {
  constructor(public code: ApiErrorCode, message: string, public status = 400, public retryable = false) { super(message); }
}
export const JOB_STATES = ['Open', 'Funded', 'Submitted', 'Completed', 'Rejected', 'Expired'] as const;
export function roleForAddress(manifest: DeploymentManifest, address: string): PrototypeRole | null {
  for (const role of ['client', 'provider', 'evaluator', 'treasury'] as const) {
    if (manifest.roles[role].toLowerCase() === address.toLowerCase()) return role;
  }
  return null;
}
export const jsonSafe = <T>(value: T): T => JSON.parse(JSON.stringify(value, (_, item: unknown) => typeof item === 'bigint' ? String(item) : item));
