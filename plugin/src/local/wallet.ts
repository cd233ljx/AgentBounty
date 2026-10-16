import {
  createPublicClient, createWalletClient, decodeFunctionData, encodeFunctionData, http,
  keccak256, parseTransaction, recoverTransactionAddress, zeroAddress, type Address, type Hash, type Hex, type TransactionReceipt, type TransactionSerialized,
} from 'viem';
import { anvil } from 'viem/chains';
import { readFile } from 'node:fs/promises';
import { loadDeployment, sha256Hex, DEFAULT_MANIFEST_PATH, type DeploymentManifest } from './manifest.js';
import { localAccount, LOCAL_ROLES, type LocalRole } from './roles.js';

export interface Job {
  client: Address; provider: Address; evaluator: Address; budget: bigint; expiredAt: bigint;
  description: Hex; deliverable: Hex; hook: Address; status: number;
}
export interface TxSubmission {
  transactionHash: Hash; environmentId: string; chainId: 31337; from: Address; to: Address;
}
export interface ValidatedContractCall { to: Address; data: Hex; value?: bigint; jobId?: bigint }
export interface PreparedLocalTransaction extends TxSubmission {
  serializedTransaction: Hex; nonce: number; call: ValidatedContractCall;
}
export interface WalletAdapter {
  getAddress(): Promise<Address>;
  sendContractCall(call: ValidatedContractCall): Promise<TxSubmission>;
  waitForReceipt(submission: TxSubmission | Hash): Promise<TransactionReceipt>;
}

const sameAddress = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const bytes32 = (value: unknown) => typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value);
const METHODS = new Set(['createJob', 'setProvider', 'setBudget', 'fund', 'submit', 'complete', 'reject', 'claimRefund']);

export class LocalWalletAdapter implements WalletAdapter {
  readonly publicClient;
  readonly manifest: DeploymentManifest;
  readonly role: LocalRole;
  readonly #account;
  readonly #walletClient;
  readonly #abis;
  readonly #manifestPath: string;
  readonly #manifestHash: string;
  #sending = false;

  private constructor(loaded: Awaited<ReturnType<typeof loadDeployment>>, manifestPath: string, role: LocalRole) {
    this.manifest = loaded.manifest;
    this.role = role;
    this.#abis = loaded.abis;
    this.#manifestPath = manifestPath;
    this.#manifestHash = loaded.manifestHash;
    this.#account = localAccount(role);
    const transport = () => http(this.manifest.rpcPublicUrl, {
      timeout: 15_000, retryCount: 0, fetchOptions: { redirect: 'error' },
    });
    this.publicClient = createPublicClient({ chain: anvil, transport: transport() });
    this.#walletClient = createWalletClient({ chain: anvil, account: this.#account, transport: transport() });
  }

  static async fromManifest(options: { manifestPath?: string; role: LocalRole; expectedEnvironmentId?: string }) {
    if (!LOCAL_ROLES.includes(options.role)) throw new Error('Unsupported signing role');
    const manifestPath = options.manifestPath ?? DEFAULT_MANIFEST_PATH;
    const loaded = await loadDeployment(manifestPath, options.expectedEnvironmentId);
    const adapter = new LocalWalletAdapter(loaded, manifestPath, options.role);
    await adapter.assertDeployment();
    return adapter;
  }

