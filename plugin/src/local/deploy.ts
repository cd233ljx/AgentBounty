/** Own valueless Anvil deployment; never executes the upstream deployment script. */
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, getAddress, http, keccak256, zeroAddress, type Abi, type Address, type Hex, type TransactionReceipt } from 'viem';
import { foundry } from 'viem/chains';
import { localAccount, roleAddresses } from './roles.js';
import { LocalWalletAdapter } from './wallet.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MANIFEST = join(ROOT, 'deployments/course-local.json');
const RPC = 'http://127.0.0.1:8545';
const json = (value: unknown) => JSON.stringify(value, (_, v) => typeof v === 'bigint' ? v.toString() : v, 2) + '\n';
const sha256 = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
const seedOnly = process.argv.includes('--seed');
const parent = join(ROOT, 'evidence/m1-20261010-chain');
mkdirSync(parent, { recursive: true });
const runDir = mkdtempSync(join(parent, (seedOnly ? 'seed-' : 'deploy-') + new Date().toISOString().replaceAll(':', '-') + '-'));
const receipts: TransactionReceipt[] = [];
const evidence: Record<string, unknown> = { mode: 'chain-demo', modelCalls: 0, startedAt: new Date().toISOString(), receipts };
const client = createPublicClient({ chain: foundry, transport: http(RPC, { timeout: 15_000, retryCount: 0 }) });
const account = localAccount('deployer');
const wallet = createWalletClient({ account, chain: foundry, transport: http(RPC, { timeout: 15_000, retryCount: 0 }) });

function artifact(name: string) {
  return JSON.parse(readFileSync(join(ROOT, 'contracts/out', name + '.sol', name + '.json'), 'utf8')) as {
    abi: Abi; bytecode: { object: Hex }; deployedBytecode: { object: Hex; immutableReferences: Record<string, {start:number;length:number}[]> };
  };
}

async function receipt(hash: Hex) {
  const result = await client.waitForTransactionReceipt({ hash, timeout: 30_000 });
  receipts.push(result);
  if (result.status !== 'success') throw new Error('Deployment transaction reverted: ' + hash);
  const block = await client.getBlock({ blockNumber: result.blockNumber });
  if (block.hash !== result.blockHash) throw new Error('Deployment receipt is not canonical');
  return result;
}

async function guard() {
  // Check this project's container owns the loopback endpoint before deriving/signing.
  const raw = execFileSync('docker', ['compose', '-f', 'infra/compose.local.yaml', 'ps', '--format', 'json'], { cwd: ROOT, encoding: 'utf8' }).trim();
  let items: any[];
  try { const parsed = JSON.parse(raw); items = Array.isArray(parsed) ? parsed : [parsed]; }
  catch { items = raw.split('\n').filter(Boolean).map(line => JSON.parse(line)); }
  const anvil = items.find(c => c.Service === 'anvil');
  if (anvil?.State !== 'running' || anvil?.Health !== 'healthy' || !anvil.Publishers?.some((p:any) => p.URL === '127.0.0.1' && p.PublishedPort === 8545 && p.TargetPort === 8545)) {
    throw new Error('Project Anvil must own 127.0.0.1:8545; run make up');
  }
  if (process.env.RPC_URL && process.env.RPC_URL !== RPC) throw new Error('Deployment only supports ' + RPC);
  if (await client.getChainId() !== 31337) throw new Error('Deployment only supports chain ID 31337');
  const version = await client.request({ method: 'web3_clientVersion' });
  if (!version.toLowerCase().includes('anvil')) throw new Error('Local Anvil required');
}

async function checkCompiledRuntime(name: string, address: Address) {
  const a = artifact(name);
  const actual = await client.getCode({ address });
  if (!actual || actual === '0x') throw new Error('Empty runtime code: ' + name);
  const expected = Buffer.from(a.deployedBytecode.object.slice(2), 'hex');
  const observed = Buffer.from(actual.slice(2), 'hex');
  if (expected.length !== observed.length) throw new Error('Compiled runtime length mismatch: ' + name);
  // Solidity substitutes constructor immutables into runtime code; compare all other bytes.
  for (const refs of Object.values(a.deployedBytecode.immutableReferences ?? {})) {
    for (const {start, length} of refs) { expected.fill(0, start, start + length); observed.fill(0, start, start + length); }
  }
  if (!expected.equals(observed)) throw new Error('Compiled runtime mismatch: ' + name);
  return keccak256(actual);
}

