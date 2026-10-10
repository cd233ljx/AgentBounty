import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeFunctionData, keccak256, toHex, type Hash, type Hex } from 'viem';
import { loadDeployment } from './manifest.js';
import { LocalWalletAdapter } from './wallet.js';
import { rawFixtureCid } from './demo.js';

type SavedSnapshot = {
  blockNumber: string; timestamp: string; balances: Record<string, string>; allowance: string;
  job: unknown; status: string | null;
};
type SavedStep = {
  kind: string; command?: string; jobId?: string; receipt?: { transactionHash: Hash }; transaction?: { input: Hex; from: string; to: string | null };
  before?: SavedSnapshot; after?: SavedSnapshot; approved?: SavedSnapshot;
  transactionHash?: Hash; input?: Hex; expectedReason?: Hex; reportCid?: string; expectedError?: string; actualError?: string;
};
type SavedEvidence = {
  schema: string; status: string; environmentId: string; manifestPath: string;
  steps: SavedStep[];
  artifacts: { kind: string; file: string; cid: string; commitment: Hex; contentHash: Hex; sha256: string }[];
};
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function canonical(value: unknown): string {
  function normalize(item: unknown): unknown {
    if (typeof item === 'bigint') return item.toString();
    if (Array.isArray(item)) return item.map(normalize);
    if (item && typeof item === 'object') return Object.fromEntries(
      Object.entries(item).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, normalize(child)]));
    return item;
  }
  return JSON.stringify(normalize(value));
}

