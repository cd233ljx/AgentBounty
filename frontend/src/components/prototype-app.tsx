"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { Address } from "viem";
import { STATE_LABELS, formatBounty, type Balances, type LocalJob } from "@/lib/local-demo";
import { apiGet, apiSigned, assertPrototypeConfig, type AgentDetails, type AgentSummary,
  type JobDetails, type Preparation, type PrototypeConfig, type PrototypeRun,
  type RuntimeEvent } from "@/lib/prototype-api";
import { browserWallet, clearCreation, confirmCreationStep, connectWallet, newCreation, readCreation,
  sendCreationStep, STEP_LABELS, walletError, watchWallet, type CreationJournal, type InjectedWallet } from "@/lib/prototype-wallet";
import { localPublicClient } from "@/lib/prototype-wallet";
import { runControlState } from "@/lib/prototype-view-state";
import { CustomTaskForm, DEMO_QUESTION } from "./custom-task-form";
import { TaskResults } from "./task-results";
import { TaskCode } from "./task-code";
import { InteractiveWorkspace } from "./interactive-workspace";
import { PrototypeHome } from "./prototype-home";
import { useResource } from "./prototype-resource";
import "./prototype.css";

type View = "home" | "jobs" | "create" | "job" | "agents" | "agent" | "run" | "evidence" | "demo";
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
function jobMode(job: LocalJob): "live" | "scripted" | "interactive" | undefined {
  return (job as LocalJob & { mode?: "live" | "scripted" | "interactive" }).mode ?? job.run?.mode;
}
function State({ job }: { job: LocalJob }) {
  return <span className={`prototype-state state-${job.status.toLowerCase()}`} data-status={job.status} title={job.status}><span aria-hidden="true" className="bounty-state-dot" />{STATE_LABELS[job.status] ?? job.status}<span className="bounty-state-en">{job.status}</span></span>;
}
function AddressText({ value, compact = false }: { value: string; compact?: boolean }) {
  return <span className="prototype-hash" title={value}>{compact ? short(value) : value}</span>;
}
function CopyValue({ value, label }: { value: string; label: string }) {
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(""), 2500);
    return () => clearTimeout(timer);
  }, [feedback]);
  return <span className="bounty-copy-value"><AddressText value={value} compact={!feedback.startsWith("复制失败")} /><button className="bounty-copy-button secondary" aria-label={`复制${label}`} title={value} onClick={async () => {
    try { await navigator.clipboard.writeText(value); setFeedback("已复制"); }
    catch { setFeedback("复制失败，请手动选择"); }
  }}>复制</button><span className="bounty-copy-feedback" role="status">{feedback}</span></span>;
}
function tabKeys(event: KeyboardEvent<HTMLDivElement>) {
  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const index = tabs.indexOf(document.activeElement as HTMLButtonElement);
  if (index < 0) return;
  event.preventDefault();
  const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : (index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length;
  tabs[next]?.focus(); tabs[next]?.click();
}
function Notice({ text, error = false }: { text: string; error?: boolean }) {
  return <div className={`prototype-notice ${error ? "is-error" : ""}`} role={error ? "alert" : "status"}>{text}</div>;
}
function ResourceState({ loading, error, empty }: { loading: boolean; error: string | null; empty?: boolean }) {
  if (error) return <Notice text={error} error />;
  if (loading) return <div className="bounty-loading" role="status"><span className="bounty-loader" aria-hidden="true" />正在读取本地链上数据…</div>;
  if (empty) return <div className="prototype-empty"><span className="bounty-empty-mark" aria-hidden="true">∅</span><p>暂时没有符合条件的记录。</p><span>试试其他筛选条件，或创建你的第一项任务。</span></div>;
  return null;
}
function downloadJson(name: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2) + "\n"], { type: "application/json" }));
  const anchor = document.createElement("a"); anchor.href = url; anchor.download = name; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PrototypeNavigation() {
  return <nav className="prototype-local-nav" aria-label="本地产品导航"><Link href="/">任务</Link><Link href="/create">发布任务</Link></nav>;
}