async function main() {
  await guard();
  if (seedOnly) {
    const adapter = await LocalWalletAdapter.fromManifest({ role: 'client', manifestPath: MANIFEST });
    const manifest = adapter.manifest;
    const token = artifact('MockBounty');
    const balance = await client.readContract({ address: manifest.tokenAddress, abi: token.abi, functionName: 'balanceOf', args: [manifest.roles.client] }) as bigint;
    const target = 10_000n * 1_000_000n;
    if (balance < target) {
      await receipt(await wallet.writeContract({ address: manifest.tokenAddress, abi: token.abi, functionName: 'mint', args: [manifest.roles.client, target - balance] }));
    }
    evidence.clientBalance = await client.readContract({ address: manifest.tokenAddress, abi: token.abi, functionName: 'balanceOf', args: [manifest.roles.client] });
    evidence.environmentId = manifest.environmentId;
    evidence.status = 'PASS';
    console.log(json({ status: 'PASS', action: 'seed', token: 'BOUNTY (valueless)', clientBalance: evidence.clientBalance, evidence: runDir }));
    return;
  }
  if (existsSync(MANIFEST)) {
    const adapter = await LocalWalletAdapter.fromManifest({ role: 'client', manifestPath: MANIFEST });
    await checkCompiledRuntime('MockBounty', adapter.manifest.tokenAddress);
    await checkCompiledRuntime('AgenticJobEscrow', adapter.manifest.escrowAddress);
    evidence.status = 'PASS'; evidence.reused = true; evidence.manifest = adapter.manifest;
    console.log(json({ status: 'PASS', reused: true, manifest: MANIFEST, evidence: runDir }));
    return;
  }
  const roles = roleAddresses();
  const token = artifact('MockBounty');
  const escrow = artifact('AgenticJobEscrow');
  const abiDir = join(ROOT, 'packages/shared/abi');
  mkdirSync(abiDir, { recursive: true });
  const tokenAbi = json(token.abi); const escrowAbi = json(escrow.abi);
  writeFileSync(join(abiDir, 'MockBounty.json'), tokenAbi);
  writeFileSync(join(abiDir, 'AgenticJobEscrow.json'), escrowAbi);
  const tokenReceipt = await receipt(await wallet.deployContract({ abi: token.abi, bytecode: token.bytecode.object }));
  if (!tokenReceipt.contractAddress) throw new Error('Missing token deployment address');
  const tokenAddress = getAddress(tokenReceipt.contractAddress);
  const escrowReceipt = await receipt(await wallet.deployContract({ abi: escrow.abi, bytecode: escrow.bytecode.object, args: [tokenAddress, roles.treasury, 500n, 500n, account.address] }));
  if (!escrowReceipt.contractAddress) throw new Error('Missing escrow deployment address');
  const escrowAddress = getAddress(escrowReceipt.contractAddress);
  const tokenRuntimeCodeHash = await checkCompiledRuntime('MockBounty', tokenAddress);
  const escrowRuntimeCodeHash = await checkCompiledRuntime('AgenticJobEscrow', escrowAddress);
  const read = (functionName: string) => client.readContract({ address: escrowAddress, abi: escrow.abi, functionName });
  const checks = await Promise.all([read('token'), read('treasury'), read('platformFeeBP'), read('evaluatorFeeBP'), read('owner'), read('jobCount')]);
  if (String(checks[0]).toLowerCase() !== tokenAddress.toLowerCase() || String(checks[1]).toLowerCase() !== roles.treasury.toLowerCase() || checks[2] !== 500n || checks[3] !== 500n || String(checks[4]).toLowerCase() !== account.address.toLowerCase() || checks[5] !== 0n) {
    throw new Error('Fresh escrow configuration mismatch before owner freeze');
  }
  const decimals = await client.readContract({ address: tokenAddress, abi: token.abi, functionName: 'decimals' });
  const symbol = await client.readContract({ address: tokenAddress, abi: token.abi, functionName: 'symbol' });
  if (decimals !== 6 || symbol !== 'BOUNTY') throw new Error('Demo token metadata mismatch');
  // Only the just-created, checked, empty escrow instance may be frozen here.
  const freezeReceipt = await receipt(await wallet.writeContract({ address: escrowAddress, abi: escrow.abi, functionName: 'renounceOwnership' }));
  if (await read('owner') !== zeroAddress) throw new Error('Owner freeze failed');
  const genesis = await client.getBlock({ blockNumber: 0n });
  const manifest = {
    profile: 'course-local', schemaVersion: 'agentbounty.deployment.v1', environmentId: randomUUID(), chainId: 31337,
    genesisHash: genesis.hash, escrowAddress, tokenAddress, tokenSymbol: 'BOUNTY', tokenDecimals: 6,
    deployBlock: escrowReceipt.blockNumber.toString(), deployBlockHash: escrowReceipt.blockHash, deployTxHash: escrowReceipt.transactionHash,
    escrowRuntimeCodeHash, tokenRuntimeCodeHash, platformFeeBP: 500, evaluatorFeeBP: 500,
    treasuryAddress: roles.treasury, ownerAddress: zeroAddress, roles,
    abiFileHash: { escrow: sha256(escrowAbi), token: sha256(tokenAbi) },
    upstreamCommit: '6bf174a1fc45564ddc39551cb9225dd8abba0b81',
    projectCommit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
    rpcPublicUrl: RPC, relayPublicUrl: 'http://127.0.0.1:8787', storageGatewayUrl: 'http://127.0.0.1:18081',
    ownerFreezeTxHash: freezeReceipt.transactionHash, tokenDeployTxHash: tokenReceipt.transactionHash,
    generatedAt: new Date().toISOString(), note: 'Valueless local chain demonstration; Web/Relay/AI/evaluator services are not started.'
  };
  mkdirSync(dirname(MANIFEST), { recursive: true });
  writeFileSync(MANIFEST, json(manifest), { flag: 'wx' });
  evidence.manifest = manifest; evidence.status = 'PASS';
  console.log(json({ status: 'PASS', tokenAddress, escrowAddress, owner: zeroAddress, manifest: MANIFEST, evidence: runDir }));
}

main().catch(error => {
  evidence.status = 'FAIL'; evidence.error = error.shortMessage ?? error.message;
  console.error(evidence.error); process.exitCode = 1;
}).finally(() => {
  evidence.finishedAt = new Date().toISOString();
  writeFileSync(join(runDir, 'deployment-evidence.json'), json(evidence));
});
