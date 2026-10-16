"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { JOB_STATES, STATE_LABELS, formatBounty, type Balances, type LocalJob } from "@/lib/local-demo";
import { apiGet, apiSigned, assertPrototypeConfig, type AgentDetails, type AgentSummary,
  type JobDetails, type JobsResponse, type Preparation, type PrototypeConfig, type PrototypeRun,
  type RuntimeEvent } from "@/lib/prototype-api";
import { browserWallet, clearCreation, confirmCreationStep, connectWallet, newCreation, readCreation,
  sendCreationStep, STEP_LABELS, walletError, type CreationJournal, type InjectedWallet } from "@/lib/prototype-wallet";
import { localPublicClient } from "@/lib/prototype-wallet";
import { runControlState } from "@/lib/prototype-view-state";
import "./prototype.css";

type View = "jobs" | "create" | "job" | "agents" | "agent" | "run" | "evidence" | "demo";
type WalletState = { provider: InjectedWallet | null; address: Address | null; chainId: number | null; testWallet: boolean };
type Connection = { wallet: WalletState; config: PrototypeConfig };
const ROLE_NAMES: Record<string, string> = { client: "需求方", provider: "服务方", evaluator: "验收者", treasury: "平台金库" };
const STAGE_NAMES: Record<string, string> = {
  PREPARED: "任务已准备", RUNNING: "执行中", GENERATING: "生成候选代码", PUBLIC_TESTING: "公开测试",
  SUBMITTING: "提交交付物", EVALUATING: "独立验收", SETTLING: "结算中", COMPLETED: "执行完成",
  CANCELLED: "已取消", PAUSED: "已暂停", PASS: "执行完成", FAIL: "执行暂停", IN_PROGRESS: "执行中",
  Cancelled: "已取消", Fault: "执行暂停", Preparing: "任务准备", Generating: "生成候选代码",
  PublicTesting: "公开测试", Evaluating: "独立验收", Completed: "已完成结算", Rejected: "已拒绝并退款",
};

function short(value: string | undefined, size = 8): string {
  return value ? `${value.slice(0, size)}…${value.slice(-6)}` : "—";
}
function when(value: string | number | undefined): string {
  if (value === undefined) return "—";
  const date = new Date(typeof value === "string" && /^\d+$/.test(value) ? Number(value) * 1000 : value);
  return Number.isNaN(date.valueOf()) ? "—" : date.toLocaleString("zh-CN", { hour12: false });
}
function title(job: LocalJob, config: PrototypeConfig): string {
  const indexed = job as LocalJob & { title?: string; templateId?: string };
  return indexed.title ?? job.run?.title ?? config.templates?.find((item) => item.id === (indexed.templateId ?? job.run?.templateId))?.title ?? `链上任务 #${job.jobId}`;
}
function jobMode(job: LocalJob): "live" | "scripted" | undefined {
  return (job as LocalJob & { mode?: "live" | "scripted" }).mode ?? job.run?.mode;
}
function State({ job }: { job: LocalJob }) {
  return <span className={`prototype-state state-${job.status.toLowerCase()}`} data-status={job.status}>{STATE_LABELS[job.status] ?? job.status}</span>;
}
function AddressText({ value, compact = false }: { value: string; compact?: boolean }) {
  return <span className="prototype-hash" title={value}>{compact ? short(value) : value}</span>;
}
function Notice({ text, error = false }: { text: string; error?: boolean }) {
  return <div className={`prototype-notice ${error ? "is-error" : ""}`} role={error ? "alert" : "status"}>{text}</div>;
}
function useResource<T>(path: string | null, refreshKey: string | number = 0) {
  const key = `${path ?? ""}:${refreshKey}`;
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null; loading: boolean }>({ key: "", data: null, error: null, loading: true });
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    apiGet<T>(path, controller.signal).then((data) => {
      if (!controller.signal.aborted) setState({ key, data, error: null, loading: false });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setState({ key, data: null, error: walletError(error), loading: false });
    });
    return () => controller.abort();
  }, [path, key]);
  return state.key === key ? state : { data: null, error: null, loading: !!path };
}
function ResourceState({ loading, error, empty }: { loading: boolean; error: string | null; empty?: boolean }) {
  if (error) return <Notice text={error} error />;
  if (loading) return <p className="prototype-muted" role="status">正在读取本地链上数据…</p>;
  if (empty) return <p className="prototype-empty">暂时没有符合条件的记录。</p>;
  return null;
}
function downloadJson(name: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2) + "\n"], { type: "application/json" }));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PrototypeNavigation() {
  return <nav className="prototype-local-nav" aria-label="本地产品导航"><Link href="/jobs">任务市场</Link>
    <Link href="/create">创建任务</Link><Link href="/agents">服务目录</Link><Link href="/demo">运行模式</Link>
    <Link href="/local">链上工作台</Link></nav>;
}

