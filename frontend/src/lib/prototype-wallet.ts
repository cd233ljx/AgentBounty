import { createPublicClient, createWalletClient, custom, decodeEventLog, decodeFunctionData, http, keccak256,
  type Address, type EIP1193Provider, type Hash, type Hex, zeroAddress } from "viem";
import { foundry } from "viem/chains";
import type { Preparation, PrototypeConfig } from "./prototype-api";

export type InjectedWallet = EIP1193Provider & {
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, listener: (...args: unknown[]) => void) => void;
  isAgentBountyTestWallet?: boolean;
};
export type CreationStepName = "create" | "budget" | "approve" | "fund";
export interface CreationStep {
  name: CreationStepName; status: "ready" | "pending" | "confirmed" | "reverted";
  hash?: Hash; blockNumber?: string; error?: string; nonce?: string; intentBlock?: string;
}
export interface CreationJournal {
  schemaVersion: "agentbounty.wallet.creation.v1"; environmentId: string; escrowAddress: string;
  client: Address; preparation: Preparation; jobId?: string; createdAt: string; updatedAt: string;
  steps: CreationStep[];
}
const STEP_NAMES: CreationStepName[] = ["create", "budget", "approve", "fund"];
export const STEP_LABELS: Record<CreationStepName, string> = {
  create: "创建链上任务", budget: "设置任务预算", approve: "授权 BOUNTY", fund: "托管任务资金",
};
export function browserWallet(): InjectedWallet | null {
  return (window as unknown as { ethereum?: InjectedWallet }).ethereum ?? null;
}

export function watchWallet(
  wallet: InjectedWallet,
  update: (identity: Partial<{ address: Address | null; chainId: number | null }>) => void,
) {
  let accountRevision = 0;
  let chainRevision = 0;

  const readAccounts = async (eventAccounts?: unknown) => {
    const revision = ++accountRevision;
    const accounts = Array.isArray(eventAccounts) ? eventAccounts
      : await wallet.request({ method: "eth_accounts" }).catch(() => []);
    if (revision === accountRevision) update({ address: accounts[0] ?? null });
  };
  const readChain = async (eventChain?: unknown) => {
    const revision = ++chainRevision;
    const chain = typeof eventChain === "string" ? eventChain
      : await wallet.request({ method: "eth_chainId" }).catch(() => undefined);
    const chainId = Number(chain);
    if (revision === chainRevision) update({ chainId: Number.isSafeInteger(chainId) ? chainId : null });
  };
  const refresh = () => {
    void readAccounts();
    void readChain();
  };
  const invalidateReads = () => {
    accountRevision++;
    chainRevision++;
  };
  const disconnect = () => {
    invalidateReads();
    update({ address: null, chainId: null });
  };

  wallet.on?.("accountsChanged", readAccounts);
  wallet.on?.("chainChanged", readChain);
  wallet.on?.("connect", refresh);
  wallet.on?.("disconnect", disconnect);
  return {
    refresh,
    stop() {
      invalidateReads();
      wallet.removeListener?.("accountsChanged", readAccounts);
      wallet.removeListener?.("chainChanged", readChain);
      wallet.removeListener?.("connect", refresh);
      wallet.removeListener?.("disconnect", disconnect);
    },
  };
}

