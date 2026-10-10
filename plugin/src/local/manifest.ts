import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAddress, zeroAddress, type Abi, type Address, type Hash } from 'viem';
import { z } from 'zod';
import { roleAddresses } from './roles.js';

export const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const DEFAULT_MANIFEST_PATH = resolve(PROJECT_ROOT, 'deployments/course-local.json');
const address = z.string().refine((value) => isAddress(value), 'Invalid contract/role address');
const hash = z.string().regex(/^0x[0-9a-fA-F]{64}$/);
const sha256 = z.string().regex(/^(?:0x)?[0-9a-fA-F]{64}$/);
const manifestSchema = z.object({
  schemaVersion: z.literal('agentbounty.deployment.v1'),
  profile: z.literal('course-local'),
  environmentId: z.string().uuid(),
  chainId: z.literal(31337),
  genesisHash: hash,
  rpcPublicUrl: z.string(),
  escrowAddress: address,
  tokenAddress: address,
  tokenSymbol: z.literal('BOUNTY'),
  tokenDecimals: z.literal(6),
  deployBlock: z.string().regex(/^\d+$/),
  deployBlockHash: hash,
  deployTxHash: hash,
  escrowRuntimeCodeHash: hash,
  tokenRuntimeCodeHash: hash,
  platformFeeBP: z.literal(500),
  evaluatorFeeBP: z.literal(500),
  treasuryAddress: address,
  ownerAddress: address.refine((value) => value.toLowerCase() === zeroAddress),
  roles: z.object({ client: address, provider: address, evaluator: address, treasury: address, deployer: address }),
  abiFileHash: z.object({ escrow: sha256, token: sha256 }),
  instanceId: z.string().optional(),
  upstreamCommit: z.string().regex(/^[0-9a-f]{40}$/),
  projectCommit: z.string().regex(/^[0-9a-f]{40}$/),
  relayPublicUrl: z.string(),
  storageGatewayUrl: z.string(),
});

type ParsedManifest = z.infer<typeof manifestSchema>;
export type DeploymentManifest = Omit<ParsedManifest,
  'escrowAddress' | 'tokenAddress' | 'treasuryAddress' | 'ownerAddress' | 'roles' |
  'genesisHash' | 'deployBlockHash' | 'deployTxHash' | 'escrowRuntimeCodeHash' | 'tokenRuntimeCodeHash'> & {
  escrowAddress: Address; tokenAddress: Address; treasuryAddress: Address; ownerAddress: Address;
  roles: ReturnType<typeof roleAddresses>;
  genesisHash: Hash; deployBlockHash: Hash; deployTxHash: Hash;
  escrowRuntimeCodeHash: Hash; tokenRuntimeCodeHash: Hash;
};

export function validateRpcUrl(value: string): void {
  const url = new URL(value);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.username || url.password ||
      url.search || url.hash || url.pathname !== '/') {
    throw new Error('Local wallets require an HTTP RPC on 127.0.0.1 without credentials or redirects');
  }
}

export function parseManifest(value: unknown, expectedEnvironmentId?: string): DeploymentManifest {
  const parsed = manifestSchema.parse(value) as DeploymentManifest;
  validateRpcUrl(parsed.rpcPublicUrl);
  if (expectedEnvironmentId !== undefined && parsed.environmentId !== expectedEnvironmentId) {
    throw new Error('Deployment environmentId mismatch');
  }
  if (parsed.escrowAddress.toLowerCase() === parsed.tokenAddress.toLowerCase() ||
      parsed.escrowAddress === zeroAddress || parsed.tokenAddress === zeroAddress) {
    throw new Error('Deployment requires distinct nonzero contract addresses');
  }
  const expectedRoles = roleAddresses();
  for (const role of Object.keys(expectedRoles) as (keyof typeof expectedRoles)[]) {
    if (parsed.roles[role].toLowerCase() !== expectedRoles[role].toLowerCase()) {
      throw new Error(`Unexpected development account for ${role}`);
    }
  }
  if (parsed.treasuryAddress.toLowerCase() !== expectedRoles.treasury.toLowerCase()) {
    throw new Error('Treasury must be the independent development treasury');
  }
  return Object.freeze({ ...parsed, roles: Object.freeze(parsed.roles), abiFileHash: Object.freeze(parsed.abiFileHash) });
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export async function loadDeployment(manifestPath = DEFAULT_MANIFEST_PATH, expectedEnvironmentId?: string) {
  const bytes = await readFile(manifestPath);
  const manifest = parseManifest(JSON.parse(bytes.toString('utf8')), expectedEnvironmentId);
  const abiFiles = {
    escrow: resolve(PROJECT_ROOT, 'packages/shared/abi/AgenticJobEscrow.json'),
    token: resolve(PROJECT_ROOT, 'packages/shared/abi/MockBounty.json'),
  };
  const abis = {} as Record<'escrow' | 'token', Abi>;
  for (const kind of ['escrow', 'token'] as const) {
    const abiBytes = await readFile(abiFiles[kind]);
    if (sha256Hex(abiBytes) !== manifest.abiFileHash[kind].replace(/^0x/, '').toLowerCase()) {
      throw new Error(`Compiled ${kind} ABI hash mismatch`);
    }
    const abi: unknown = JSON.parse(abiBytes.toString('utf8'));
    if (!Array.isArray(abi)) throw new Error('Shared ABI must be a compiled ABI array');
    abis[kind] = abi as Abi;
  }
  return { manifest, manifestHash: sha256Hex(bytes), abis };
}
