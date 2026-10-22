import { z } from 'zod';
import { isAddress } from 'viem';

const hash = z.string().regex(/^0x[0-9a-f]{64}$/i);
const address = z.string().refine(isAddress);
const decimal = z.string().regex(/^\d+$/);
const sha256 = z.string().regex(/^sha256:[a-f0-9]{64}$/);
export const templateIdSchema = z.union([z.enum(['dedupe-stable-v1', 'merge-intervals-v1']), z.string().regex(/^custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)]);
export const cidSchema = z.string().regex(/^b[a-z2-7]{58}$/);
export const logicalPathSchema = z.string().max(120).refine(value =>
  /^[a-zA-Z0-9_./-]+$/.test(value) && !value.startsWith('/') &&
  value.split('/').every(part => part !== '' && part !== '.' && part !== '..'));
export const scopeSchema = z.object({ environmentId: z.string().uuid(), chainId: z.literal(31337), escrowAddress: address, jobId: decimal });
export const artifactSchema = z.object({
  cid: cidSchema, contentHash: hash, hashAlgorithm: z.literal('keccak256'),
  byteLength: z.number().int().positive().max(262143), mediaType: z.string(), logicalPath: logicalPathSchema,
});
export const storedArtifactSchema = artifactSchema.extend({ kind: z.string(), cidCommitment: hash });
export type StoredArtifact = z.infer<typeof storedArtifactSchema>;
const summarySchema = z.object({ total: z.number().int().nonnegative(), passed: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(), timedOut: z.number().int().nonnegative() });
export const taskSchema = z.object({
  schemaVersion: z.literal('agentbounty.task.v1'), taskType: z.literal('python-function-repair'),
  title: z.string(), description: z.string(), templateId: templateIdSchema, templateVersion: z.literal('1.0.0'),
  client: address, evaluator: address, inputArtifacts: z.array(artifactSchema).length(2),
  allowedPaths: z.tuple([z.literal('src/solution.py')]), runtimeImageDigest: z.string(),
  evaluationPolicy: z.object({ version: z.literal('1.0.0'), policyHash: hash, casesHash: hash,
    comparison: z.literal('strict-json'), interface: z.literal('solve(payload)'), resourceLimits: z.record(z.unknown()) }),
  capabilitiesRequired: z.array(z.string()), createdAt: z.string().datetime(),
});
export const deliverySchema = z.object({
  schemaVersion: z.literal('agentbounty.delivery.v1'), scope: scopeSchema, taskManifestCid: cidSchema,
  provider: address, runId: z.string().uuid(), mode: z.enum(['scripted', 'live', 'interactive']), files: z.array(artifactSchema).length(1),
  publicTestSummary: summarySchema.extend({ durationMs: z.number().nonnegative() }),
  agentMetadata: z.object({ controllerVersion: z.enum(['scripted-demo.v1', 'agy-cli.v1', 'interactive.v1']), modelLabel: z.string().min(1),
    attempts: z.number().int().min(1).max(3), modelCalls: z.number().int().min(0).max(3) }),
  createdAt: z.string().datetime(),
}).superRefine((value, ctx) => {
  const metadata = value.agentMetadata;
  if (value.mode === 'interactive' && (metadata.controllerVersion !== 'interactive.v1' || metadata.modelLabel !== 'interactive; model usage unknown' || metadata.modelCalls !== 0)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Interactive usage must remain unmeasured' });
  if (value.mode === 'scripted' && (metadata.controllerVersion !== 'scripted-demo.v1' ||
      metadata.modelLabel !== 'scripted; no model' || metadata.attempts !== 1 || metadata.modelCalls !== 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['agentMetadata'], message: 'Scripted delivery must disclose one preset attempt and zero model calls' });
  }
  if (value.mode === 'live' && (metadata.controllerVersion !== 'agy-cli.v1' || metadata.modelCalls < 1 ||
      metadata.attempts !== metadata.modelCalls || metadata.modelLabel === 'scripted; no model')) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['agentMetadata'], message: 'Live delivery must identify agy CLI and its actual generation attempts' });
  }
});
export const reportSchema = z.object({
  schemaVersion: z.literal('agentbounty.verification.v1'), scope: scopeSchema, evaluator: address,
  taskManifestCid: cidSchema, deliveryManifestCid: cidSchema, deliveryCommitment: hash, evaluationPolicyHash: hash,
  runtimeImageDigest: z.string(), verifierVersion: z.literal('container-json.v1'),
  verdict: z.enum(['pass', 'fail', 'infrastructure_error']), summary: summarySchema,
  cases: z.array(z.object({ caseId: z.string(), result: z.string(), durationMs: z.number().nonnegative(),
    observedOutputHash: hash.nullable(), expectedOutputHash: hash })),
  startedAt: z.string().datetime(), finishedAt: z.string().datetime(),
});
const usageSchema = z.object({ inputTokens: z.number().int().nonnegative().nullable(), outputTokens: z.number().int().nonnegative().nullable() });
export const modelAttemptSchema = z.object({
  attempt: z.number().int().min(1).max(3), startedAt: z.string().datetime(), finishedAt: z.string().datetime().nullable(),
  status: z.enum(['running', 'generated', 'pass', 'fail', 'model_error', 'infrastructure_error']),
  requestPath: logicalPathSchema, responsePath: logicalPathSchema, requestHash: sha256, responseHash: sha256.nullable(),
  candidatePath: logicalPathSchema.nullable(), candidateHash: sha256.nullable(), publicReportPath: logicalPathSchema.nullable(),
  publicVerdict: z.enum(['pass', 'fail', 'infrastructure_error']).nullable(), usage: usageSchema.nullable(),
});
export const modelSchema = z.object({
  provider: z.literal('agy-cli'), label: z.string().min(1), requestedModel: z.string().min(1), reportedModel: z.string().min(1).nullable(),
  invocationSemantics: z.literal('cli-generations'), binarySha256: sha256, attempts: z.array(modelAttemptSchema).max(3),
});
export const runSchema = z.object({
  schemaVersion: z.literal('agentbounty.scripted-run.v1'), runId: z.string().uuid(), scope: scopeSchema.nullable(),
  templateId: templateIdSchema, mode: z.enum(['scripted', 'live', 'interactive']), modelCalls: z.number().int().min(0).max(3), scenario: z.enum(['success', 'reject']),
  model: modelSchema.optional(),
  title: z.string(), status: z.enum(['IN_PROGRESS', 'PASS', 'FAIL']), stage: z.string(),
  startedAt: z.string().datetime(), finishedAt: z.string().datetime().optional(), failure: z.string().optional(),
  logs: z.array(z.object({ at: z.string().datetime(), phase: z.string(), message: z.string() })),
  artifacts: z.array(storedArtifactSchema), transactions: z.array(z.object({ role: z.string(), command: z.string(),
    hash, blockNumber: decimal, status: z.literal('success'), receipt: z.record(z.unknown()), transaction: z.record(z.unknown()) })),
  source: z.object({ initial: z.string(), candidate: z.string() }),
  publicTests: summarySchema.nullable(), verification: reportSchema.nullable(),
  balanceBefore: z.record(decimal).nullable(), balanceAfter: z.record(decimal).nullable(),
  balanceBeforeBlock: decimal.nullable(), balanceAfterBlock: decimal.nullable(),
  settlement: z.object({ reportCid: cidSchema, reason: hash, decodedReason: hash, transactionHash: hash, verified: z.boolean() }).nullable(),
}).superRefine((value, ctx) => {
  if (value.mode === 'scripted' && (value.modelCalls !== 0 || value.model !== undefined)) ctx.addIssue({ code: z.ZodIssueCode.custom,
    path: ['modelCalls'], message: 'Scripted runs cannot claim model calls' });
  if (value.mode === 'interactive' && (value.modelCalls !== 0 || value.model)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Interactive usage is unmeasured' });
  if (value.mode === 'live') {
    if (!value.model || value.modelCalls !== value.model.attempts.length) ctx.addIssue({ code: z.ZodIssueCode.custom,
      path: ['model'], message: 'Live run must identify agy CLI and every initiated generation attempt' });
    if (value.status === 'PASS' && value.modelCalls < 1) ctx.addIssue({ code: z.ZodIssueCode.custom,
      path: ['modelCalls'], message: 'Completed live runs require at least one agy CLI generation call' });
    for (const [index, attempt] of (value.model?.attempts ?? []).entries()) {
      if (attempt.attempt !== index + 1) ctx.addIssue({ code: z.ZodIssueCode.custom,
        path: ['model', 'attempts', index, 'attempt'], message: 'Generation attempts must be sequential' });
    }
  }
});
export type DemoRun = z.infer<typeof runSchema>;
export const jsonBytes = (value: unknown) => Buffer.from(JSON.stringify(value, (_, item: unknown) => typeof item === 'bigint' ? String(item) : item, 2) + '\n');
