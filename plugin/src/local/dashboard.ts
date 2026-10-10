import { readdir } from 'node:fs/promises';
import { LocalWalletAdapter, type Job } from './wallet.js';
import { loadDeployment } from './manifest.js';
import { RUNS_ROOT } from './scripted.js';
import { loadRun } from './evaluate.js';
import { balancesAt, verifyScriptedRun } from './verify-scripted.js';
import { jsonBytes, type DemoRun } from './demo-schema.js';

const states = ['Open', 'Funded', 'Submitted', 'Completed', 'Rejected', 'Expired'];
async function main() {
  const wallet = await LocalWalletAdapter.fromManifest({ role: 'client' });
  const { manifest, abis } = await loadDeployment();
  const block = await wallet.publicClient.getBlock();
  const count = await wallet.publicClient.readContract({ address: manifest.escrowAddress, abi: abis.escrow, functionName: 'jobCount', blockNumber: block.number }) as bigint;
  const balance = await balancesAt(wallet, abis.token, block.number);
  let entries: string[] = [];
  try { entries = await readdir(RUNS_ROOT); } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  const runs = new Map<string, DemoRun>();
  for (const entry of entries.slice(-100)) {
    try {
      const { run } = await loadRun(entry);
      if (run.scope?.environmentId === manifest.environmentId && run.scope.escrowAddress.toLowerCase() === manifest.escrowAddress.toLowerCase()) runs.set(run.scope.jobId, run);
    } catch { /* corrupt/foreign records never become chain jobs */ }
  }
  const ids: bigint[] = [];
  for (let id = count; id >= 1n && ids.length < 30; id--) ids.push(id);
  const jobs = await Promise.all(ids.map(async id => {
    const job = await wallet.publicClient.readContract({ address: manifest.escrowAddress, abi: abis.escrow, functionName: 'getJob', args: [id], blockNumber: block.number }) as Job;
    const record = runs.get(String(id)); let run = null;
    if (record) {
      let verified = false; let verificationError: string | undefined;
      try { await verifyScriptedRun(record.runId, { wallet, blockNumber: block.number }); verified = true; }
      catch { verificationError = '工件、链上承诺或回执核验未通过；执行证据暂不展示。'; }
      run = { ...record, verified, verificationError, transactions: record.transactions.map(({ role, command, hash, blockNumber, status }) => ({ role, command, hash, blockNumber, status })),
        source: verified ? record.source : { initial: '', candidate: '' }, verification: verified ? record.verification : null,
        publicTests: verified ? record.publicTests : null, settlement: verified ? record.settlement : null,
        balanceBefore: verified ? record.balanceBefore : null, balanceAfter: verified ? record.balanceAfter : null };
    }
    return { jobId: String(id), status: states[job.status], budgetBaseUnits: String(job.budget), expiredAt: String(job.expiredAt),
      client: job.client, provider: job.provider, evaluator: job.evaluator, description: job.description, deliverable: job.deliverable, run };
  }));
  process.stdout.write(jsonBytes({ schemaVersion: 'agentbounty.dashboard.v1', fetchedAt: new Date().toISOString(),
    deployment: { environmentId: manifest.environmentId, chainId: 31337, escrowAddress: manifest.escrowAddress, tokenAddress: manifest.tokenAddress,
      ownerAddress: manifest.ownerAddress, treasuryAddress: manifest.treasuryAddress, platformFeeBP: 500, evaluatorFeeBP: 500 },
    chain: { blockNumber: String(block.number), timestamp: String(block.timestamp), jobCount: String(count) }, roles: manifest.roles, balances: balance, jobs }));
}
main().catch(() => { console.error('本地链上数据或部署核验失败'); process.exitCode = 1; });