// Independent, read-only replay against canonical receipts and historical token/job state.
export async function verifyEvidence(evidencePath: string): Promise<void> {
  const path = resolve(evidencePath);
  const evidence = JSON.parse(await readFile(path, 'utf8')) as SavedEvidence;
  assert(evidence.schema === 'agentbounty-m1-demo-v1' && evidence.status === 'PASS', 'Not a successful M1 evidence file');
  const loaded = await loadDeployment(evidence.manifestPath, evidence.environmentId);
  const wallet = await LocalWalletAdapter.fromManifest({ manifestPath: evidence.manifestPath, role: 'client',
    expectedEnvironmentId: evidence.environmentId });
  const { manifest, abis } = loaded;
  for (const artifact of evidence.artifacts) {
    assert(artifact.file === artifact.file.split('/').pop() && !artifact.file.includes('..'), 'Fixture must remain in its evidence directory');
    const bytes = await readFile(resolve(dirname(path), artifact.file));
    assert(rawFixtureCid(bytes) === artifact.cid, 'Fixture CID mismatch');
    assert(keccak256(toHex(artifact.cid)) === artifact.commitment, 'Fixture CID commitment mismatch');
    assert(keccak256(bytes) === artifact.contentHash, 'Fixture content hash mismatch');
    assert(createHash('sha256').update(bytes).digest('hex') === artifact.sha256, 'Fixture SHA256 mismatch');
  }
  const checkedSnapshots = new Set<string>();
  async function verifySnapshot(snapshot: SavedSnapshot, jobId?: string) {
    const identity = canonical({ snapshot, jobId });
    if (checkedSnapshots.has(identity)) return;
    const blockNumber = BigInt(snapshot.blockNumber);
    const block = await wallet.publicClient.getBlock({ blockNumber });
    assert(block.timestamp.toString() === snapshot.timestamp, 'Historical block timestamp mismatch');
    for (const [role, expected] of Object.entries(snapshot.balances)) {
      const address = role === 'escrow' ? manifest.escrowAddress : manifest.roles[role as keyof typeof manifest.roles];
      assert(address, 'Unexpected balance role');
      const balance = await wallet.publicClient.readContract({ address: manifest.tokenAddress, abi: abis.token,
        functionName: 'balanceOf', args: [address], blockNumber });
      assert(String(balance) === expected, `Historical ${role} balance mismatch at block ${blockNumber}`);
    }
    const allowance = await wallet.publicClient.readContract({ address: manifest.tokenAddress, abi: abis.token,
      functionName: 'allowance', args: [manifest.roles.client, manifest.escrowAddress], blockNumber });
    assert(String(allowance) === snapshot.allowance, 'Historical allowance mismatch');
    if (snapshot.job !== null) {
      assert(jobId, 'Missing job ID for historical state');
      const job = await wallet.publicClient.readContract({ address: manifest.escrowAddress, abi: abis.escrow,
        functionName: 'getJob', args: [BigInt(jobId)], blockNumber });
      assert(canonical(job) === canonical(snapshot.job), 'Historical job state mismatch');
      const status = (job as { status: number }).status;
      assert(['Open', 'Funded', 'Submitted', 'Completed', 'Rejected', 'Expired'][status] === snapshot.status, 'Historical status label mismatch');
    }
    checkedSnapshots.add(identity);
  }
  let transactions = 0;
  let previousJobId: string | undefined;
  let legacyScopes = 0;
  for (const [index, step] of evidence.steps.entries()) {
    let jobId = step.jobId;
    if (!jobId && step.kind === 'anvil-dev-time') {
      // Earlier v1 generators omitted only this field. Require matching scopes on
      // both sides and unchanged job data, then still verify it against the chain.
      const next = evidence.steps.slice(index + 1).find(record => record.jobId !== undefined);
      assert(previousJobId && next?.jobId === previousJobId && next.kind === 'transaction'
        && next.command === 'claim-refund', 'Ambiguous legacy dev-time job scope');
      assert(step.before?.job && step.after?.job && canonical(step.before.job) === canonical(step.after.job),
        'Legacy dev-time must preserve its scoped job');
      jobId = previousJobId;
      legacyScopes++;
    }
    if (step.jobId) previousJobId = step.jobId;
    if (step.receipt) {
      const live = await wallet.publicClient.getTransactionReceipt({ hash: step.receipt.transactionHash });
      assert(live.status === 'success' && canonical(live) === canonical(step.receipt), 'Receipt differs from canonical chain');
      const transaction = await wallet.publicClient.getTransaction({ hash: step.receipt.transactionHash });
      assert(canonical(transaction) === canonical(step.transaction), 'Transaction differs from canonical chain');
      const block = await wallet.publicClient.getBlock({ blockNumber: live.blockNumber });
      assert(block.hash === live.blockHash, 'Receipt is no longer canonical');
      transactions++;
    }
    if (step.kind === 'report-calldata-binding') {
      assert(step.transactionHash && step.input && step.reportCid && step.expectedReason && step.jobId, 'Missing completion binding');
      const transaction = await wallet.publicClient.getTransaction({ hash: step.transactionHash });
      const receipt = await wallet.publicClient.getTransactionReceipt({ hash: step.transactionHash });
      assert(receipt.status === 'success' && evidence.steps.some(record => record.kind === 'transaction'
        && record.command === 'complete' && record.jobId === step.jobId
        && record.receipt?.transactionHash === step.transactionHash), 'Binding is not a successful completion from this run');
      assert(transaction.input === step.input, 'Completion input differs from canonical transaction');
      assert(transaction.from.toLowerCase() === manifest.roles.evaluator.toLowerCase()
        && transaction.to?.toLowerCase() === manifest.escrowAddress.toLowerCase(), 'Completion signer or target mismatch');
      assert(evidence.artifacts.some(artifact => artifact.kind === 'report' && artifact.cid === step.reportCid
        && artifact.commitment === step.expectedReason), 'Completion report has no verified local fixture');
      const decoded = decodeFunctionData({ abi: abis.escrow, data: step.input });
      assert(decoded.functionName === 'complete' && String(decoded.args?.[0]) === step.jobId && decoded.args?.[1] === step.expectedReason
        && keccak256(toHex(step.reportCid)) === step.expectedReason, 'Completion report binding mismatch');
    }
    if (step.kind === 'contract-simulation-revert') {
      assert(step.actualError === step.expectedError, 'Simulation did not record the expected contract error');
      // This checks recorded evidence; the historical eth_call itself is not a transaction receipt.
    }
    for (const snapshot of [step.before, step.after, step.approved]) if (snapshot) await verifySnapshot(snapshot, jobId);
  }
  assert(transactions > 0, 'Evidence contains no canonical transactions');
  console.log(`PASS: ${transactions} 笔真实交易、${checkedSnapshots.size} 个历史余额快照、${evidence.artifacts.length} 个本地合成工件已复核。`);
  if (legacyScopes > 0) console.log(`旧版证据 ${legacyScopes} 个 dev-time 作用域由前后相同 jobId 推导，历史链上状态仍严格复核；原始文件未修改。`);
  console.log('合约 revert 为运行时记录的 RPC 模拟错误；本复核不把模拟当作链上失败交易。');
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const path = process.argv[2];
  (path ? verifyEvidence(path) : Promise.reject(new Error('Usage: verify-evidence /absolute/path/evidence.json')))
    .catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
}
