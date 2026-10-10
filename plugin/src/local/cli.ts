#!/usr/bin/env node
import { decodeEventLog, type Address, type Hash, type Hex } from 'viem';
import { loadDeployment } from './manifest.js';
import { LOCAL_ROLES, type LocalRole } from './roles.js';
import { LocalWalletAdapter, type TxSubmission } from './wallet.js';

export const stringify = (value: unknown) => JSON.stringify(value, (_, item: unknown) => typeof item === 'bigint' ? item.toString() : item);
const output = (value: unknown) => process.stdout.write(`${stringify(value)}\n`);
const usage = 'Usage: local-cli [--role client|provider|evaluator|treasury] [--manifest PATH] [--environment UUID] address|status|balances|job ID|receipt HASH|create EXPIRY COMMITMENT [PROVIDER]|set-provider ID [PROVIDER]|set-budget ID RAW_AMOUNT|approve ID|fund ID [EXPECTED_RAW_BUDGET]|submit ID COMMITMENT|complete ID COMMITMENT|reject ID COMMITMENT|claim-refund ID|dev-time SECONDS';

async function main() {
  const argv = process.argv.slice(2);
  let role: LocalRole = 'client';
  let manifestPath: string | undefined;
  let expectedEnvironmentId: string | undefined;
  while (argv[0]?.startsWith('--')) {
    const flag = argv.shift();
    if (flag === '--help') { output({ ok: true, usage }); return; }
    const value = argv.shift();
    if (!value) throw new Error(usage);
    if (flag === '--role' && LOCAL_ROLES.includes(value as LocalRole)) role = value as LocalRole;
    else if (flag === '--manifest') manifestPath = value;
    else if (flag === '--environment') expectedEnvironmentId = value;
    else throw new Error(usage);
  }
  const [command, ...args] = argv;
  if (!command) throw new Error(usage);
  const wallet = await LocalWalletAdapter.fromManifest({ role, manifestPath, expectedEnvironmentId });
  const id = () => BigInt(args[0] ?? '');
  const commitment = () => args[1] as Hex;
  const counts: Record<string, readonly number[]> = {
    address: [0], status: [0], balances: [0], job: [1], receipt: [1], create: [2, 3],
    'set-provider': [1, 2], 'set-budget': [2], approve: [1], fund: [1, 2],
    submit: [2], complete: [2], reject: [2], 'claim-refund': [1], 'dev-time': [1],
  };
  if (!counts[command]?.includes(args.length)) throw new Error(usage);
  let submission: TxSubmission;
  switch (command) {
    case 'address': output({ ok: true, role, address: await wallet.getAddress(), environmentId: wallet.manifest.environmentId, chainId: 31337 }); return;
    case 'status': output({ ok: true, role, address: await wallet.getAddress(), environmentId: wallet.manifest.environmentId, chainId: 31337,
      escrowAddress: wallet.manifest.escrowAddress, tokenAddress: wallet.manifest.tokenAddress,
      ownerAddress: wallet.manifest.ownerAddress, platformFeeBP: wallet.manifest.platformFeeBP, evaluatorFeeBP: wallet.manifest.evaluatorFeeBP,
      jobCount: await wallet.publicClient.readContract({ address: wallet.manifest.escrowAddress, abi: (await loadDeployment(manifestPath)).abis.escrow, functionName: 'jobCount' }),
    }); return;
    case 'balances': output({ ok: true, balances: await wallet.balances(), tokenSymbol: 'BOUNTY', tokenDecimals: 6 }); return;
    case 'job': output({ ok: true, jobId: id(), job: await wallet.getJob(id()) }); return;
    case 'receipt': output({ ok: true, transactionHash: args[0], receipt: await wallet.waitForReceipt(args[0] as Hash) }); return;
    case 'dev-time': {
      if (!expectedEnvironmentId) throw new Error('dev-time requires explicit --environment UUID');
      const seconds = Number(args[0]);
      if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > 31_536_000) throw new Error('dev-time requires 1..31536000 seconds');
      await wallet.assertDeployment();
      await wallet.publicClient.request({ method: 'evm_increaseTime', params: [seconds] } as never);
      await wallet.publicClient.request({ method: 'evm_mine', params: [] } as never);
      output({ ok: true, environmentId: wallet.manifest.environmentId, seconds, block: await wallet.publicClient.getBlock() }); return;
    }
    case 'create': submission = await wallet.createJob({ expiredAt: BigInt(args[0]), description: args[1] as Hex, provider: args[2] as Address | undefined }); break;
    case 'set-provider': submission = await wallet.setProvider(id(), args[1] as Address | undefined); break;
    case 'set-budget': submission = await wallet.setBudget(id(), BigInt(args[1])); break;
    case 'approve': submission = await wallet.approve(id()); break;
    case 'fund': submission = await wallet.fund(id(), args[1] === undefined ? undefined : BigInt(args[1])); break;
    case 'submit': submission = await wallet.submit(id(), commitment()); break;
    case 'complete': submission = await wallet.complete(id(), commitment()); break;
    case 'reject': submission = await wallet.reject(id(), commitment()); break;
    case 'claim-refund': submission = await wallet.claimRefund(id()); break;
    default: throw new Error(usage);
  }
  // Printing a hash never declares success: only this successful, canonical receipt does.
  const receipt = await wallet.waitForReceipt(submission);
  let jobId: bigint;
  if (command === 'create') {
    const abi = (await loadDeployment(manifestPath)).abis.escrow;
    const created = receipt.logs.filter((log) => log.address.toLowerCase() === wallet.manifest.escrowAddress.toLowerCase())
      .map((log) => { try { return decodeEventLog({ abi, data: log.data, topics: log.topics }); } catch { return undefined; } })
      .find((event) => event?.eventName === 'JobCreated');
    if (!created) throw new Error('Confirmed creation is missing the escrow JobCreated event');
    jobId = (created.args as unknown as { jobId: bigint }).jobId;
  } else jobId = id();
  output({ ok: true, ...submission, receipt, jobId, job: await wallet.getJob(jobId) });
}

main().catch((error: unknown) => {
  const candidate = error as { shortMessage?: unknown; message?: unknown };
  const message = typeof candidate?.shortMessage === 'string' ? candidate.shortMessage :
    typeof candidate?.message === 'string' ? candidate.message : 'Local CLI operation failed';
  process.stderr.write(`${stringify({ ok: false, error: message })}\n`);
  process.exitCode = 1;
});