export function PrototypeApp({ view, id }: { view: View; id?: string }) {
  const [configRefresh, setConfigRefresh] = useState(0);
  const resource = useResource<PrototypeConfig>("/config", configRefresh);
  const [wallet, setWallet] = useState<WalletState>({ provider: null, address: null, chainId: null, testWallet: false });
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const refreshWallet = useRef<(() => void) | null>(null);
  useEffect(() => {
    let provider: InjectedWallet | null = null;
    let subscription: ReturnType<typeof watchWallet> | null = null;
    const refresh = () => {
      const next = browserWallet();
      if (next !== provider) {
        subscription?.stop();
        provider = next;
        setWallet({ provider: next, address: null, chainId: null, testWallet: !!next?.isAgentBountyTestWallet });
        subscription = next && watchWallet(next, (identity) => setWallet((current) => ({ ...current, ...identity })));
      }
      subscription?.refresh();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };

    refreshWallet.current = refresh;
    window.addEventListener("ethereum#initialized", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisible);
    refresh();

    return () => {
      refreshWallet.current = null;
      subscription?.stop();
      window.removeEventListener("ethereum#initialized", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  const config = resource.data;
  let configError: string | null = null;
  if (config) { try { assertPrototypeConfig(config); } catch (caught) { configError = walletError(caught); } }
  const role = config && wallet.address ? Object.entries(config.roles).find(([, address]) => address.toLowerCase() === wallet.address?.toLowerCase())?.[0] : undefined;
  const connect = async () => {
    const previousAddress = wallet.address;
    setError(null); setConnecting(true);
    try {
      const provider = browserWallet();
      if (!provider) throw new Error("未检测到浏览器钱包。请启用 Chrome 钱包扩展。");
      const address = await connectWallet(provider, !!previousAddress);
      if (previousAddress?.toLowerCase() === address.toLowerCase()) {
        setError("站点仍连接原账户。请在钱包弹窗里只选择要切换到的账户。");
      }
    } catch (caught) {
      setError(walletError(caught));
    } finally {
      refreshWallet.current?.();
      setConnecting(false);
    }
  };
  const walletLabel = wallet.address ? `${ROLE_NAMES[role ?? ""] ?? "账户"} ${short(wallet.address, 6)}` : "连接钱包";
  const selected = view === "create" ? "create" : "home";
  return <div className={`prototype-app view-${view}`}>
    <a className="bounty-skip-link" href="#bounty-content">跳至主要内容</a>
    <header className="prototype-header"><Link href="/" className="prototype-brand" aria-label="AgentBounty 首页"><span className="bounty-wordmark">AgentBounty</span></Link>
      <nav aria-label="主导航">{([["home", "/", "任务"], ["create", "/create", "发布"]] as const).map(([key, href, label]) => <Link href={href} key={key} aria-current={selected === key ? "page" : undefined}>{label}</Link>)}</nav>
      <div className="prototype-wallet"><button data-testid="connect-wallet" onClick={connect} disabled={connecting}
        title={wallet.address ? `切换钱包账户（当前 ${wallet.address}）` : undefined}
        aria-label={wallet.address ? `${walletLabel}，切换账户` : undefined}>{connecting ? "连接中…" : walletLabel}</button></div>
    </header>
    {wallet.testWallet && <div className="prototype-test-wallet">自动化测试钱包</div>}
    {wallet.address && wallet.chainId !== 31337 && <Notice text="请将钱包切换至 Anvil 31337。" error />}
    {error && <Notice text={error} error />}
    <div className="prototype-content" id="bounty-content" tabIndex={-1} data-testid={`prototype-${view}`}>
    {(resource.error || configError) && <div className="bounty-connection-error"><Notice text={resource.error ?? configError!} error /><button className="secondary" onClick={() => setConfigRefresh((value) => value + 1)}>重新连接本地服务</button></div>}
    {(view === "home" || view === "jobs") && <PrototypeHome config={configError ? null : config} loading={resource.loading} />}
    {view !== "home" && view !== "jobs" && <ResourceState loading={resource.loading} error={null} />}
    {config && !configError && <>
      {view === "create" && <CreateTask key={wallet.address ?? "disconnected"} config={config} wallet={wallet} />}
      {view === "job" && id && <TaskDetails config={config} wallet={wallet} id={id} />}
      {view === "agents" && <Agents config={config} />}
      {view === "agent" && id && <AgentHistory config={config} id={id} />}
      {view === "run" && id && <RunPage key={id} config={config} wallet={wallet} id={id} />}
      {view === "evidence" && id && <EvidencePage id={id} />}
      {view === "demo" && <DemoPage config={config} />}
    </>}
    </div>
    <footer className="prototype-footer"><a href="https://github.com/s0nderlabs/souq" target="_blank" rel="noopener noreferrer">基于 Souq</a></footer>
  </div>;
}

function PageIntro({ eyebrow, title: heading, description, children }: { eyebrow?: string; title: string; description: string; children?: React.ReactNode }) {
  return <div className="prototype-intro"><div>{eyebrow && <p className="prototype-eyebrow">{eyebrow}</p>}<h1>{heading}</h1>{description && <p>{description}</p>}</div>{children}</div>;
}
function CreateTask({ config, wallet }: Connection) {
  const templateId = config.templates?.[0]?.id ?? "dedupe-stable-v1";
  const [question,setQuestion] = useState({...DEMO_QUESTION});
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
      const customTask = {...question, publicCases:JSON.parse(question.publicCases), privateCases:JSON.parse(question.privateCases)};
      const data = { templateId, customTask, provider: config.roles.provider, evaluator: config.roles.evaluator,
        budgetBaseUnits: "100000000", expiredAt: String((block.timestamp > BigInt(Math.floor(Date.now()/1000)) ? block.timestamp : BigInt(Math.floor(Date.now()/1000))) + BigInt(expirySeconds)), requestId };
      const preparation = await apiSigned<Preparation>({ path: "/tasks/prepare", action: "tasks.prepare", jobId: "0", data,
        wallet: wallet.provider, address: wallet.address, config });
      if (preparation.client.toLowerCase() !== wallet.address.toLowerCase() || preparation.provider.toLowerCase() !== config.roles.provider.toLowerCase() ||
          preparation.evaluator.toLowerCase() !== config.roles.evaluator.toLowerCase() || preparation.budgetBaseUnits !== "100000000" ||
          !preparation.templateId.startsWith("custom-") || !preparation.descriptionCommitment) throw new Error("任务准备结果与所选参数不一致。");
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
  return <><PageIntro title="发布任务" description="" />
    {error && <Notice text={error} error />}
    <div className="create-layout"><section className="create-question">
      {journal ? <div className="prepared-question"><h2>{String(journal.preparation.taskManifest?.title ?? question.title)}</h2><p>{String(journal.preparation.taskManifest?.description ?? question.description)}</p><details className="quiet-details"><summary>题目记录</summary><pre className="prototype-code">{JSON.stringify(journal.preparation.taskManifest, null, 2)}</pre></details></div> : <CustomTaskForm value={question} onChange={setQuestion} disabled={busy} />}
    </section><aside className="create-checkout" data-testid="creation-receipts">
      <div className="checkout-budget"><span>任务预算</span><p>100 <small>BOUNTY</small></p></div>
      {journal ? <div className="prototype-field"><span>截止时间</span><time>{when(journal.preparation.expiredAt)}</time></div> : <label className="prototype-field">完成期限<select data-testid="task-expiry" value={expirySeconds} disabled={busy} onChange={(event) => setExpirySeconds(event.target.value)}><option value="1800">30 分钟</option><option value="3600">1 小时</option><option value="86400">24 小时</option></select></label>}
      {!journal && <><button className="checkout-primary" data-testid="prepare-task" disabled={busy || !clientConnected || !templateId} onClick={prepare}>{busy ? "等待钱包签名…" : "准备发布"}</button>{!clientConnected && <p className="checkout-hint">请连接需求方钱包</p>}</>}
      {journal && <ol className="prototype-steps">{(["create", "budget", "approve", "fund"] as const).map((name, index) => {
        const step = journal.steps[index];
        const active = next?.name === name;
        return <li key={name} data-testid={`creation-${name}`} data-step-status={step.status} className={active ? "is-current" : ""}><span className={`prototype-step-number ${step.status === "confirmed" ? "confirmed" : ""}`}>{step.status === "confirmed" ? "✓" : index + 1}</span><div><h3>{STEP_LABELS[name]}</h3>{step.status === "pending" && <p>{step.hash ? "等待链上确认" : "等待钱包确认"}</p>}{step.status === "reverted" && <p className="prototype-error-text">交易回滚</p>}{step.error && <p className="prototype-error-text">{step.error}</p>}</div></li>;
      })}</ol>}
      {done ? <Link className="prototype-button checkout-primary" data-testid="open-created-job" href={`/jobs/${journal.jobId}`}>打开任务 #{journal.jobId}</Link> : journal && <div className="prototype-actions">{next?.hash || next?.status === "pending" ? <button className="checkout-primary" data-testid="query-receipt" onClick={queryReceipt} disabled={busy}>{busy ? "查询中…" : "查询交易"}</button> : <button className="checkout-primary" data-testid="next-creation-step" onClick={advance} disabled={busy || !clientConnected}>{busy ? "等待钱包确认…" : next ? STEP_LABELS[next.name] : "继续"}</button>}</div>}
      {journal && (done || journal.steps.every((step) => step.status === "ready" && !step.hash)) && !busy && <button className="secondary text-button prototype-reset" onClick={() => { try { if (wallet.address) clearCreation(config, wallet.address); setJournal(null); } catch (caught) { setError(walletError(caught)); } }}>{done ? "发布另一项任务" : "重新编辑"}</button>}
      <details className="quiet-details"><summary>参与账户</summary><dl className="record-list">{(["client", "provider", "evaluator"] as const).map(role => <div key={role}><dt>{ROLE_NAMES[role]}</dt><dd><CopyValue value={config.roles[role]} label={`${ROLE_NAMES[role]}地址`} /></dd></div>)}</dl></details>
      {journal && <details className="quiet-details"><summary>发布记录</summary><p>期限 {when(journal.preparation.expiredAt)}</p>{journal.steps.filter(step => step.hash).map(step => <p key={step.name}>{STEP_LABELS[step.name]}<br /><CopyValue value={step.hash!} label="交易哈希" /></p>)}<button className="secondary" onClick={() => downloadJson("agentbounty-creation-record.json", journal)}>导出记录</button></details>}
    </aside></div>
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
  if (!recoverable && !running && !stopping && !canStart) return null;
  return <section className="prototype-panel prototype-run-controls"><h2>执行控制</h2>
    {canStart && <><div className="prototype-mode-options"><label><input type="radio" name={`mode-${job.jobId}`} value="scripted" checked={mode === "scripted"} onChange={() => setMode("scripted")} />脚本回归<span>固定候选代码，执行真实测试与结算</span></label><label><input type="radio" name={`mode-${job.jobId}`} value="live" checked={mode === "live"} onChange={() => setMode("live")} />真实模型<span>调用已配置的模型，可能消耗额度</span></label></div><button data-testid="start-run" disabled={!providerConnected || busy} onClick={() => control("start")}>{busy ? "等待签名…" : mode === "live" ? "签名并启动真实模型" : "签名并启动脚本回归"}</button></>}
    {running && <button data-testid="cancel-run" className="secondary" disabled={!providerConnected || busy || stopping} onClick={() => control("cancel")}>{stopping ? "停止中…" : "停止作答"}</button>}
    {recoverable && <button data-testid="resume-run" disabled={!providerConnected || busy} onClick={() => control("resume")}>{reverify ? "复核原运行" : "核对原交易并恢复执行"}</button>}
    {!providerConnected && <p className="prototype-muted">请连接服务方钱包</p>}
    {error && <Notice text={error} error />}
  </section>;
}

function TaskDetails({ config, wallet, id }: Connection & { id: string }) {
  const [refresh, setRefresh] = useState(0);
  useEffect(() => { const timer=setInterval(()=>setRefresh(v=>v+1),4000); return()=>clearInterval(timer); },[id]);
  const resource = useResource<JobDetails>(`/relay/jobs/${encodeURIComponent(id)}`, refresh);
  const data = resource.data; const run = data?.runs?.at(-1) ?? data?.job.run ?? undefined;
  let task = data?.task ?? null;
  if (!task && data) {
    try { const saved = readCreation(config, config.roles.client); if (saved?.jobId === data.job.jobId) task = saved.preparation.taskManifest ?? null; } catch { /* Chain reads do not depend on the local journal. */ }
  }
  return <><div className="task-breadcrumb"><Link href="/">任务</Link><span>/</span><span>#{id}</span>{data && <State job={data.job} />}</div>
    <div className="task-heading"><h1>{data ? (typeof task?.title === "string" ? task.title : run?.title ?? title(data.job, config)) : "任务详情"}</h1>{data && <div className="task-heading-budget"><span>预算</span><p>{formatBounty(data.job.budgetBaseUnits)} <small>BOUNTY</small></p></div>}</div>
    <ResourceState loading={resource.loading} error={resource.error} />{data && <>
      <div className="task-workbench"><section className="task-brief"><h2>任务要求</h2><p>{typeof task?.description === "string" ? task.description : "暂无任务说明"}</p>
        <dl className="task-facts"><div><dt>语言</dt><dd>Python</dd></div><div><dt>截止时间</dt><dd>{when(data.job.expiredAt)}</dd></div></dl>
        <details className="quiet-details"><summary>任务记录</summary><dl className="record-list">{(["client", "provider", "evaluator"] as const).map(role => <div key={role}><dt>{ROLE_NAMES[role]}</dt><dd><CopyValue value={data.job[role]} label={`${ROLE_NAMES[role]}地址`} /></dd></div>)}<div><dt>托管合约</dt><dd><CopyValue value={config.deployment.escrowAddress} label="托管合约地址" /></dd></div><div><dt>描述承诺</dt><dd><CopyValue value={data.job.description} label="描述承诺" /></dd></div></dl>{task && <details><summary>任务清单</summary><pre className="prototype-code">{JSON.stringify(task, null, 2)}</pre></details>}{data.runs.length > 0 && <RunList runs={data.runs} />}</details>
      </section><div className="task-delivery">
        {run?.mode === "interactive" ? <InteractiveWorkspace key={`${run.runId}:${wallet.address}:${wallet.chainId}`} config={config} wallet={wallet} job={data.job} run={run as PrototypeRun} onChange={()=>setRefresh(v=>v+1)} /> : <><TaskCode initial={run?.source?.initial} candidate={run?.source?.candidate} />{!String(task?.templateId ?? "").startsWith("custom-") && <RunControl config={config} wallet={wallet} job={data.job} run={run as PrototypeRun | undefined} onChange={() => setRefresh(v => v + 1)} />}</>}
        {run?.mode !== "interactive" && <TaskResults run={run as PrototypeRun | undefined} status={data.job.status} />}
      </div></div>
      {["Completed", "Rejected", "Expired"].includes(data.job.status) && <TaskSettlement id={id} status={data.job.status} />}
    </>}</>;
}
function TaskSettlement({ id, status }: { id: string; status: string }) {
  const [refresh, setRefresh] = useState(0);
  const resource = useResource<EvidenceResponse>(`/evidence/jobs/${encodeURIComponent(id)}`, refresh);
  const data = resource.data;
  const verified = data?.balances.attribution?.verified && data.balances.jobAttributedDelta;
  useEffect(() => {
    if (verified) return;
    const timer = setInterval(() => setRefresh(value => value + 1), 4000);
    return () => clearInterval(timer);
  }, [verified]);
  return <section className="task-settlement" aria-label="资金结算"><div className="settlement-top"><div className="settlement-title"><h2>{status === "Completed" ? "链上结算" : "退款"}</h2><span>BOUNTY</span></div>
    {verified ? <div className="settlement-amounts">{(status === "Completed" ? ["provider", "evaluator", "treasury"] as const : ["client"] as const).map(role => {
      const amount = status === "Completed" ? data.balances.jobAttributedDelta![role] : data.balances.attribution?.transfers?.filter(tx => tx.phase !== "fund" && tx.to.toLowerCase() === data.job.client.toLowerCase()).reduce((sum, tx) => sum + BigInt(tx.valueBaseUnits), BigInt(0)).toString();
      return <div key={role}><span>{role === "treasury" ? "平台" : ROLE_NAMES[role]}</span><strong>{amount == null ? "—" : formatBounty(amount)}</strong></div>;
    })}</div> : <p role="status">{resource.error ? "结算记录读取失败" : "正在核对结算…"}</p>}</div>
    <details className="quiet-details settlement-receipt"><summary>交易凭据</summary>{data?.settlement && <dl className="record-list"><div><dt>结算交易</dt><dd><CopyValue value={data.settlement.transactionHash} label="结算交易" /></dd></div><div><dt>评测报告</dt><dd><CopyValue value={data.settlement.reportCid} label="评测报告 CID" /></dd></div></dl>}<Link href={`/evidence/jobs/${id}`}>完整记录</Link></details>
  </section>;
}
function RunList({ runs }: { runs: PrototypeRun[] }) {
  return runs.length ? <div className="prototype-run-list">{runs.map((run) => <Link key={run.runId} href={`/runs/${run.runId}`}><div><h3>{run.title || short(run.runId)}</h3><p>{when(run.startedAt)} · {run.mode === "interactive" ? "交互式交付" : run.mode === "live" ? "真实模型" : "脚本回归"}</p></div><span>{STAGE_NAMES[run.status] ?? run.status}</span></Link>)}</div> : <p className="prototype-empty">该任务尚无运行记录。</p>;
}

function Agents({ config }: { config: PrototypeConfig }) {
  const resource = useResource<{ agents: AgentSummary[] }>("/relay/agents");
  return <><PageIntro title="服务目录" description="角色由本地部署确定，执行能力与历史表现以实际任务记录为依据。" /><ResourceState loading={resource.loading} error={resource.error} empty={resource.data?.agents.length === 0} />
    <div className="prototype-agent-grid">{resource.data?.agents.map((agent) => <Link href={`/agents/${agent.address}`} className="prototype-panel prototype-agent-card" key={agent.address}><div className="prototype-agent-avatar">{(ROLE_NAMES[agent.role] ?? agent.role).slice(0, 1)}</div><h2>{ROLE_NAMES[agent.role] ?? agent.role}</h2><AddressText value={agent.address} /><div className="prototype-agent-stats"><span><b>{agent.totalJobs ?? "—"}</b>关联任务</span><span><b>{agent.jobsCompleted ?? agent.completed ?? "—"}</b>已完成</span><span><b>{agent.jobsRejected ?? agent.rejected ?? "—"}</b>已拒绝</span></div><p>{agent.capabilities?.length ? agent.capabilities.map((id) => config.templates?.find((item) => item.id === id)?.title ?? id).join(" · ") : "暂无已完成任务支撑的能力记录"}</p><span className="prototype-arrow">查看任务历史</span></Link>)}</div>
  </>;
}
function AgentHistory({ config, id }: { config: PrototypeConfig; id: string }) {
  const resource = useResource<AgentDetails>(`/relay/agents/${encodeURIComponent(id)}`);
  return <><PageIntro eyebrow="任务历史" title={resource.data ? `${ROLE_NAMES[resource.data.agent.role] ?? resource.data.agent.role}的任务历史` : "参与者历史"} description={id} /><ResourceState loading={resource.loading} error={resource.error} empty={resource.data?.jobs.length === 0} />
    {resource.data && <section className="prototype-panel"><h2>关联任务</h2><JobTable jobs={resource.data.jobs} config={config} /></section>}</>;
}
function JobTable({ jobs, config }: { jobs: LocalJob[]; config: PrototypeConfig }) {
  return <div className="prototype-table-scroll"><table className="prototype-table"><thead><tr><th>任务</th><th>状态</th><th>预算</th><th>运行模式</th><th>证据</th></tr></thead><tbody>{jobs.map((job) => <tr key={job.jobId}><td><Link href={`/jobs/${job.jobId}`}>#{job.jobId} · {title(job, config)}</Link></td><td><State job={job} /></td><td>{formatBounty(job.budgetBaseUnits)} BOUNTY</td><td>{jobMode(job) ? jobMode(job) === "interactive" ? "交互式交付" : jobMode(job) === "live" ? "真实模型" : "脚本回归" : "尚未运行"}</td><td><Link href={`/evidence/jobs/${job.jobId}`}>查看记录</Link></td></tr>)}</tbody></table></div>;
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
  return <><PageIntro eyebrow="运行记录" title={run?.title ?? "执行过程"} description={`运行编号 ${id}`}>{jobId && <Link className="prototype-button secondary" href={`/jobs/${jobId}`}>返回任务 #{jobId}</Link>}</PageIntro>
    {error && <Notice text={error} error />}{!run && !error && <ResourceState loading error={null} />}
    {run && <><section className="prototype-run-summary"><div><span className="prototype-eyebrow">当前状态</span><h2 data-testid="run-status">{STAGE_NAMES[run.status] ?? run.status}</h2><p>{STAGE_NAMES[run.stage] ?? run.stage}</p></div><div><span>运行模式</span><b>{run.mode === "interactive" ? "交互式交付" : run.mode === "live" ? "真实模型" : "脚本回归"}</b></div><div><span>模型调用</span><b>{run.mode === "interactive" ? "未知" : run.modelCalls} 次</b></div><div><span>公开测试</span><b>{run.publicTests ? `${run.publicTests.passed} / ${run.publicTests.total}` : "等待结果"}</b></div><div><span>独立验收</span><b>{run.verification ? `${run.verification.summary.passed} / ${run.verification.summary.total}` : "等待结果"}</b></div></section>
      <div className="prototype-columns detail-columns"><section className="prototype-panel"><div className="prototype-tabs" role="tablist" aria-label="运行内容" onKeyDown={tabKeys}>{[["timeline", "执行时间线"], ["source", "候选代码"], ["tests", "测试反馈"]].map(([value, label]) => <button role="tab" key={value} id={`prototype-run-tab-${value}`} aria-controls={`prototype-run-content-${value}`} aria-selected={tab === value} tabIndex={tab === value ? 0 : -1} onClick={() => setTab(value)}>{label}</button>)}</div>
        <div key={tab} role="tabpanel" id={`prototype-run-content-${tab}`} aria-labelledby={`prototype-run-tab-${tab}`}>
        {tab === "timeline" && <ol className="prototype-timeline" data-testid="run-events">{events.length ? events.map((event) => <li key={event.seq}><span className="prototype-timeline-dot" /><div><div className="prototype-row"><h3>{event.message ?? STAGE_NAMES[event.type] ?? event.type}</h3><time>{when(event.at)}</time></div><p>{event.type} · #{event.seq}</p></div></li>) : run.logs?.map((log, index) => <li key={index}><span className="prototype-timeline-dot" /><div><h3>{log.message}</h3><p>{log.phase} · {when(log.at)}</p></div></li>)}{!events.length && !run.logs?.length && <li>等待第一条运行事件。</li>}</ol>}
        {tab === "source" && <pre className="prototype-code"><code>{run.source?.candidate || "尚未生成候选代码。"}</code></pre>}
        {tab === "tests" && <TestReport run={run} />}
        </div>
      </section><div>{jobResource.data && <RunControl config={config} wallet={wallet} job={jobResource.data.job} run={run} onChange={() => setRefresh((value) => value + 1)} />}
      <section className="prototype-panel prototype-latest-run"><h2>运行信息</h2><dl><div><dt>开始时间</dt><dd>{when(run.startedAt)}</dd></div><div><dt>结束时间</dt><dd>{when(run.finishedAt)}</dd></div>{run.model && <><div><dt>模型请求</dt><dd>{run.model.requestedModel}</dd></div><div><dt>模型报告</dt><dd>{run.model.reportedModel ?? "服务未报告"}</dd></div></>}</dl>{jobId && <Link href={`/evidence/jobs/${jobId}`}>核对验收与结算证据</Link>}</section></div></div>
    </>}</>;
}
function TestReport({ run }: { run: PrototypeRun }) {
  return <><div className="prototype-report-summary"><div><h3>服务方公开测试</h3><b>{run.publicTests ? `${run.publicTests.passed}/${run.publicTests.total} 通过` : "尚未完成"}</b></div><div><h3>验收者独立测试</h3><b>{run.verification ? `${run.verification.summary.passed}/${run.verification.summary.total} 通过` : "尚未完成"}</b></div></div>
    {run.verification && <table className="prototype-table"><thead><tr><th>用例编号</th><th>结果</th><th>执行时间</th></tr></thead><tbody>{run.verification.cases.map((item) => <tr key={item.caseId}><td>{item.caseId}</td><td><span className={item.result === "pass" ? "prototype-pass" : "prototype-error-text"}>{item.result === "pass" ? "通过" : item.result === "fail" ? "失败" : item.result}</span></td><td>{item.durationMs} ms</td></tr>)}</tbody></table>}
    </>;
}

interface EvidenceResponse {
  job: LocalJob; runs: PrototypeRun[]; verified: boolean; missing: { field: string; reason: string }[];
  artifacts: PrototypeRun["artifacts"]; transactions: PrototypeRun["transactions"];
  settlement: PrototypeRun["settlement"];
  balances: { before: PrototypeRun["balanceBefore"]; after: PrototypeRun["balanceAfter"];
    beforeBlock?: string | null; afterBlock?: string | null;
    jobAttributedDelta?: Balances | null; windowDelta?: Balances | null; otherActivityDelta?: Balances | null;
    windowContainsOtherActivity?: boolean | null;
    attribution?: { verified: boolean; windowContainsOtherActivity?: boolean; transfers?: { phase: string; to: string; valueBaseUnits: string }[] } | null;
  };
}
function EvidencePage({ id }: { id: string }) {
  const resource = useResource<EvidenceResponse>(`/evidence/jobs/${encodeURIComponent(id)}`);
  const [exporting, setExporting] = useState(false); const [error, setError] = useState<string | null>(null);
  const data = resource.data; const run = data?.runs.at(-1);
  const exportEvidence = async () => {
    setExporting(true); setError(null);
    try { const evidence = await apiGet<unknown>(`/evidence/jobs/${id}`); downloadJson(`agentbounty-job-${id}-evidence.json`, evidence); }
    catch (caught) { setError(walletError(caught)); } finally { setExporting(false); }
  };
  return <><div className="task-breadcrumb"><Link href={`/jobs/${id}`}>任务 #{id}</Link><span>/</span><span>记录</span></div><PageIntro title="评测与结算" description=""><button data-testid="export-evidence" className="secondary" disabled={!data || exporting} onClick={exportEvidence}>{exporting ? "读取中…" : "导出记录"}</button></PageIntro>
    <ResourceState loading={resource.loading} error={resource.error} />{error && <Notice text={error} error />}
    {data && <><div className="prototype-evidence-heading"><State job={data.job} />{data.settlement && <span className={data.verified ? "prototype-pass" : "prototype-error-text"}>{data.verified ? "结算凭据已核对" : "结算凭据待核对"}</span>}</div>
      <TaskResults run={run} status={data.job.status} />
      {run?.verification && <div className="evidence-cases"><table className="prototype-table"><thead><tr><th>隐藏测试</th><th>结果</th><th>耗时</th></tr></thead><tbody>{run.verification.cases.map((item, index) => <tr key={item.caseId}><td>{String(index + 1).padStart(2, "0")}</td><td className={item.result === "pass" ? "prototype-pass" : "prototype-error-text"}>{item.result === "pass" ? "通过" : item.result === "fail" ? "未通过" : item.result}</td><td>{item.durationMs} ms</td></tr>)}</tbody></table></div>}
      {["Completed", "Rejected", "Expired"].includes(data.job.status) && <TaskSettlement id={id} status={data.job.status} />}
      <details className="quiet-details"><summary>链上交易 · {data.transactions.length}</summary><div className="prototype-table-scroll"><table className="prototype-table"><thead><tr><th>操作</th><th>区块</th><th>交易哈希</th></tr></thead><tbody>{data.transactions.map(tx => <tr key={tx.hash}><td>{tx.command}</td><td>{tx.blockNumber}</td><td><CopyValue value={tx.hash} label="交易哈希" /></td></tr>)}</tbody></table></div></details>
      <details className="quiet-details"><summary>工件记录 · {data.artifacts.length}</summary><div className="prototype-table-scroll"><table className="prototype-table"><thead><tr><th>工件</th><th>CID</th></tr></thead><tbody>{data.artifacts.map(artifact => <tr key={artifact.cid}><td>{artifact.kind}</td><td><CopyValue value={artifact.cid} label="工件 CID" /></td></tr>)}</tbody></table></div></details>
      {data.missing.length > 0 && <details className="quiet-details"><summary>待核对项 · {data.missing.length}</summary>{data.missing.map(item => <p key={item.field}>{item.field}：{item.reason}</p>)}</details>}
    </>}</>;
}

function DemoPage({ config }: { config: PrototypeConfig }) {
  return <><PageIntro title="运行方式" description="所有任务使用本地链与无价值测试资产；两种运行方式保留各自的来源标识。" />
    <div className="prototype-columns"><section className="prototype-panel prototype-mode-card"><span className="prototype-eyebrow">确定性回归</span><h2>脚本回归</h2><p>使用冻结任务与候选代码，完整执行公开测试、独立验收、交付提交和链上结算。适合检查产品流程。</p><p className="prototype-muted">模型调用：0 次</p><Link href="/create" className="prototype-button">准备一项任务</Link></section><section className="prototype-panel prototype-mode-card"><span className="prototype-eyebrow">模型生成</span><h2>真实模型执行</h2><p>服务方启动后，由已配置模型生成候选修复。公开测试反馈进入有限重试；最终交付由独立验收者判断。</p><p className="prototype-muted">在已托管任务中显式选择“真实模型”后启动。</p><Link href="/jobs" className="prototype-button secondary">查看可执行任务</Link></section></div>
    <section className="prototype-panel prototype-demo-path"><h2>操作顺序</h2><ol><li>需求方准备任务</li><li>钱包创建并托管预算</li><li>服务方启动运行</li><li>独立验收者验证</li><li>核对证据与资金变化</li></ol><div className="prototype-row"><p>部署环境 {short(config.deployment.environmentId)} · BOUNTY · Anvil 31337</p><Link href="/local">打开链上总览</Link></div></section>
  </>;
}
