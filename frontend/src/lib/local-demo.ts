export const JOB_STATES = ["Open", "Funded", "Submitted", "Completed", "Rejected", "Expired"] as const;
export type JobState = typeof JOB_STATES[number];
export const STATE_LABELS: Record<JobState, string> = {
  Open: "待资助", Funded: "已托管", Submitted: "已提交",
  Completed: "已完成", Rejected: "已拒绝", Expired: "已到期退款",
};
export const ROLE_LABELS = {
  client: "需求方", provider: "服务方", evaluator: "验收者",
  treasury: "平台金库", deployer: "部署者", escrow: "托管合约",
} as const;
export type BalanceRole = "client" | "provider" | "evaluator" | "treasury" | "escrow";
export type Balances = Record<BalanceRole, string>;

export interface TestSummary { total: number; passed: number; failed: number; timedOut: number }
export interface LocalModelAttempt {
  attempt: number;
  startedAt: string;
  finishedAt: string | null;
  status: "running" | "generated" | "pass" | "fail" | "model_error" | "infrastructure_error";
  requestPath: string;
  responsePath: string;
  requestHash: string;
  responseHash: string | null;
  candidatePath: string | null;
  candidateHash: string | null;
  publicReportPath: string | null;
  publicVerdict: "pass" | "fail" | "infrastructure_error" | null;
  usage: { inputTokens: number | null; outputTokens: number | null } | null;
}
export interface LocalRun {
  runId: string;
  templateId: string;
  mode: "live" | "scripted" | "interactive";
  scenario: "success" | "reject";
  status: "IN_PROGRESS" | "PASS" | "FAIL";
  stage: string;
  modelCalls: number;
  model?: {
    provider: "agy-cli";
    label: string;
    requestedModel: string;
    reportedModel: string | null;
    invocationSemantics: "cli-generations";
    binarySha256: string;
    attempts: LocalModelAttempt[];
  };
  startedAt: string;
  finishedAt?: string;
  title: string;
  logs: { at: string; phase: string; message: string }[];
  source: { initial: string; candidate: string };
  publicTests: TestSummary | null;
  verification: {
    verdict: "pass" | "fail" | "infrastructure_error";
    summary: TestSummary;
    cases: { caseId: string; result: string; durationMs: number }[];
  } | null;
  artifacts: {
    kind: string; cid: string; contentHash: string; cidCommitment: string;
    logicalPath: string; byteLength: number; mediaType?: string;
  }[];
  transactions: { role: string; command: string; hash: string; blockNumber: string; status: "success" }[];
  balanceBefore: Balances | null;
  balanceAfter: Balances | null;
  settlement: null | {
    reportCid: string; reason: string; decodedReason: string;
    transactionHash: string; verified: boolean;
  };
  verified: boolean;
  verificationError?: string;
}
export interface LocalJob {
  jobId: string;
  status: JobState;
  budgetBaseUnits: string;
  expiredAt: string;
  client: string;
  provider: string;
  evaluator: string;
  description: string;
  deliverable: string;
  run: LocalRun | null;
}
export interface LocalDashboard {
  schemaVersion: "agentbounty.dashboard.v1";
  fetchedAt: string;
  deployment: {
    environmentId: string; chainId: number; escrowAddress: string; tokenAddress: string;
    ownerAddress: string; treasuryAddress: string; platformFeeBP: number; evaluatorFeeBP: number;
  };
  chain: { blockNumber: string; timestamp: string; jobCount: string };
  roles: { client: string; provider: string; evaluator: string; treasury: string; deployer: string };
  balances: Balances;
  jobs: LocalJob[];
}

export function formatBounty(baseUnits: string): string {
  const value = BigInt(baseUnits);
  const absolute = (value < BigInt(0) ? -value : value).toString().padStart(7, "0");
  const fraction = absolute.slice(-6).replace(/0+$/, "");
  return `${value < BigInt(0) ? "−" : ""}${absolute.slice(0, -6)}${fraction ? `.${fraction}` : ""}`;
}

export function isLocalDashboard(value: unknown): value is LocalDashboard {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<LocalDashboard>;
  return candidate.schemaVersion === "agentbounty.dashboard.v1" &&
    candidate.deployment?.chainId === 31337 && Array.isArray(candidate.jobs) &&
    !!candidate.chain && !!candidate.roles && !!candidate.balances;
}