export function PrototypeApp({ view, id }: { view: View; id?: string }) {
  const resource = useResource<PrototypeConfig>("/config");
  const [wallet, setWallet] = useState<WalletState>({ provider: null, address: null, chainId: null, testWallet: false });
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  useEffect(() => {
    const provider = browserWallet();
    if (!provider) return;
    let active = true;
    const read = async () => {
      try {
        const [accounts, chain] = await Promise.all([provider.request({ method: "eth_accounts" }), provider.request({ method: "eth_chainId" })]);
        if (active) setWallet({ provider, address: accounts[0] ?? null, chainId: Number(chain), testWallet: !!provider.isAgentBountyTestWallet });
      } catch { if (active) setWallet({ provider, address: null, chainId: null, testWallet: !!provider.isAgentBountyTestWallet }); }
    };
    const changed = () => { void read(); };
    void read(); provider.on?.("accountsChanged", changed); provider.on?.("chainChanged", changed);
    return () => { active = false; provider.removeListener?.("accountsChanged", changed); provider.removeListener?.("chainChanged", changed); };
  }, []);
  const config = resource.data;
  let configError: string | null = null;
  if (config) { try { assertPrototypeConfig(config); } catch (caught) { configError = walletError(caught); } }
  const role = config && wallet.address ? Object.entries(config.roles).find(([, address]) => address.toLowerCase() === wallet.address?.toLowerCase())?.[0] : undefined;
  const connect = async () => {
    setError(null); setConnecting(true);
    try {
      const provider = browserWallet();
      if (!provider) throw new Error("未检测到浏览器钱包。请在钱包扩展中配置 http://127.0.0.1:8545、链 ID 31337。");
      const address = await connectWallet(provider);
      const chain = await provider.request({ method: "eth_chainId" });
      setWallet({ provider, address, chainId: Number(chain), testWallet: !!provider.isAgentBountyTestWallet });
    } catch (caught) { setError(walletError(caught)); } finally { setConnecting(false); }
  };
  const selected = view === "job" || view === "run" || view === "evidence" ? "jobs" : view === "agent" ? "agents" : view;
  return <div className="prototype-app">
    <header className="prototype-header"><Link href="/jobs" className="prototype-brand">AgentBounty<span>交付有凭据，结算有依据</span></Link>
      <nav aria-label="主导航">{([["jobs", "/jobs", "任务市场"], ["create", "/create", "创建任务"], ["agents", "/agents", "服务目录"], ["demo", "/demo", "运行模式"], ["local", "/local", "链上工作台"]] as const).map(([key, href, label]) => <Link href={href} key={key} aria-current={selected === key ? "page" : undefined}>{label}</Link>)}</nav>
      <div className="prototype-wallet"><span className="prototype-network">Anvil · 31337</span><button data-testid="connect-wallet" onClick={connect} disabled={connecting}>{connecting ? "连接中…" : wallet.address ? `${ROLE_NAMES[role ?? ""] ?? "账户"} ${short(wallet.address, 6)}` : "连接钱包"}</button></div>
    </header>
    {wallet.testWallet && <div className="prototype-test-wallet">自动化测试注入钱包 · 公有开发账户 · 真实本地链交易</div>}
    {wallet.address && wallet.chainId !== 31337 && <Notice text="钱包网络不匹配。请切换至 Anvil 31337 后继续；已保存的交易记录仍可查询。" error />}
    {error && <Notice text={error} error />}
    <ResourceState loading={resource.loading} error={resource.error ?? configError} />
    {config && !configError && <div className="prototype-content" data-testid={`prototype-${view}`}>
      {view === "jobs" && <Market config={config} />}
      {view === "create" && <CreateTask key={wallet.address ?? "disconnected"} config={config} wallet={wallet} />}
      {view === "job" && id && <TaskDetails config={config} wallet={wallet} id={id} />}
      {view === "agents" && <Agents config={config} />}
      {view === "agent" && id && <AgentHistory config={config} id={id} />}
      {view === "run" && id && <RunPage key={id} config={config} wallet={wallet} id={id} />}
      {view === "evidence" && id && <EvidencePage config={config} id={id} />}
      {view === "demo" && <DemoPage config={config} />}
    </div>}
    <footer className="prototype-footer">本地原型 · BOUNTY 为无价值测试资产{config && <span>环境 {short(config.deployment.environmentId)} · 合约 {short(config.deployment.escrowAddress)}</span>}</footer>
  </div>;
}

function PageIntro({ eyebrow, title: heading, description, children }: { eyebrow: string; title: string; description: string; children?: React.ReactNode }) {
  return <div className="prototype-intro"><div><p className="prototype-eyebrow">{eyebrow}</p><h1>{heading}</h1><p>{description}</p></div>{children}</div>;
}
function Market({ config }: { config: PrototypeConfig }) {
  const [status, setStatus] = useState(""); const [cursor, setCursor] = useState(""); const [query, setQuery] = useState("");
  const [refresh, setRefresh] = useState(0);
  const resource = useResource<JobsResponse>(`/relay/jobs?limit=24${status ? `&status=${status}` : ""}${cursor ? `&cursor=${cursor}` : ""}`, refresh);
  const jobs = resource.data?.jobs.filter((job) => `${job.jobId} ${title(job, config)} ${job.client} ${job.provider}`.toLowerCase().includes(query.toLowerCase())) ?? [];
  return <><PageIntro eyebrow="TASK MARKET" title="把需求交给可靠的执行者" description="浏览链上任务，查看托管状态、交付进度和可核对的验收记录。"><Link className="prototype-button" href="/create">＋ 创建任务</Link></PageIntro>
    <section className="prototype-toolbar" aria-label="任务筛选"><label>任务状态<select data-testid="status-filter" value={status} onChange={(event) => { setStatus(event.target.value); setCursor(""); }}><option value="">全部状态</option>{JOB_STATES.map((item) => <option value={item} key={item}>{STATE_LABELS[item]}</option>)}</select></label>
      <label className="prototype-search">搜索当前页<input data-testid="job-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="任务编号、名称或地址" /></label>
      <button className="secondary" onClick={() => setRefresh((value) => value + 1)}>刷新数据</button></section>
    {resource.data?.sync && <div className="prototype-sync">索引已同步至区块 <b>{resource.data.sync.blockNumber}</b><span>{when(resource.data.sync.updatedAt)}</span><AddressText value={resource.data.sync.blockHash} compact /></div>}
    <ResourceState loading={resource.loading} error={resource.error} empty={!resource.loading && jobs.length === 0} />
    <div className="prototype-job-grid">{jobs.map((job) => <Link className="prototype-job-card" data-testid={`job-${job.jobId}`} href={`/jobs/${job.jobId}`} key={job.jobId}>
      <div className="prototype-row"><span className="prototype-muted">TASK #{job.jobId}</span><State job={job} /></div><h2>{title(job, config)}</h2>
      <div className="prototype-card-budget">{formatBounty(job.budgetBaseUnits)} <span>{config.token.symbol}</span></div>
      <dl><div><dt>服务方</dt><dd><AddressText value={job.provider} compact /></dd></div><div><dt>验收者</dt><dd><AddressText value={job.evaluator} compact /></dd></div><div><dt>期限</dt><dd>{when(job.expiredAt)}</dd></div></dl>
      <div className="prototype-card-bottom"><span>{jobMode(job) ? `${jobMode(job) === "live" ? "真实模型" : "脚本回归"} · 查看运行证据` : "等待执行记录"}</span><span>查看任务 →</span></div>
    </Link>)}</div>
    <div className="prototype-pagination">{cursor && <button className="secondary" onClick={() => setCursor("")}>回到首页</button>}{resource.data?.nextCursor && <button className="secondary" onClick={() => setCursor(resource.data!.nextCursor!)}>下一页</button>}</div>
  </>;
}

