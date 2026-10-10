import { z } from 'zod';
import { isAddress } from 'viem';

const hash = z.string().regex(/^0x[0-9a-f]{64}$/i);
const address = z.string().refine(isAddress);
const decimal = z.string().regex(/^\d+$/);
export const templateIdSchema = z.enum(['dedupe-stable-v1', 'merge-intervals-v1']);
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
  provider: address, runId: z.string().uuid(), mode: z.literal('scripted'), files: z.array(artifactSchema).length(1),
  publicTestSummary: summarySchema.extend({ durationMs: z.number().nonnegative() }),
  agentMetadata: z.object({ controllerVersion: z.literal('scripted-demo.v1'), modelLabel: z.literal('scripted; no model'), attempts: z.literal(1), modelCalls: z.literal(0) }),
  createdAt: z.string().datetime(),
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
export const runSchema = z.object({
  schemaVersion: z.literal('agentbounty.scripted-run.v1'), runId: z.string().uuid(), scope: scopeSchema.nullable(),
  templateId: templateIdSchema, mode: z.literal('scripted'), modelCalls: z.literal(0), scenario: z.enum(['success', 'reject']),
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
});
export type DemoRun = z.infer<typeof runSchema>;
export const jsonBytes = (value: unknown) => Buffer.from(JSON.stringify(value, (_, item: unknown) => typeof item === 'bigint' ? String(item) : item, 2) + '\n');
