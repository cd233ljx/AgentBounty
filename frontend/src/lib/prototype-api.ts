import { keccak256, stringToHex, type Abi, type Address, type Hex } from "viem";
import type { LocalJob, LocalRun } from "./local-demo";
import { signWalletMessage, type InjectedWallet } from "./prototype-wallet";

export interface PrototypeConfig {
  schemaVersion: "agentbounty.prototype.config.v1";
  manifestHash: string;
  deployment: {
    environmentId: string; chainId: number; escrowAddress: Address; tokenAddress: Address;
    rpcPublicUrl: string; genesisHash: Hex; deployBlock: string; deployBlockHash: Hex;
    escrowRuntimeCodeHash: Hex; tokenRuntimeCodeHash: Hex; platformFeeBP: number; evaluatorFeeBP: number;
  };
  roles: { client: Address; provider: Address; evaluator: Address; treasury: Address };
  abis: { escrow: Abi; token: Abi };
  token: { symbol: string; decimals: number };
  templates?: { id: string; title: string; description?: string; expirySeconds?: number; publicCaseCount?: number }[];
}
export interface Preparation {
  preparationId: string; templateId: string; taskManifestCid: string; descriptionCommitment: Hex;
  taskCommitment?: Hex; taskManifest?: Record<string, unknown>; client: Address; provider: Address;
  evaluator: Address; expiredAt: string; budgetBaseUnits: string;
  inputArtifacts?: LocalRun["artifacts"];
}
export interface PrototypeRun extends Omit<LocalRun, "status"> {
  status: string;
  scope?: { environmentId: string; chainId: number; escrowAddress: string; jobId: string };
  jobId?: string;
  requestId?: string;
  cancelled?: boolean;
  workerActive?: boolean;
  failure?: string;
}
export interface JobDetails {
  job: LocalJob; task: Record<string, unknown> | null; runs: PrototypeRun[];
  evidence?: Record<string, unknown> | null;
}
export interface JobsResponse {
  jobs: LocalJob[]; nextCursor: string | null;
  sync: { blockNumber: string; blockHash: string; updatedAt: string };
}
export interface RuntimeEvent { seq: number; at: string; type: string; message?: string; data?: Record<string, unknown> }
export interface AgentSummary {
  address: string; role: string; capabilities?: string[]; totalJobs?: number;
  jobsCompleted?: number; jobsRejected?: number; completed?: number; rejected?: number;
}
export interface AgentDetails { agent: AgentSummary; jobs: LocalJob[]; runs?: PrototypeRun[] }
export class PrototypeApiError extends Error {
  constructor(public code: string, message: string, public retryable = false, public requestId?: string) { super(message); }
}
export const PROTOTYPE_BASE = "/api/prototype";

export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T> {
  return apiRequest<T>(path, { signal, cache: "no-store" });
}
async function apiRequest<T>(path: string, options: RequestInit): Promise<T> {
  const response = await fetch(`${PROTOTYPE_BASE}${path}`, options);
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new PrototypeApiError(data?.error?.code ?? "STORAGE_UNAVAILABLE",
      data?.error?.message ?? "本地服务暂时不可用，请确认服务已启动后重试。",
      data?.error?.retryable ?? true, data?.error?.requestId);
  }
  return data as T;
}

// The server uses the same recursively sorted JSON representation for the signed body hash.
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`;
}
export async function apiSigned<T>(input: {
  path: string; action: string; jobId: string; data: Record<string, unknown>;
  wallet: InjectedWallet; address: Address; config: PrototypeConfig; onSigned?: () => void;
}): Promise<T> {
  const requestId = typeof input.data.requestId === "string" ? input.data.requestId : crypto.randomUUID();
  const bodyHash = keccak256(stringToHex(canonicalJson(input.data)));
  const challenge = await apiRequest<{
    challengeId: string; message: string; expiresAt: number; environmentId: string;
    chainId: number; escrowAddress: string; bodyHash: string; address: string; jobId: string; action: string; requestId: string;
  }>("/auth/challenge", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address: input.address, jobId: input.jobId, action: input.action, requestId, bodyHash }) });
  if (challenge.environmentId !== input.config.deployment.environmentId || challenge.chainId !== 31337 ||
      challenge.escrowAddress.toLowerCase() !== input.config.deployment.escrowAddress.toLowerCase() ||
      challenge.address.toLowerCase() !== input.address.toLowerCase() || challenge.bodyHash !== bodyHash ||
      challenge.jobId !== input.jobId || challenge.action !== input.action || challenge.requestId !== requestId ||
      challenge.expiresAt <= Date.now()) {
    throw new PrototypeApiError("CHAIN_MISMATCH", "签名请求与当前任务环境不一致，已停止提交。");
  }
  const signature = await signWalletMessage(input.wallet, input.address, challenge.message);
  input.onSigned?.();
  return apiRequest<T>(input.path, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ auth: { challengeId: challenge.challengeId, address: input.address, signature }, data: input.data }) });
}

export function assertPrototypeConfig(config: PrototypeConfig): void {
  const rpc = new URL(config.deployment.rpcPublicUrl);
  if (config.schemaVersion !== "agentbounty.prototype.config.v1" || config.deployment.chainId !== 31337 ||
      rpc.protocol !== "http:" || rpc.hostname !== "127.0.0.1" || rpc.port !== "8545" ||
      rpc.pathname !== "/" || rpc.username || rpc.password || rpc.search || rpc.hash || config.token.decimals !== 6) {
    throw new PrototypeApiError("CHAIN_MISMATCH", "部署配置不属于本地 Anvil 31337 环境。");
  }
}