  async getAddress(): Promise<Address> { return this.#account.address; }

  async #readEscrow(functionName: string, args: readonly unknown[] = []): Promise<unknown> {
    return this.publicClient.readContract({ address: this.manifest.escrowAddress, abi: this.#abis.escrow, functionName, args });
  }

  async assertDeployment(): Promise<void> {
    const current = await loadDeployment(this.#manifestPath, this.manifest.environmentId);
    if (current.manifestHash !== this.#manifestHash) throw new Error('Deployment manifest changed; reopen the local wallet');
    const chainId = await this.publicClient.getChainId();
    if (chainId !== 31337) throw new Error(`Unsupported RPC chain ID ${chainId}; local signing only supports 31337`);
    const genesis = await this.publicClient.getBlock({ blockNumber: 0n });
    if (genesis.hash !== this.manifest.genesisHash) throw new Error('RPC genesis hash mismatch');
    const deployed = await this.publicClient.getBlock({ blockNumber: BigInt(this.manifest.deployBlock) });
    if (deployed.hash !== this.manifest.deployBlockHash) throw new Error('Deployment block hash mismatch; the local chain may have reset');
    if (this.manifest.instanceId) {
      const metadata = await this.publicClient.request({ method: 'anvil_metadata' } as never) as { instanceId?: string };
      if (metadata.instanceId !== this.manifest.instanceId) throw new Error('Anvil instance identity mismatch');
    }
    const [escrowCode, tokenCode] = await Promise.all([
      this.publicClient.getCode({ address: this.manifest.escrowAddress }),
      this.publicClient.getCode({ address: this.manifest.tokenAddress }),
    ]);
    if (!escrowCode || escrowCode === '0x' || keccak256(escrowCode) !== this.manifest.escrowRuntimeCodeHash) {
      throw new Error('Escrow runtime bytecode mismatch');
    }
    if (!tokenCode || tokenCode === '0x' || keccak256(tokenCode) !== this.manifest.tokenRuntimeCodeHash) {
      throw new Error('Token runtime bytecode mismatch');
    }
    const [owner, token, treasury, platformFee, evaluatorFee, decimals, symbol] = await Promise.all([
      this.#readEscrow('owner'), this.#readEscrow('token'), this.#readEscrow('treasury'),
      this.#readEscrow('platformFeeBP'), this.#readEscrow('evaluatorFeeBP'),
      this.publicClient.readContract({ address: this.manifest.tokenAddress, abi: this.#abis.token, functionName: 'decimals' }),
      this.publicClient.readContract({ address: this.manifest.tokenAddress, abi: this.#abis.token, functionName: 'symbol' }),
    ]);
    if (!sameAddress(String(owner), zeroAddress) || !sameAddress(String(token), this.manifest.tokenAddress) ||
        !sameAddress(String(treasury), this.manifest.treasuryAddress) ||
        BigInt(platformFee as bigint) !== BigInt(this.manifest.platformFeeBP) ||
        BigInt(evaluatorFee as bigint) !== BigInt(this.manifest.evaluatorFeeBP) ||
        Number(decimals) !== 6 || symbol !== 'BOUNTY') {
      throw new Error('Frozen owner, token, treasury or fee configuration mismatch');
    }
  }

  async getJob(jobId: bigint): Promise<Job> {
    if (typeof jobId !== 'bigint' || jobId < 1n) throw new Error('Job ID must be a positive integer');
    const jobCount = await this.#readEscrow('jobCount') as bigint;
    if (jobId > jobCount) throw new Error(`Job ID ${jobId} does not exist`);
    return await this.#readEscrow('getJob', [jobId]) as Job;
  }

  async balances(): Promise<Record<LocalRole | 'escrow', bigint>> {
    const entries = [...LOCAL_ROLES.map((role) => [role, this.manifest.roles[role]] as const), ['escrow', this.manifest.escrowAddress] as const];
    return Object.fromEntries(await Promise.all(entries.map(async ([role, address]) => [role,
      await this.publicClient.readContract({ address: this.manifest.tokenAddress, abi: this.#abis.token, functionName: 'balanceOf', args: [address] }),
    ]))) as Record<LocalRole | 'escrow', bigint>;
  }

  async #validateCall(call: ValidatedContractCall): Promise<void> {
    if (Object.keys(call).some((key) => !['to', 'data', 'value', 'jobId'].includes(key))) throw new Error('Unsupported transaction parameter');
    if ((call.value ?? 0n) !== 0n) throw new Error('Native-value transfers are disabled');
    const isToken = sameAddress(call.to, this.manifest.tokenAddress);
    if (!isToken && !sameAddress(call.to, this.manifest.escrowAddress)) throw new Error('Contract address is outside the deployment allowlist');
    const abi = isToken ? this.#abis.token : this.#abis.escrow;
    const { functionName, args = [] } = decodeFunctionData({ abi, data: call.data });
    if ((isToken && functionName !== 'approve') || (!isToken && !METHODS.has(functionName))) {
      throw new Error('Contract method is outside the local signing allowlist');
    }
    if (encodeFunctionData({ abi, functionName, args }).toLowerCase() !== call.data.toLowerCase()) {
      throw new Error('Noncanonical or trailing calldata is disabled');
    }
    const now = (await this.publicClient.getBlock()).timestamp;
    const own = this.#account.address;
    if (functionName === 'createJob') {
      if (this.role !== 'client') throw new Error('Only the local client may create jobs');
      if (!sameAddress(String(args[0]), zeroAddress) && !sameAddress(String(args[0]), this.manifest.roles.provider)) throw new Error('Unsupported provider');
      if (!sameAddress(String(args[1]), this.manifest.roles.evaluator)) throw new Error('Unsupported evaluator');
      if (BigInt(args[2] as bigint) <= now || !bytes32(args[3]) || !sameAddress(String(args[4]), zeroAddress) || args[5] !== '0x') {
        throw new Error('Invalid expiry, commitment, hook or optional parameters');
      }
      return;
    }
    const jobId = isToken ? call.jobId : args[0];
    if (typeof jobId !== 'bigint') throw new Error('A scoped job ID is required');
    const job = await this.getJob(jobId);
    const isClient = sameAddress(own, job.client);
    const isProvider = sameAddress(own, job.provider);
    const isEvaluator = sameAddress(own, job.evaluator);
    if ((functionName !== 'claimRefund' && (this.role === 'treasury' || (!isClient && !isProvider && !isEvaluator))) || !sameAddress(job.hook, zeroAddress)) {
      throw new Error('The signer is outside this local job scope');
    }
    if (!isToken && functionName !== 'claimRefund' && args[args.length - 1] !== '0x') throw new Error('Optional hook parameters are disabled');
    switch (functionName) {
      case 'approve':
        if (!isClient || job.status !== 0 || job.budget <= 0n ||
            !sameAddress(String(args[0]), this.manifest.escrowAddress) || args[1] !== job.budget) {
          throw new Error('Approve is limited to the current job budget and escrow spender');
        }
        break;
      case 'setProvider':
        if (!isClient || job.status !== 0 || !sameAddress(job.provider, zeroAddress) ||
            !sameAddress(String(args[1]), this.manifest.roles.provider)) throw new Error('Invalid provider assignment');
        break;
      case 'setBudget':
        if ((!isClient && !isProvider) || job.status !== 0 || BigInt(args[1] as bigint) <= 0n) throw new Error('Invalid budget update');
        break;
      case 'fund':
        if (!isClient || job.status !== 0 || sameAddress(job.provider, zeroAddress) || job.budget <= 0n || args[1] !== job.budget) throw new Error('Invalid funding scope, status or expected budget');
        if (now >= job.expiredAt) throw new Error('Local adapter blocks funding an expired job (upstream contract has no equivalent check)');
        break;
      case 'submit':
        if (!isProvider || job.status !== 1 || !bytes32(args[1])) throw new Error('Invalid submission scope or status');
        if (now >= job.expiredAt) throw new Error('Local adapter blocks submitting an expired job (upstream contract has no equivalent check)');
        break;
      case 'complete':
        if (!isEvaluator || job.status !== 2 || now >= job.expiredAt || !bytes32(args[1])) throw new Error('Invalid evaluator completion');
        break;
      case 'reject':
        if (!bytes32(args[1]) || (job.status === 0 ? !isClient :
          !isEvaluator || ![1, 2].includes(job.status) || now >= job.expiredAt)) throw new Error('Invalid rejection scope or status');
        break;
      case 'claimRefund':
        if (![1, 2].includes(job.status) || now < job.expiredAt) throw new Error('Job is not refundable');
        break;
    }
  }

  async sendContractCall(call: ValidatedContractCall): Promise<TxSubmission> {
    if (this.#sending) throw new Error('Local signing is serial; wait for the previous submission');
    this.#sending = true;
    try {
      await this.assertDeployment();
      await this.#validateCall(call);
      await this.publicClient.call({ account: this.#account.address, to: call.to, data: call.data, value: 0n });
      const transactionHash = await this.#walletClient.sendTransaction({ to: call.to, data: call.data, value: 0n });
      return { transactionHash, environmentId: this.manifest.environmentId, chainId: 31337, from: this.#account.address, to: call.to };
    } finally { this.#sending = false; }
  }

  // The prototype persists this signed hash BEFORE broadcasting. Existing callers
  // continue using sendContractCall; signatures remain local and role-scoped.
  async prepareSignedCall(call: ValidatedContractCall): Promise<PreparedLocalTransaction> {
    await this.assertDeployment();
    await this.#validateCall(call);
    await this.publicClient.call({ account: this.#account.address, to: call.to, data: call.data, value: 0n });
    const request = await this.#walletClient.prepareTransactionRequest({
      account: this.#account, chain: anvil, to: call.to, data: call.data, value: 0n, type: 'eip1559',
    });
    const serializedTransaction = await this.#walletClient.signTransaction(request);
    return { serializedTransaction, transactionHash: keccak256(serializedTransaction), nonce: request.nonce,
      environmentId: this.manifest.environmentId, chainId: 31337, from: this.#account.address, to: call.to, call };
  }

  async assertPreparedIdentity(prepared: PreparedLocalTransaction): Promise<void> {
    await this.assertDeployment();
    if (prepared.environmentId !== this.manifest.environmentId || prepared.chainId !== 31337 ||
        !sameAddress(prepared.from, this.#account.address) || !sameAddress(prepared.to, prepared.call.to) ||
        keccak256(prepared.serializedTransaction) !== prepared.transactionHash) throw new Error('Prepared transaction identity mismatch');
    const decoded = parseTransaction(prepared.serializedTransaction);
    const signer = await recoverTransactionAddress({ serializedTransaction: prepared.serializedTransaction as TransactionSerialized });
    if (!sameAddress(signer, this.#account.address) || !decoded.to || !sameAddress(decoded.to, prepared.to) ||
        decoded.data !== prepared.call.data || decoded.nonce !== prepared.nonce || decoded.chainId !== 31337 ||
        (decoded.value ?? 0n) !== 0n) throw new Error('Prepared transaction bytes differ from the allowed call');
  }

  async verifyPreparedTransaction(prepared: PreparedLocalTransaction): Promise<void> {
    // Recovery checks identity without validating a pre-transition job state:
    // a confirmed fund/submit/complete has already changed that state.
    await this.assertPreparedIdentity(prepared);
    const original = await this.publicClient.getTransaction({ hash: prepared.transactionHash });
    if (original.hash !== prepared.transactionHash || !sameAddress(original.from, prepared.from) || !original.to ||
        !sameAddress(original.to, prepared.to) || original.input !== prepared.call.data || original.nonce !== prepared.nonce ||
        original.chainId !== 31337 || original.value !== 0n) throw new Error('Original RPC transaction differs from the persisted signed intent');
  }

  async broadcastPreparedCall(prepared: PreparedLocalTransaction): Promise<Hash> {
    await this.assertPreparedIdentity(prepared);
    await this.#validateCall(prepared.call);
    const nonce = await this.publicClient.getTransactionCount({ address: this.#account.address, blockTag: 'pending' });
    if (nonce !== prepared.nonce) throw new Error('Prepared transaction nonce changed; inspect the original hash before continuing');
    const hash = await this.#walletClient.sendRawTransaction({ serializedTransaction: prepared.serializedTransaction });
    if (hash !== prepared.transactionHash) throw new Error('Broadcast returned a different signed transaction hash');
    return hash;
  }

  async waitForReceipt(submission: TxSubmission | Hash): Promise<TransactionReceipt> {
    if (typeof submission !== 'string' && (submission.environmentId !== this.manifest.environmentId || submission.chainId !== 31337)) {
      throw new Error('Submission belongs to another deployment environment');
    }
    const hash = typeof submission === 'string' ? submission : submission.transactionHash;
    const receipt = await this.publicClient.waitForTransactionReceipt({ hash, confirmations: 1, timeout: 60_000 })
      .catch(() => { throw new Error(`Transaction ${hash} confirmation is unresolved; query receipt with this hash before retrying`); });
    await this.assertDeployment();
    if (receipt.status !== 'success') throw new Error(`Transaction ${hash} reverted`);
    const block = await this.publicClient.getBlock({ blockNumber: receipt.blockNumber });
    if (block.hash !== receipt.blockHash) throw new Error('Transaction receipt is not in the canonical chain');
    if (!receipt.to || (!sameAddress(receipt.to, this.manifest.escrowAddress) && !sameAddress(receipt.to, this.manifest.tokenAddress))) {
      throw new Error('Receipt target is outside the deployment allowlist');
    }
    if (typeof submission !== 'string' && (!sameAddress(receipt.from, submission.from) || !sameAddress(receipt.to, submission.to))) {
      throw new Error('Receipt sender or target does not match the submission');
    }
    return receipt;
  }

  #escrowCall(functionName: string, args: readonly unknown[]) {
    return this.sendContractCall({ to: this.manifest.escrowAddress, data: encodeFunctionData({ abi: this.#abis.escrow, functionName, args }) });
  }
  createJob(options: { expiredAt: bigint; description: Hex; provider?: Address; evaluator?: Address }): Promise<TxSubmission> {
    return this.#escrowCall('createJob', [options.provider ?? this.manifest.roles.provider, options.evaluator ?? this.manifest.roles.evaluator,
      options.expiredAt, options.description, zeroAddress, '0x']);
  }
  setProvider(jobId: bigint, provider = this.manifest.roles.provider) { return this.#escrowCall('setProvider', [jobId, provider, '0x']); }
  setBudget(jobId: bigint, amount: bigint) { return this.#escrowCall('setBudget', [jobId, amount, '0x']); }
  async approve(jobId: bigint) {
    const job = await this.getJob(jobId);
    return this.sendContractCall({ to: this.manifest.tokenAddress, jobId,
      data: encodeFunctionData({ abi: this.#abis.token, functionName: 'approve', args: [this.manifest.escrowAddress, job.budget] }) });
  }
  async fund(jobId: bigint, expectedBudget?: bigint) {
    return this.#escrowCall('fund', [jobId, expectedBudget ?? (await this.getJob(jobId)).budget, '0x']);
  }
  submit(jobId: bigint, deliverable: Hex) { return this.#escrowCall('submit', [jobId, deliverable, '0x']); }
  complete(jobId: bigint, reason: Hex) { return this.#escrowCall('complete', [jobId, reason, '0x']); }
  reject(jobId: bigint, reason: Hex) { return this.#escrowCall('reject', [jobId, reason, '0x']); }
  claimRefund(jobId: bigint) { return this.#escrowCall('claimRefund', [jobId]); }
}
