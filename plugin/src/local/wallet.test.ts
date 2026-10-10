import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { encodeFunctionData, zeroAddress, type Hex } from 'viem';
import { DEFAULT_MANIFEST_PATH, loadDeployment, parseManifest } from './manifest.js';
import { LocalWalletAdapter } from './wallet.js';

// These checks use the actual compiled ABI and an independently deployed local chain.
// Run after `make deploy-local`; absence of a deployment is reported as SKIP.
const skip = !existsSync(DEFAULT_MANIFEST_PATH) ? 'A real local deployment is required' : false;
const baseManifest = async () => JSON.parse(await readFile(DEFAULT_MANIFEST_PATH, 'utf8')) as Record<string, unknown>;
async function withManifest(change: (manifest: Record<string, unknown>) => void, check: (path: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'agentbounty-wallet-test-'));
  const path = join(dir, 'course-local.json');
  try {
    const manifest = await baseManifest();
    change(manifest);
    await writeFile(path, `${JSON.stringify(manifest)}\n`);
    await check(path);
  } finally { await rm(dir, { recursive: true }); }
}

test('deployment rejects mainnet, nonlocal endpoints, stale UUIDs and substituted roles', { skip }, async () => {
  const baseline = await baseManifest();
  assert.throws(() => parseManifest({ ...baseline, chainId: 1 }));
  for (const rpcPublicUrl of ['https://mainnet.example', 'http://localhost:8545', 'http://127.0.0.1.example:8545', 'http://user:pass@127.0.0.1:8545']) {
    assert.throws(() => parseManifest({ ...baseline, rpcPublicUrl }));
  }
  assert.throws(() => parseManifest(baseline, '00000000-0000-4000-8000-000000000001'), /environmentId mismatch/);
  const roles = baseline.roles as Record<string, string>;
  assert.throws(() => parseManifest({ ...baseline, roles: { ...roles, evaluator: roles.client } }), /Unexpected development account/);
});

test('a loopback RPC reporting mainnet is rejected before signing', { skip }, async () => {
  const server = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk.toString();
    const rpc = JSON.parse(body) as { id: unknown; method: string };
    assert.equal(rpc.method, 'eth_chainId');
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ jsonrpc: '2.0', id: rpc.id, result: '0x1' }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address();
    assert(address && typeof address !== 'string');
    await withManifest((manifest) => { manifest.rpcPublicUrl = `http://127.0.0.1:${address.port}`; },
      async (manifestPath) => assert.rejects(LocalWalletAdapter.fromManifest({ role: 'client', manifestPath }), /RPC chain ID 1/));
  } finally { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
});

test('mismatched runtime code and deployment block prevent local signing', { skip }, async () => {
  const zeroHash = `0x${'00'.repeat(32)}`;
  await withManifest((manifest) => { manifest.escrowRuntimeCodeHash = zeroHash; },
    async (manifestPath) => assert.rejects(LocalWalletAdapter.fromManifest({ role: 'client', manifestPath }), /Escrow runtime bytecode mismatch/));
  await withManifest((manifest) => { manifest.deployBlockHash = zeroHash; },
    async (manifestPath) => assert.rejects(LocalWalletAdapter.fromManifest({ role: 'client', manifestPath }), /Deployment block hash mismatch/));
});

test('compiled ABI mismatches and changed manifests invalidate the wallet', { skip }, async () => {
  await withManifest((manifest) => { manifest.abiFileHash = { ...(manifest.abiFileHash as object), escrow: '00'.repeat(32) }; },
    async (manifestPath) => assert.rejects(LocalWalletAdapter.fromManifest({ role: 'client', manifestPath }), /ABI hash mismatch/));
  await withManifest(() => {}, async (manifestPath) => {
    const wallet = await LocalWalletAdapter.fromManifest({ role: 'client', manifestPath });
    const changed = JSON.parse(await readFile(manifestPath, 'utf8')) as Record<string, unknown>;
    changed.relayPublicUrl = 'http://127.0.0.1:18787';
    await writeFile(manifestPath, JSON.stringify(changed));
    await assert.rejects(wallet.assertDeployment(), /manifest changed/);
  });
});

test('the signer rejects arbitrary transfers, admin calls and inappropriate roles', { skip }, async () => {
  const wallet = await LocalWalletAdapter.fromManifest({ role: 'client' });
  const { manifest, abis } = await loadDeployment();
  await assert.rejects(wallet.sendContractCall({ to: zeroAddress, data: '0x' }), /address.*allowlist/);
  await assert.rejects(wallet.sendContractCall({ to: manifest.escrowAddress, data: '0x', value: 1n }), /Native-value/);
  await assert.rejects(wallet.sendContractCall({ to: manifest.escrowAddress,
    data: encodeFunctionData({ abi: abis.escrow, functionName: 'setTreasury', args: [manifest.roles.client] }),
  }), /method.*allowlist/);
  await assert.rejects(wallet.sendContractCall({ to: manifest.tokenAddress,
    data: encodeFunctionData({ abi: abis.token, functionName: 'transfer', args: [manifest.roles.provider, 1n] }),
  }), /method.*allowlist/);
  const block = await wallet.publicClient.getBlock();
  const description: Hex = `0x${'11'.repeat(32)}`;
  const providerWallet = await LocalWalletAdapter.fromManifest({ role: 'provider' });
  await assert.rejects(providerWallet.createJob({ expiredAt: block.timestamp + 3600n, description }), /Only the local client/);
  const data = encodeFunctionData({ abi: abis.escrow, functionName: 'createJob',
    args: [manifest.roles.provider, manifest.roles.evaluator, block.timestamp + 3600n, description, zeroAddress, '0x'] });
  await assert.rejects(wallet.sendContractCall({ to: manifest.escrowAddress, data: `${data}00` }), /trailing calldata/);
});