function CreateTask({ config, wallet }: Connection) {
  const [templateId, setTemplateId] = useState(config.templates?.[0]?.id ?? "");
  const [expirySeconds, setExpirySeconds] = useState("3600");
  const [initial] = useState(() => {
    try { return { journal: wallet.address ? readCreation(config, wallet.address) : null, error: null }; }
    catch (caught) { return { journal: null, error: walletError(caught) }; }
  });
  const [journal, setJournal] = useState<CreationJournal | null>(initial.journal);
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(initial.error);
  const clientConnected = !!wallet.provider && wallet.chainId === 31337 && wallet.address?.toLowerCase() === config.roles.client.toLowerCase();
  const prepare = async () => {
    if (!wallet.provider || !wallet.address || !clientConnected) return;
    setBusy(true); setError(null);
    try {
      if (!templateId || !config.templates?.some((item) => item.id === templateId)) throw new Error("请先选择有效任务模板。");
      const requestId = crypto.randomUUID();
      const block = await localPublicClient(config).getBlock();
      const data = { templateId, provider: config.roles.provider, evaluator: config.roles.evaluator,
        budgetBaseUnits: "100000000", expiredAt: String(block.timestamp + BigInt(expirySeconds)), requestId };
      const preparation = await apiSigned<Preparation>({ path: "/tasks/prepare", action: "tasks.prepare", jobId: "0", data,
        wallet: wallet.provider, address: wallet.address, config });
      if (preparation.client.toLowerCase() !== wallet.address.toLowerCase() || preparation.provider.toLowerCase() !== config.roles.provider.toLowerCase() ||
          preparation.evaluator.toLowerCase() !== config.roles.evaluator.toLowerCase() || preparation.budgetBaseUnits !== "100000000" ||
          preparation.templateId !== templateId || !preparation.descriptionCommitment) throw new Error("任务准备结果与所选参数不一致。");
      setJournal(newCreation(config, wallet.address, preparation));
    } catch (caught) { setError(walletError(caught)); } finally { setBusy(false); }
  };
  const advance = async () => {
    if (!journal || !wallet.address || !wallet.provider) return;
    setBusy(true); setError(null);
    try { const next = await sendCreationStep({ config, wallet: wallet.provider, account: wallet.address, journal, onSaved: setJournal }); setJournal(next); }
    catch (caught) { setError(walletError(caught)); } finally { setBusy(false); }
  };
  const queryReceipt = async () => {
    if (!journal) return;
    setBusy(true); setError(null);
    try { setJournal(await confirmCreationStep(config, journal)); } catch (caught) { setError(walletError(caught)); } finally { setBusy(false); }
  };
  const next = journal?.steps.find((step) => step.status !== "confirmed");
  const done = journal && !next;
  const template = config.templates?.find((item) => item.id === (journal?.preparation.templateId ?? templateId));
  return <><PageIntro eyebrow="CREATE A TASK" title="从明确的需求开始" description="选择可复核的代码修复任务，确认执行与验收角色，再由需求方钱包逐步完成资金托管。" />
    {!clientConnected && <Notice text="请连接本地需求方钱包后准备任务。服务方与验收者使用独立的公有开发账户。" />}
    {error && <Notice text={error} error />}
    <div className="prototype-columns"><section className="prototype-panel"><h2>任务与参与方</h2>
      <label className="prototype-field">任务模板<select data-testid="task-template" disabled={!!journal || busy} value={templateId} onChange={(event) => setTemplateId(event.target.value)}><option value="" disabled>选择任务</option>{config.templates?.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}</select><span>{template?.description ?? "模板由本地服务读取，暂无可用模板时不能创建。"}</span></label>
      <div className="prototype-form-grid"><label className="prototype-field">预算<input value="100 BOUNTY" readOnly /><span>可复现实验使用固定预算。</span></label><label className="prototype-field">完成期限<select data-testid="task-expiry" value={expirySeconds} disabled={!!journal || busy} onChange={(event) => setExpirySeconds(event.target.value)}><option value="1800">30 分钟</option><option value="3600">1 小时</option><option value="86400">24 小时</option></select></label></div>
      <dl className="prototype-address-list">{(["client", "provider", "evaluator"] as const).map((role) => <div key={role}><dt>{ROLE_NAMES[role]}</dt><dd><AddressText value={config.roles[role]} /></dd></div>)}</dl>
      {!journal && <button data-testid="prepare-task" disabled={busy || !clientConnected || !templateId} onClick={prepare}>{busy ? "等待钱包签名…" : "签名并准备任务"}</button>}
      {journal && <div className="prototype-prepared"><h3>已冻结的任务输入</h3><p>准备编号 <AddressText value={journal.preparation.preparationId} compact /></p><p>任务清单 CID <AddressText value={journal.preparation.taskManifestCid} /></p><p>描述承诺 <AddressText value={journal.preparation.descriptionCommitment} /></p><p>链上期限 {when(journal.preparation.expiredAt)}</p><button className="secondary" onClick={() => downloadJson("agentbounty-creation-record.json", journal)}>导出恢复记录</button></div>}
    </section><section className="prototype-panel" data-testid="creation-receipts"><div className="prototype-row"><h2>钱包交易进度</h2><span className="prototype-muted">每一步独立确认</span></div>
      <ol className="prototype-steps">{(["create", "budget", "approve", "fund"] as const).map((name, index) => {
        const step = journal?.steps[index];
        return <li key={name} data-testid={`creation-${name}`} data-step-status={step?.status ?? "ready"}><span className={`prototype-step-number ${step?.status === "confirmed" ? "confirmed" : ""}`}>{step?.status === "confirmed" ? "✓" : index + 1}</span><div><h3>{STEP_LABELS[name]}</h3><p>{step?.status === "confirmed" ? `已确认 · 区块 ${step.blockNumber}` : step?.status === "pending" ? step.hash ? "已发送，等待原交易回执" : "等待钱包结果，尚未获得交易哈希" : step?.status === "reverted" ? "交易回滚" : "等待前一步完成"}</p>{step?.hash && <AddressText value={step.hash} />}{step?.error && <p className="prototype-error-text">{step.error}</p>}</div></li>;
      })}</ol>
      {done ? <Notice text={`任务 #${journal.jobId} 已完成 100 BOUNTY 资金托管，可交由服务方执行。`} /> : journal && <div className="prototype-actions">{next?.hash || next?.status === "pending" ? <button data-testid="query-receipt" onClick={queryReceipt} disabled={busy}>{busy ? "查询中…" : "查询原交易"}</button> : <button data-testid="next-creation-step" onClick={advance} disabled={busy || !clientConnected}>{busy ? "等待钱包与链上回执…" : `确认：${next ? STEP_LABELS[next.name] : "继续"}`}</button>}</div>}
      {done && <Link className="prototype-button" data-testid="open-created-job" href={`/jobs/${journal.jobId}`}>查看任务 #{journal.jobId} →</Link>}
      {journal && (done || journal.steps.every((step) => step.status === "ready" && !step.hash)) && !busy && <button className="secondary prototype-reset" onClick={() => { try { if (wallet.address) clearCreation(config, wallet.address); setJournal(null); } catch (caught) { setError(walletError(caught)); } }}>{done ? "创建另一项任务" : "放弃准备记录"}</button>}
    </section></div>
  </>;
}

function RunControl({ config, wallet, job, run, onChange }: Connection & { job: LocalJob; run?: PrototypeRun; onChange?: () => void }) {
  const router = useRouter(); const [mode, setMode] = useState<"scripted" | "live">("scripted");
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const providerConnected = wallet.address?.toLowerCase() === job.provider.toLowerCase() && wallet.chainId === 31337;
  const control = async (action: "start" | "cancel" | "resume") => {
    if (!wallet.provider || !wallet.address || !providerConnected) return;
    setBusy(true); setError(null);
    try {
      const requestId = crypto.randomUUID();
      let preparationId: string | undefined;
      if (action === "start") {
        const creation = readCreation(config, config.roles.client);
        if (creation?.jobId === job.jobId) preparationId = creation.preparation.preparationId;
      }
      const data: Record<string, unknown> = action === "start"
        ? { jobId: job.jobId, mode, requestId, ...(preparationId ? { preparationId } : {}) }
        : { requestId };
      const result = await apiSigned<{ runId?: string }>({ path: action === "start" ? "/runs" : `/runs/${run?.runId}/${action}`,
        action: `runs.${action}`, jobId: job.jobId, data, wallet: wallet.provider, address: wallet.address, config });
      if (result.runId && action === "start") router.push(`/runs/${result.runId}`);
      else onChange?.();
    } catch (caught) { setError(walletError(caught)); } finally { setBusy(false); }
  };
  const { recoverable, running, stopping, reverify, canStart } = runControlState(job.status, run);
  return <section className="prototype-panel prototype-run-controls"><h2>执行控制</h2>
    {canStart && <><div className="prototype-mode-options"><label><input type="radio" name={`mode-${job.jobId}`} value="scripted" checked={mode === "scripted"} onChange={() => setMode("scripted")} />脚本回归<span>固定候选代码，执行真实测试与结算</span></label><label><input type="radio" name={`mode-${job.jobId}`} value="live" checked={mode === "live"} onChange={() => setMode("live")} />真实模型<span>调用已配置的模型，可能消耗额度</span></label></div><button data-testid="start-run" disabled={!providerConnected || busy} onClick={() => control("start")}>{busy ? "等待签名…" : mode === "live" ? "签名并启动真实模型" : "签名并启动脚本回归"}</button></>}
    {running && <button data-testid="cancel-run" className="secondary" disabled={!providerConnected || busy || stopping} onClick={() => control("cancel")}>{stopping ? "停止中，等待进程退出…" : "取消本次执行"}</button>}
    {stopping && <p className="prototype-muted" role="status">Worker仍在退出，尚不能恢复。停止完成后可核对原交易。</p>}
    {recoverable && <button data-testid="resume-run" disabled={!providerConnected || busy} onClick={() => control("resume")}>{reverify ? "复核原运行" : "核对原交易并恢复执行"}</button>}
    {reverify && <p className="prototype-small">链上任务已经结束。本操作只复核同一运行的原交易和归档，不创建任务、不追加资助或重复付款。</p>}
    {!providerConnected && (job.status === "Funded" || running || recoverable) && <p className="prototype-muted">执行操作需要连接该任务的服务方钱包。</p>}
    {job.status !== "Funded" && !running && !recoverable && <p className="prototype-muted">当前链上状态为“{STATE_LABELS[job.status]}”。{["Completed", "Rejected", "Expired"].includes(job.status) ? "本任务已结束，可查看证据。" : "完成资金托管后可启动执行。"}</p>}
    <p className="prototype-small">取消会停止尚未提交的计算，不会发起退款；已发送的交易先核对回执，再决定后续步骤。</p>{error && <Notice text={error} error />}
  </section>;
}

function TaskDetails({ config, wallet, id }: Connection & { id: string }) {
  const [refresh, setRefresh] = useState(0); const [tab, setTab] = useState("task");
  const resource = useResource<JobDetails>(`/relay/jobs/${encodeURIComponent(id)}`, refresh);
  const data = resource.data; const run = data?.runs?.at(-1) ?? data?.job.run ?? undefined;
  let task = data?.task ?? null;
  if (!task && data) {
    try { const saved = readCreation(config, config.roles.client); if (saved?.jobId === data.job.jobId) task = saved.preparation.taskManifest ?? null; } catch { /* A chain query remains usable without a browser record. */ }
  }
  return <><PageIntro eyebrow={`TASK #${id}`} title={data ? (typeof data.task?.title === "string" ? data.task.title : run?.title ?? title(data.job, config)) : "任务详情"} description="从任务输入到最终结算，查看这一项交付的完整记录。"><Link className="prototype-button secondary" href={`/evidence/jobs/${id}`}>查看证据与结算 →</Link></PageIntro>
    <ResourceState loading={resource.loading} error={resource.error} />{data && <>
      <section className="prototype-summary"><div><State job={data.job} /><h2>{formatBounty(data.job.budgetBaseUnits)} <small>BOUNTY</small><p>任务预算</p></h2></div><dl><div><dt>需求方</dt><dd><AddressText value={data.job.client} compact /></dd></div><div><dt>服务方</dt><dd><AddressText value={data.job.provider} compact /></dd></div><div><dt>验收者</dt><dd><AddressText value={data.job.evaluator} compact /></dd></div><div><dt>完成期限</dt><dd>{when(data.job.expiredAt)}</dd></div></dl></section>
      <div className="prototype-columns detail-columns"><section className="prototype-panel"><div className="prototype-tabs" role="tablist" aria-label="任务内容">{[["task", "任务输入"], ["source", "候选代码"], ["runs", "运行历史"]].map(([value, label]) => <button role="tab" key={value} id={`prototype-tab-${value}`} aria-controls={`prototype-content-${value}`} aria-selected={tab === value} onClick={() => setTab(value)}>{label}</button>)}</div>
        <div role="tabpanel" id={`prototype-content-${tab}`} aria-labelledby={`prototype-tab-${tab}`}>
          {tab === "task" && <><h3>冻结的任务清单</h3>{task ? <><p>{typeof task.description === "string" ? task.description : "任务内容以冻结清单为准。"}</p><pre className="prototype-code">{JSON.stringify(task, null, 2)}</pre></> : <p className="prototype-muted">暂未找到可验证的任务清单。</p>}<p>链上描述承诺 <AddressText value={data.job.description} /></p></>}
          {tab === "source" && <><h3>候选交付物</h3>{run?.source?.candidate ? <pre className="prototype-code" data-testid="candidate-source"><code>{run.source.candidate}</code></pre> : <p className="prototype-muted">尚未生成候选代码。</p>}{run?.source?.initial && <details><summary>查看原始代码</summary><pre className="prototype-code"><code>{run.source.initial}</code></pre></details>}</>}
          {tab === "runs" && <RunList runs={data.runs ?? []} />}
        </div></section><div><RunControl config={config} wallet={wallet} job={data.job} run={run as PrototypeRun | undefined} onChange={() => setRefresh((value) => value + 1)} />
        {run && <section className="prototype-panel prototype-latest-run"><h2>最近一次运行</h2><p>{run.mode === "live" ? "真实模型" : "脚本回归"} · {STAGE_NAMES[run.status] ?? run.status}</p><p>公开测试 {run.publicTests ? `${run.publicTests.passed}/${run.publicTests.total}` : "尚未完成"}</p><p>独立验收 {run.verification ? `${run.verification.summary.passed}/${run.verification.summary.total}` : "尚未完成"}</p><Link href={`/runs/${run.runId}`}>查看执行时间线 →</Link></section>}
      </div></div>
    </>}</>;
}
function RunList({ runs }: { runs: PrototypeRun[] }) {
  return runs.length ? <div className="prototype-run-list">{runs.map((run) => <Link key={run.runId} href={`/runs/${run.runId}`}><div><h3>{run.title || short(run.runId)}</h3><p>{when(run.startedAt)} · {run.mode === "live" ? "真实模型" : "脚本回归"}</p></div><span>{STAGE_NAMES[run.status] ?? run.status} →</span></Link>)}</div> : <p className="prototype-empty">该任务尚无运行记录。</p>;
}

function Agents({ config }: { config: PrototypeConfig }) {
  const resource = useResource<{ agents: AgentSummary[] }>("/relay/agents");
  return <><PageIntro eyebrow="AGENT DIRECTORY" title="认识每一位参与者" description="角色由本地部署确定，执行能力与历史表现以实际任务记录为依据。" /><ResourceState loading={resource.loading} error={resource.error} empty={resource.data?.agents.length === 0} />
    <div className="prototype-agent-grid">{resource.data?.agents.map((agent) => <Link href={`/agents/${agent.address}`} className="prototype-panel prototype-agent-card" key={agent.address}><div className="prototype-agent-avatar">{(ROLE_NAMES[agent.role] ?? agent.role).slice(0, 1)}</div><h2>{ROLE_NAMES[agent.role] ?? agent.role}</h2><AddressText value={agent.address} /><div className="prototype-agent-stats"><span><b>{agent.totalJobs ?? "—"}</b>关联任务</span><span><b>{agent.jobsCompleted ?? agent.completed ?? "—"}</b>已完成</span><span><b>{agent.jobsRejected ?? agent.rejected ?? "—"}</b>已拒绝</span></div><p>{agent.capabilities?.length ? agent.capabilities.map((id) => config.templates?.find((item) => item.id === id)?.title ?? id).join(" · ") : "暂无已完成任务支撑的能力记录"}</p><span className="prototype-arrow">查看任务历史 →</span></Link>)}</div>
  </>;
}
function AgentHistory({ config, id }: { config: PrototypeConfig; id: string }) {
  const resource = useResource<AgentDetails>(`/relay/agents/${encodeURIComponent(id)}`);
  return <><PageIntro eyebrow="AGENT HISTORY" title={resource.data ? `${ROLE_NAMES[resource.data.agent.role] ?? resource.data.agent.role}的任务历史` : "参与者历史"} description={id} /><ResourceState loading={resource.loading} error={resource.error} empty={resource.data?.jobs.length === 0} />
    {resource.data && <section className="prototype-panel"><h2>关联任务</h2><JobTable jobs={resource.data.jobs} config={config} /></section>}</>;
}
function JobTable({ jobs, config }: { jobs: LocalJob[]; config: PrototypeConfig }) {
  return <div className="prototype-table-scroll"><table className="prototype-table"><thead><tr><th>任务</th><th>状态</th><th>预算</th><th>运行模式</th><th>证据</th></tr></thead><tbody>{jobs.map((job) => <tr key={job.jobId}><td><Link href={`/jobs/${job.jobId}`}>#{job.jobId} · {title(job, config)}</Link></td><td><State job={job} /></td><td>{formatBounty(job.budgetBaseUnits)} BOUNTY</td><td>{jobMode(job) ? jobMode(job) === "live" ? "真实模型" : "脚本回归" : "尚未运行"}</td><td><Link href={`/evidence/jobs/${job.jobId}`}>查看记录 →</Link></td></tr>)}</tbody></table></div>;
}

function RunPage({ config, wallet, id }: Connection & { id: string }) {
  const [run, setRun] = useState<PrototypeRun | null>(null); const [events, setEvents] = useState<RuntimeEvent[]>([]);
  const [error, setError] = useState<string | null>(null); const [refresh, setRefresh] = useState(0); const [tab, setTab] = useState("timeline");
  const lastSeq = useRef(0);
  useEffect(() => {
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const [next, updates] = await Promise.all([apiGet<PrototypeRun>(`/runs/${encodeURIComponent(id)}`, controller.signal),
          apiGet<{ events: RuntimeEvent[]; nextSeq: number }>(`/runs/${encodeURIComponent(id)}/events?afterSeq=${lastSeq.current}`, controller.signal)]);
        if (controller.signal.aborted) return;
        setRun(next); setError(null); lastSeq.current = updates.nextSeq;
        setEvents((existing) => [...existing, ...updates.events.filter((item) => !existing.some((event) => event.seq === item.seq))]);
        if (!["PASS", "FAIL", "COMPLETED", "CANCELLED"].includes(next.status)) timer = setTimeout(poll, 2000);
      } catch (caught) { if (!controller.signal.aborted) { setError(walletError(caught)); timer = setTimeout(poll, 5000); } }
    };
    void poll(); return () => { controller.abort(); if (timer) clearTimeout(timer); };
  }, [id, refresh]);
  const jobId = run?.scope?.jobId ?? run?.jobId;
  const jobResource = useResource<JobDetails>(jobId ? `/relay/jobs/${jobId}` : null, `${refresh}:${run?.status ?? ""}:${run?.stage ?? ""}`);
  return <><PageIntro eyebrow="RUN OBSERVATION" title={run?.title ?? "执行过程"} description={`运行编号 ${id}`}>{jobId && <Link className="prototype-button secondary" href={`/jobs/${jobId}`}>返回任务 #{jobId}</Link>}</PageIntro>
    {error && <Notice text={error} error />}{!run && !error && <ResourceState loading error={null} />}
    {run && <><section className="prototype-run-summary"><div><span className="prototype-eyebrow">当前状态</span><h2 data-testid="run-status">{STAGE_NAMES[run.status] ?? run.status}</h2><p>{STAGE_NAMES[run.stage] ?? run.stage}</p></div><div><span>运行模式</span><b>{run.mode === "live" ? "真实模型" : "脚本回归"}</b></div><div><span>模型调用</span><b>{run.modelCalls} 次</b></div><div><span>公开测试</span><b>{run.publicTests ? `${run.publicTests.passed} / ${run.publicTests.total}` : "等待结果"}</b></div><div><span>独立验收</span><b>{run.verification ? `${run.verification.summary.passed} / ${run.verification.summary.total}` : "等待结果"}</b></div></section>
      <div className="prototype-columns detail-columns"><section className="prototype-panel"><div className="prototype-tabs" role="tablist" aria-label="运行内容">{[["timeline", "执行时间线"], ["source", "候选代码"], ["tests", "测试反馈"]].map(([value, label]) => <button role="tab" key={value} id={`prototype-run-tab-${value}`} aria-controls={`prototype-run-content-${value}`} aria-selected={tab === value} onClick={() => setTab(value)}>{label}</button>)}</div>
        <div role="tabpanel" id={`prototype-run-content-${tab}`} aria-labelledby={`prototype-run-tab-${tab}`}>
        {tab === "timeline" && <ol className="prototype-timeline" data-testid="run-events">{events.length ? events.map((event) => <li key={event.seq}><span className="prototype-timeline-dot" /><div><div className="prototype-row"><h3>{event.message ?? STAGE_NAMES[event.type] ?? event.type}</h3><time>{when(event.at)}</time></div><p>{event.type} · #{event.seq}</p></div></li>) : run.logs?.map((log, index) => <li key={index}><span className="prototype-timeline-dot" /><div><h3>{log.message}</h3><p>{log.phase} · {when(log.at)}</p></div></li>)}{!events.length && !run.logs?.length && <li>等待第一条运行事件。</li>}</ol>}
        {tab === "source" && <pre className="prototype-code"><code>{run.source?.candidate || "尚未生成候选代码。"}</code></pre>}
        {tab === "tests" && <TestReport run={run} />}
        </div>
      </section><div>{jobResource.data && <RunControl config={config} wallet={wallet} job={jobResource.data.job} run={run} onChange={() => setRefresh((value) => value + 1)} />}
      <section className="prototype-panel prototype-latest-run"><h2>运行信息</h2><dl><div><dt>开始时间</dt><dd>{when(run.startedAt)}</dd></div><div><dt>结束时间</dt><dd>{when(run.finishedAt)}</dd></div>{run.model && <><div><dt>模型请求</dt><dd>{run.model.requestedModel}</dd></div><div><dt>模型报告</dt><dd>{run.model.reportedModel ?? "服务未报告"}</dd></div></>}</dl>{jobId && <Link href={`/evidence/jobs/${jobId}`}>核对验收与结算证据 →</Link>}</section></div></div>
    </>}</>;
}
function TestReport({ run }: { run: PrototypeRun }) {
  return <><div className="prototype-report-summary"><div><h3>服务方公开测试</h3><b>{run.publicTests ? `${run.publicTests.passed}/${run.publicTests.total} 通过` : "尚未完成"}</b></div><div><h3>验收者独立测试</h3><b>{run.verification ? `${run.verification.summary.passed}/${run.verification.summary.total} 通过` : "尚未完成"}</b></div></div>
    {run.verification && <table className="prototype-table"><thead><tr><th>用例编号</th><th>结果</th><th>执行时间</th></tr></thead><tbody>{run.verification.cases.map((item) => <tr key={item.caseId}><td>{item.caseId}</td><td><span className={item.result === "pass" ? "prototype-pass" : "prototype-error-text"}>{item.result === "pass" ? "通过" : item.result === "fail" ? "失败" : item.result}</span></td><td>{item.durationMs} ms</td></tr>)}</tbody></table>}
    <p className="prototype-small">独立验收展示用例编号与结果，私有用例输入不向服务方公开。</p></>;
}

interface EvidenceResponse {
  job: LocalJob; runs: PrototypeRun[]; verified: boolean; missing: { field: string; reason: string }[];
  artifacts: PrototypeRun["artifacts"]; transactions: PrototypeRun["transactions"];
  settlement: PrototypeRun["settlement"];
  balances: { before: PrototypeRun["balanceBefore"]; after: PrototypeRun["balanceAfter"];
    beforeBlock?: string | null; afterBlock?: string | null;
    jobAttributedDelta?: Balances | null; windowDelta?: Balances | null; otherActivityDelta?: Balances | null;
    windowContainsOtherActivity?: boolean | null;
    attribution?: { verified: boolean; windowContainsOtherActivity?: boolean } | null;
  };
}
function EvidencePage({ config, id }: { config: PrototypeConfig; id: string }) {
  const resource = useResource<EvidenceResponse>(`/evidence/jobs/${encodeURIComponent(id)}`);
  const [exporting, setExporting] = useState(false); const [error, setError] = useState<string | null>(null);
  const data = resource.data; const latest = data?.runs?.at(-1);
  const run = data && latest ? { ...latest, verified: data.verified, settlement: data.settlement,
    artifacts: data.artifacts, transactions: data.transactions, balanceBefore: data.balances.before, balanceAfter: data.balances.after } : undefined;
  const exportEvidence = async () => {
    setExporting(true); setError(null);
    try { const evidence = await apiGet<unknown>(`/evidence/jobs/${id}`); downloadJson(`agentbounty-job-${id}-evidence.json`, evidence); }
    catch (caught) { setError(walletError(caught)); } finally { setExporting(false); }
  };
  return <><PageIntro eyebrow={`EVIDENCE · TASK #${id}`} title="让每一步结果都能核对" description="独立测试报告、内容承诺、链上回执与余额变化共同说明任务如何结束。"><button data-testid="export-evidence" className="secondary" disabled={!data || exporting} onClick={exportEvidence}>{exporting ? "读取中…" : "导出证据 JSON"}</button></PageIntro>
    <ResourceState loading={resource.loading} error={resource.error} />{error && <Notice text={error} error />}
    {data && <><div className="prototype-evidence-heading"><State job={data.job} /><span className={run?.verified ? "prototype-pass" : "prototype-muted"}>{run?.verified ? "✓ 链上结算与报告绑定已核对" : "证据尚未完成核对"}</span>{run && <span className="prototype-muted">{run.mode === "live" ? "真实模型" : "脚本回归"} · 模型调用 {run.modelCalls} 次</span>}<Link href={`/jobs/${id}`}>返回任务 →</Link></div>
      {data.missing.length > 0 && <details className="prototype-missing"><summary>尚未齐备的证据（{data.missing.length} 项）</summary>{data.missing.map((item) => <p key={item.field} className="prototype-small">{item.field}：{item.reason}</p>)}</details>}
      {run ? <><div className="prototype-columns"><section className="prototype-panel"><h2>独立验收报告</h2><TestReport run={run as PrototypeRun} /></section><section className="prototype-panel"><h2>本任务资金归因</h2>{data.balances.attribution?.verified && data.balances.jobAttributedDelta ? <table className="prototype-table" data-testid="balance-deltas"><thead><tr><th>角色</th><th>本任务净变化</th></tr></thead><tbody>{(["client", "provider", "evaluator", "treasury", "escrow"] as const).map((role) => {
        const delta = BigInt(data.balances.jobAttributedDelta![role]);
        return <tr key={role}><td>{ROLE_NAMES[role] ?? "托管合约"}</td><td className={delta > BigInt(0) ? "prototype-pass" : ""}>{delta > BigInt(0) ? "+" : ""}{formatBounty(delta.toString())}</td></tr>;
      })}</tbody></table> : <p className="prototype-muted" data-testid="attribution-unavailable">本任务逐笔资金归因尚不可用，账户观测窗口的变化不能代替本任务分账。</p>}<p className="prototype-small">单位 BOUNTY。任务净变化由本任务资助及结算回执中的实际转账归因，不包含其他任务的资金活动。</p>
      {run.balanceBefore && run.balanceAfter && <details className="prototype-balance-window"><summary>查看账户观测窗口与其他活动</summary><p className="prototype-small">区块 {data.balances.beforeBlock ?? "未记录"} 至 {data.balances.afterBlock ?? "未记录"} 的账户快照，可能包含其他任务。</p><div className="prototype-table-scroll"><table className="prototype-table" data-testid="balance-window"><thead><tr><th>角色</th><th>窗口前</th><th>窗口后</th><th>窗口变化</th><th>其他活动</th></tr></thead><tbody>{(["client", "provider", "evaluator", "treasury", "escrow"] as const).map((role) => {
        const before = run.balanceBefore![role], after = run.balanceAfter![role];
        const windowDelta = data.balances.windowDelta?.[role] ?? (BigInt(after) - BigInt(before)).toString();
        const otherDelta = data.balances.otherActivityDelta?.[role];
        return <tr key={role}><td>{ROLE_NAMES[role] ?? "托管合约"}</td><td>{formatBounty(before)}</td><td>{formatBounty(after)}</td><td>{BigInt(windowDelta) > BigInt(0) ? "+" : ""}{formatBounty(windowDelta)}</td><td>{otherDelta == null ? "尚未归因" : `${BigInt(otherDelta) > BigInt(0) ? "+" : ""}${formatBounty(otherDelta)}`}</td></tr>;
      })}</tbody></table></div>{data.balances.attribution?.windowContainsOtherActivity && <p className="prototype-small">该窗口存在其他资金活动。本任务的实际收益和支出以上方逐笔归因为准。</p>}</details>}
      {run.settlement && <div className="prototype-settlement"><h3>报告与结算绑定</h3><p>报告 CID <AddressText value={run.settlement.reportCid} /></p><p>结算原因 {run.settlement.decodedReason}</p><p>绑定核对 {run.settlement.verified ? "通过" : "未通过"}</p><p>结算交易 <AddressText value={run.settlement.transactionHash} /></p></div>}</section></div>
      <section className="prototype-panel prototype-artifacts"><h2>内容寻址的证据文件</h2><div className="prototype-table-scroll"><table className="prototype-table"><thead><tr><th>类型</th><th>CID</th><th>内容哈希</th><th>字节数</th></tr></thead><tbody>{run.artifacts?.map((artifact) => <tr key={artifact.cid}><td>{artifact.kind}</td><td><AddressText value={artifact.cid} /></td><td><AddressText value={artifact.contentHash} compact /></td><td>{artifact.byteLength}</td></tr>)}</tbody></table></div><details><summary>查看已确认的链上回执（{run.transactions?.length ?? 0} 笔）</summary><div className="prototype-table-scroll"><table className="prototype-table"><thead><tr><th>角色</th><th>调用</th><th>区块</th><th>交易哈希</th></tr></thead><tbody>{run.transactions?.map((tx) => <tr key={tx.hash}><td>{ROLE_NAMES[tx.role] ?? tx.role}</td><td>{tx.command}</td><td>{tx.blockNumber}</td><td><AddressText value={tx.hash} /></td></tr>)}</tbody></table></div></details></section></> : <Notice text="该任务尚无验收记录。执行完成后，这里会展示真实测试报告与结算凭据。" />}
      <div className="prototype-sync">环境 {short(config.deployment.environmentId)} · 链 ID 31337 · 托管合约 <AddressText value={config.deployment.escrowAddress} compact /></div>
    </>}</>;
}

function DemoPage({ config }: { config: PrototypeConfig }) {
  return <><PageIntro eyebrow="LOCAL PROTOTYPE" title="选择一种运行方式，亲自走完交付" description="所有任务使用本地链与无价值测试资产；两种运行方式保留各自的来源标识。" />
    <div className="prototype-columns"><section className="prototype-panel prototype-mode-card"><span className="prototype-eyebrow">SCRIPTED</span><h2>脚本回归</h2><p>使用冻结任务与候选代码，完整执行公开测试、独立验收、交付提交和链上结算。适合检查产品流程。</p><p className="prototype-muted">模型调用：0 次</p><Link href="/create" className="prototype-button">准备一项任务 →</Link></section><section className="prototype-panel prototype-mode-card"><span className="prototype-eyebrow">LIVE</span><h2>真实模型执行</h2><p>服务方启动后，由已配置模型生成候选修复。公开测试反馈进入有限重试；最终交付由独立验收者判断。</p><p className="prototype-muted">在已托管任务中显式选择“真实模型”后启动。</p><Link href="/jobs" className="prototype-button secondary">查看可执行任务 →</Link></section></div>
    <section className="prototype-panel prototype-demo-path"><h2>从需求到结算</h2><ol><li>需求方准备任务</li><li>钱包创建并托管预算</li><li>服务方启动运行</li><li>独立验收者验证</li><li>核对证据与资金变化</li></ol><div className="prototype-row"><p>部署环境 {short(config.deployment.environmentId)} · BOUNTY · Anvil 31337</p><Link href="/local">打开链上总览 →</Link></div></section>
  </>;
}