export function walletError(error: unknown): string {
  const candidate = error as { code?: number; message?: string; shortMessage?: string; cause?: { code?: number } };
  if (candidate?.code === 4001 || candidate?.cause?.code === 4001 || /reject|denied|拒绝/i.test(candidate?.message ?? "")) {
    return "你已取消钱包签名，尚未发送新的交易。已确认的步骤仍保留，可以继续。";
  }
  return (candidate?.shortMessage ?? candidate?.message ?? "操作未完成，请重试。").slice(0, 220);
}
export async function connectWallet(wallet: InjectedWallet, reselect: boolean): Promise<Address> {
  if (reselect) {
    try {
      await wallet.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
    } catch (caught) {
      const code = (caught as { code?: number } | null)?.code;
      if (code === 4200 || code === -32601 || code === -32004) {
        throw new Error("请在钱包扩展的当前站点权限里选择要连接的账户。");
      }
      if (code === 4001) throw new Error("已取消钱包账户选择。");
      throw caught;
    }
  }
  const accounts = await wallet.request({ method: reselect ? "eth_accounts" : "eth_requestAccounts" });
  const address = accounts[0];
  if (!address) throw new Error("钱包没有可用账户。");
  return address;
}
export async function checkWallet(wallet: InjectedWallet, account: Address): Promise<void> {
  const chainId = await wallet.request({ method: "eth_chainId" });
  if (Number(chainId) !== 31337) throw new Error("当前钱包网络不匹配，请切换至本地 Anvil 31337。");
  const accounts = await wallet.request({ method: "eth_accounts" });
  if (!accounts.some((item) => item.toLowerCase() === account.toLowerCase())) {
    throw new Error("钱包账户已变化，请重新连接后继续。");
  }
}
export async function signWalletMessage(wallet: InjectedWallet, account: Address, message: string): Promise<Hex> {
  await checkWallet(wallet, account);
  const client = createWalletClient({ account, chain: foundry, transport: custom(wallet) });
  return client.signMessage({ account, message });
}
export function localPublicClient(config: PrototypeConfig) {
  return createPublicClient({ chain: foundry, transport: http(config.deployment.rpcPublicUrl, { retryCount: 0 }) });
}
export async function verifyDeployment(config: PrototypeConfig): Promise<void> {
  const client = localPublicClient(config);
  const [chain, genesis, deployed, escrow, token] = await Promise.all([
    client.getChainId(), client.getBlock({ blockNumber: BigInt(0) }),
    client.getBlock({ blockNumber: BigInt(config.deployment.deployBlock) }),
    client.getCode({ address: config.deployment.escrowAddress }),
    client.getCode({ address: config.deployment.tokenAddress }),
  ]);
  if (chain !== 31337 || genesis.hash !== config.deployment.genesisHash || deployed.hash !== config.deployment.deployBlockHash ||
      !escrow || !token || keccak256(escrow) !== config.deployment.escrowRuntimeCodeHash ||
      keccak256(token) !== config.deployment.tokenRuntimeCodeHash) {
    throw new Error("本地部署身份校验失败。当前链与任务记录不一致，已停止操作。");
  }
}
function journalKey(config: PrototypeConfig, address: Address): string {
  return `agentbounty:creation:v1:${config.deployment.environmentId}:${config.deployment.escrowAddress.toLowerCase()}:${address.toLowerCase()}`;
}
export function readCreation(config: PrototypeConfig, address: Address): CreationJournal | null {
  const raw = localStorage.getItem(journalKey(config, address));
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as CreationJournal;
    if (value.schemaVersion !== "agentbounty.wallet.creation.v1" || value.environmentId !== config.deployment.environmentId ||
        value.escrowAddress.toLowerCase() !== config.deployment.escrowAddress.toLowerCase() ||
        value.client.toLowerCase() !== address.toLowerCase() || !Array.isArray(value.steps) || value.steps.length !== 4 ||
        value.steps.some((step, index) => step.name !== STEP_NAMES[index])) throw new Error("Invalid journal");
    return value;
  } catch { throw new Error("浏览器中的创建记录无法读取。请先导出记录并核对链上交易。"); }
}
export function saveCreation(config: PrototypeConfig, journal: CreationJournal): CreationJournal {
  const next = { ...journal, updatedAt: new Date().toISOString() };
  localStorage.setItem(journalKey(config, journal.client), JSON.stringify(next));
  return next;
}
export function newCreation(config: PrototypeConfig, account: Address, preparation: Preparation): CreationJournal {
  return saveCreation(config, {
    schemaVersion: "agentbounty.wallet.creation.v1", environmentId: config.deployment.environmentId,
    escrowAddress: config.deployment.escrowAddress, client: account, preparation,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    steps: STEP_NAMES.map((name) => ({ name, status: "ready" })),
  });
}
export function clearCreation(config: PrototypeConfig, account: Address): void {
  const existing = readCreation(config, account);
  if (existing && (existing.steps.some((step) => step.status === "pending") ||
      (existing.steps.some((step) => step.hash) && existing.steps.some((step) => step.status !== "confirmed")))) {
    throw new Error("链上创建已开始，请先完成原任务的交易步骤；当前恢复记录不能清除。");
  }
  localStorage.removeItem(journalKey(config, account));
}
export async function confirmCreationStep(config: PrototypeConfig, original: CreationJournal): Promise<CreationJournal> {
  const journal = structuredClone(original);
  const step = journal.steps.find((item) => item.status !== "confirmed");
  if (!step) return journal;
  const client = localPublicClient(config);
  try {
    await verifyDeployment(config);
    if (!step.hash) {
      if (step.status !== "pending" || !step.nonce || !step.intentBlock) return journal;
      const head = await client.getBlockNumber(); const first = BigInt(step.intentBlock);
      if (head - first > BigInt(128)) throw new Error("原交易等待时间较长。请在钱包中核对记录，当前创建步骤不会重复发送。");
      for (let number = first; number <= head; number += BigInt(1)) {
        const block = await client.getBlock({ blockNumber: number, includeTransactions: true });
        const transaction = block.transactions.find((item) => item.from.toLowerCase() === journal.client.toLowerCase() && String(item.nonce) === step.nonce);
        if (transaction) { step.hash = transaction.hash; break; }
      }
      if (!step.hash) throw new Error("尚未找到原钱包请求的链上结果。请先检查钱包记录，再查询；当前步骤不会重复发送。");
      saveCreation(config, journal);
    }
    const receipt = await client.waitForTransactionReceipt({ hash: step.hash, timeout: 20_000, pollingInterval: 750 });
    step.blockNumber = receipt.blockNumber.toString();
    if (receipt.status !== "success") {
      step.status = "reverted";
      step.error = "该交易已回滚。保留原交易哈希，请核对原因后另行处理。";
      return saveCreation(config, journal);
    }
    if (receipt.from.toLowerCase() !== journal.client.toLowerCase()) throw new Error("交易发送者与创建记录不一致。");
    const expected = step.name === "approve" ? config.deployment.tokenAddress : config.deployment.escrowAddress;
    if (receipt.to?.toLowerCase() !== expected.toLowerCase()) throw new Error("交易目标与创建记录不一致。");
    const transaction = await client.getTransaction({ hash: step.hash });
    if (transaction.from.toLowerCase() !== journal.client.toLowerCase() || transaction.to?.toLowerCase() !== expected.toLowerCase() || transaction.value !== BigInt(0)) {
      throw new Error("原交易的发送者、目标或金额不匹配，无法继续恢复。");
    }
    if (step.nonce !== undefined && String(transaction.nonce) !== step.nonce) throw new Error("原交易 nonce 与创建记录不一致。");
    const decodedInput = decodeFunctionData({ abi: step.name === "approve" ? config.abis.token : config.abis.escrow, data: transaction.input });
    const args = decodedInput.args as readonly unknown[] | undefined;
    const preparation = journal.preparation;
    const expectedFunction = { create: "createJob", budget: "setBudget", approve: "approve", fund: "fund" }[step.name];
    const expectedArgs = step.name === "create"
      ? [preparation.provider, preparation.evaluator, preparation.expiredAt, preparation.descriptionCommitment, zeroAddress, "0x"]
      : step.name === "approve" ? [config.deployment.escrowAddress, preparation.budgetBaseUnits]
        : [journal.jobId, preparation.budgetBaseUnits, "0x"];
    if (decodedInput.functionName !== expectedFunction || !args || args.length !== expectedArgs.length ||
        args.some((value, index) => String(value).toLowerCase() !== String(expectedArgs[index]).toLowerCase())) {
      throw new Error("原交易输入不匹配当前步骤、任务编号或任务承诺，恢复已暂停。");
    }
    if (step.name === "create") {
      for (const log of receipt.logs) {
        if (log.address.toLowerCase() !== config.deployment.escrowAddress.toLowerCase()) continue;
        try {
          const decoded = decodeEventLog({ abi: config.abis.escrow, data: log.data, topics: log.topics });
          if (decoded.eventName === "JobCreated") {
            const eventArgs = decoded.args as unknown as { jobId?: bigint };
            if (eventArgs.jobId !== undefined) journal.jobId = String(eventArgs.jobId);
          }
        } catch { /* Only the escrow's JobCreated event determines the task identifier. */ }
      }
      if (!journal.jobId) throw new Error("回执未包含可核对的 JobCreated 事件。");
    }
    step.status = "confirmed";
    delete step.error;
  } catch (error) {
    step.status = "pending";
    step.error = /timed? ?out|timeout/i.test(walletError(error))
      ? "原交易尚未确认。请使用“查询原交易”继续核对，勿重复发送。" : walletError(error);
  }
  return saveCreation(config, journal);
}
export async function sendCreationStep(input: {
  config: PrototypeConfig; wallet: InjectedWallet; account: Address; journal: CreationJournal;
  onSaved: (journal: CreationJournal) => void;
}): Promise<CreationJournal> {
  const { config, wallet, account } = input;
  await checkWallet(wallet, account);
  await verifyDeployment(config);
  if (account.toLowerCase() !== config.roles.client.toLowerCase() || input.journal.client.toLowerCase() !== account.toLowerCase()) {
    throw new Error("创建与资助需要连接本地需求方账户。");
  }
  const journal = structuredClone(input.journal);
  const step = journal.steps.find((item) => item.status !== "confirmed");
  if (!step) return journal;
  if (step.hash || step.status === "pending" || step.status === "reverted") {
    return confirmCreationStep(config, journal);
  }
  const preparation = journal.preparation;
  const publicClient = localPublicClient(config);
  const block = await publicClient.getBlock();
  if (BigInt(preparation.expiredAt) <= block.timestamp) throw new Error("任务的链上期限已过，请核对任务状态后处理。");
  if (step.name !== "create") {
    const current = await publicClient.readContract({ address: config.deployment.escrowAddress,
      abi: config.abis.escrow, functionName: "getJob", args: [BigInt(journal.jobId ?? "0")] }) as {
        client: string; provider: string; evaluator: string; budget: bigint; expiredAt: bigint; description: string; status: number;
      };
    if (current.client.toLowerCase() !== account.toLowerCase() || current.provider.toLowerCase() !== preparation.provider.toLowerCase() ||
        current.evaluator.toLowerCase() !== preparation.evaluator.toLowerCase() || current.description !== preparation.descriptionCommitment ||
        current.expiredAt !== BigInt(preparation.expiredAt) || Number(current.status) !== 0) {
      throw new Error("链上任务的角色、承诺、期限或状态发生变化，已停止发送交易。");
    }
    if (step.name !== "budget" && current.budget !== BigInt(preparation.budgetBaseUnits)) throw new Error("当前链上预算与已确认预算不一致。");
    if (step.name === "fund") {
      const [allowance, balance] = await Promise.all([
        publicClient.readContract({ address: config.deployment.tokenAddress, abi: config.abis.token, functionName: "allowance", args: [account, config.deployment.escrowAddress] }),
        publicClient.readContract({ address: config.deployment.tokenAddress, abi: config.abis.token, functionName: "balanceOf", args: [account] }),
      ]);
      if (BigInt(allowance as bigint) < BigInt(preparation.budgetBaseUnits)) throw new Error("BOUNTY 授权额度不足，请核对原授权交易。");
      if (BigInt(balance as bigint) < BigInt(preparation.budgetBaseUnits)) throw new Error("需求方 BOUNTY 余额不足，尚未发送资助交易。");
    }
  }
  const client = createWalletClient({ account, chain: foundry, transport: custom(wallet) });
  const id = BigInt(journal.jobId ?? "0");
  const amount = BigInt(preparation.budgetBaseUnits);
  const nonce = await publicClient.getTransactionCount({ address: account, blockTag: "pending" });
  step.nonce = String(nonce); step.intentBlock = block.number.toString(); step.status = "pending";
  // An interrupted wallet RPC may have broadcast without returning a hash. Preserve its nonce and intent first.
  const intent = saveCreation(config, journal); input.onSaved(intent);
  let hash: Hash;
  try {
    hash = step.name === "create"
    ? await client.writeContract({ account, nonce, address: config.deployment.escrowAddress, abi: config.abis.escrow,
        functionName: "createJob", args: [preparation.provider, preparation.evaluator, BigInt(preparation.expiredAt),
          preparation.descriptionCommitment, zeroAddress, "0x"] })
    : step.name === "budget"
      ? await client.writeContract({ account, nonce, address: config.deployment.escrowAddress, abi: config.abis.escrow,
          functionName: "setBudget", args: [id, amount, "0x"] })
      : step.name === "approve"
        ? await client.writeContract({ account, nonce, address: config.deployment.tokenAddress, abi: config.abis.token,
            functionName: "approve", args: [config.deployment.escrowAddress, amount] })
        : await client.writeContract({ account, nonce, address: config.deployment.escrowAddress, abi: config.abis.escrow,
            functionName: "fund", args: [id, amount, "0x"] });
  } catch (error) {
    const message = walletError(error);
    if (message.startsWith("你已取消钱包签名")) {
      step.status = "ready"; delete step.nonce; delete step.intentBlock;
    }
    step.error = message; input.onSaved(saveCreation(config, journal)); throw error;
  }
  step.hash = hash;
  step.status = "pending";
  // Persist before any receipt wait: a reload resumes this hash rather than sending another transaction.
  const saved = saveCreation(config, journal);
  input.onSaved(saved);
  return confirmCreationStep(config, saved);
}
