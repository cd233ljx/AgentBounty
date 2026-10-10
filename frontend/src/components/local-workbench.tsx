"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  JOB_STATES, ROLE_LABELS, STATE_LABELS, formatBounty, isLocalDashboard,
  type BalanceRole, type JobState, type LocalDashboard, type LocalJob, type LocalRun,
  type TestSummary,
} from "@/lib/local-demo";

const BALANCE_ROLES: BalanceRole[] = ["client", "provider", "evaluator", "treasury", "escrow"];
type Tab = "timeline" | "source" | "diff" | "report";
const TABS: { id: Tab; label: string }[] = [
  { id: "timeline", label: "执行时间线" }, { id: "source", label: "代码交付" },
  { id: "diff", label: "代码差异" }, { id: "report", label: "独立验收" },
];
const PHASE_LABELS: Record<string, string> = {
  Preparing: "准备任务", Generating: "准备交付", Testing: "公开测试", Packaging: "归档工件",
  Submitted: "等待验收", Evaluating: "独立验收", Completed: "完成分账", Rejected: "拒绝退款",
};
const ARTIFACT_LABELS: Record<string, string> = {
  input: "初始代码", "public-cases": "公开测试案例", task: "任务清单",
  candidate: "交付代码", delivery: "交付清单", report: "独立验收报告",
};
const CASE_RESULT_LABELS: Record<string, string> = {
  pass: "通过", fail: "失败", timeout: "超时", error: "执行错误",
  passed: "通过", failed: "失败", infrastructure_error: "基础设施故障",
};
interface InjectedProvider {
  request(options: { method: string }): Promise<unknown>;
  on?(event: string, listener: (value: unknown) => void): void;
  removeListener?(event: string, listener: (value: unknown) => void): void;
}
function injectedWallet(): InjectedProvider | undefined {
  return (window as Window & { ethereum?: InjectedProvider }).ethereum;
}
function dateTime(value: string, seconds = false): string {
  const date = new Date(seconds ? Number(value) * 1000 : value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString("zh-CN", {
    timeZone: "Asia/Shanghai", hour12: false,
  });
}
function roleLabel(role: string): string {
  return ROLE_LABELS[role as keyof typeof ROLE_LABELS] ?? role;
}
function StatusBadge({ state }: { state: JobState }) {
  return <span className={`local-badge state-${state}`}>{STATE_LABELS[state]} · {state}</span>;
}
function TestResult({ title, summary }: { title: string; summary: TestSummary }) {
  return <div className="local-test-summary">
    <span>{title}</span><strong>{summary.passed} / {summary.total} 通过</strong>
    <small>{summary.failed} 失败 · {summary.timedOut} 超时</small>
  </div>;
}
function CodeDiff({ source }: { source: LocalRun["source"] }) {
  const before = source.initial.replace(/\n$/, "").split("\n");
  const after = source.candidate.replace(/\n$/, "").split("\n");
  const rows: { kind: string; text: string }[] = [];
  if (before.length * after.length > 250_000) {
    rows.push(...before.map(text => ({ kind: "removed", text })),
      ...after.map(text => ({ kind: "added", text })));
  } else {
    const lengths = Array.from({ length: before.length + 1 }, () => new Uint32Array(after.length + 1));
    for (let i = before.length - 1; i >= 0; i--) {
      for (let j = after.length - 1; j >= 0; j--) {
        lengths[i][j] = before[i] === after[j] ? lengths[i + 1][j + 1] + 1 :
          Math.max(lengths[i + 1][j], lengths[i][j + 1]);
      }
    }
    let i = 0, j = 0;
    while (i < before.length || j < after.length) {
      if (i < before.length && j < after.length && before[i] === after[j]) {
        rows.push({ kind: "context", text: before[i++] }); j++;
      } else if (i < before.length && (j === after.length || lengths[i + 1][j] >= lengths[i][j + 1])) {
        rows.push({ kind: "removed", text: before[i++] });
      } else rows.push({ kind: "added", text: after[j++] });
    }
  }
  return <pre className="local-code local-diff" aria-label="初始代码与实际交付的差异">
    <code>{rows.map((row, index) => <span key={index} className={row.kind}>
      {row.kind === "added" ? "+" : row.kind === "removed" ? "-" : " "} {row.text}{"\n"}
    </span>)}</code>
  </pre>;
}
function WalletConnection() {
  const [address, setAddress] = useState("");
  const [chainId, setChainId] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [connecting, setConnecting] = useState(false);
  useEffect(() => {
    const wallet = injectedWallet();
    const accountsChanged = (value: unknown) => {
      setAddress(Array.isArray(value) && typeof value[0] === "string" ? value[0] : "");
    };
    const chainChanged = (value: unknown) => setChainId(typeof value === "string" ? Number(value) : null);
    wallet?.on?.("accountsChanged", accountsChanged);
    wallet?.on?.("chainChanged", chainChanged);
    return () => {
      wallet?.removeListener?.("accountsChanged", accountsChanged);
      wallet?.removeListener?.("chainChanged", chainChanged);
    };
  }, []);
  async function connect() {
    const wallet = injectedWallet();
    if (!wallet) { setMessage("未检测到浏览器钱包。链上查询仍可使用。"); return; }
    setConnecting(true); setMessage("");
    try {
      const accounts = await wallet.request({ method: "eth_requestAccounts" });
      const chain = await wallet.request({ method: "eth_chainId" });
      setAddress(Array.isArray(accounts) && typeof accounts[0] === "string" ? accounts[0] : "");
      setChainId(typeof chain === "string" ? Number(chain) : null);
    } catch { setMessage("钱包连接未完成，可再次连接。"); }
    finally { setConnecting(false); }
  }
  return <div className="local-wallet">
    <button className="local-button secondary" onClick={connect} disabled={connecting}>
      {connecting ? "连接中…" : address ? `${address.slice(0, 6)}…${address.slice(-4)}` : "连接浏览器钱包"}
    </button>
    {address && <span className={chainId === 31337 ? "local-positive" : "local-negative"}>
      {chainId === 31337 ? "钱包网络 31337" : `钱包网络 ${chainId ?? "未知"} · 请切换到 Anvil 31337`}
    </span>}
    {message && <span role="status">{message}</span>}
  </div>;
}
function RunContent({ run, tab }: { run: LocalRun | null; tab: Tab }) {
  if (!run) return <div className="local-empty">本任务未附执行证据。早期 M1 合成链上演示不包含 Python 执行与独立验收记录。</div>;
  if (!run.verified) return <div className="local-alert" role="alert">执行证据核验失败，代码与报告暂不可展示。请复核链上承诺与本地工件。</div>;
  if (tab === "source") return <div className="local-source-grid">
    <section><h3>初始错误实现</h3><pre className="local-code"><code>{run.source.initial}</code></pre></section>
    <section><h3>实际交付实现</h3><pre className="local-code"><code>{run.source.candidate}</code></pre></section>
  </div>;
  if (tab === "diff") return <><p className="local-muted">由本次初始文件与交付文件计算；绿色为新增，红色为删除。</p><CodeDiff source={run.source} /></>;
  if (tab === "report") return <>
    {run.publicTests ? <TestResult title="服务方公开测试" summary={run.publicTests} /> :
      <div className="local-empty">尚无服务方公开测试结果。</div>}
    {run.verification ? <>
      <TestResult title="验收者独立测试" summary={run.verification.summary} />
      <p className="local-muted">裁定：{run.verification.verdict === "pass" ? "通过" : run.verification.verdict === "fail" ? "未通过" : "验收基础设施故障"}。以独立验收报告和真实结算回执为准。</p>
      <table className="local-table"><thead><tr><th>冻结用例</th><th>结果</th><th>执行耗时</th></tr></thead>
        <tbody>{run.verification.cases.map(item => <tr key={item.caseId}>
          <td className="local-mono">{item.caseId}</td><td>{CASE_RESULT_LABELS[item.result] ?? item.result}</td><td>{item.durationMs} ms</td>
        </tr>)}</tbody>
      </table>
    </> : <div className="local-empty">尚无独立验收报告。</div>}
  </>;
  return <ol className="local-timeline">
    {run.logs.map((log, index) => <li key={`${log.at}-${index}`}>
      <span className="local-timeline-dot" /><div><span className="local-phase">{PHASE_LABELS[log.phase] ?? log.phase} · {log.phase}</span>
        <time dateTime={log.at}>{dateTime(log.at)}</time><p>{log.message}</p>
      </div>
    </li>)}
    {run.logs.length === 0 && <li>本次运行尚无执行日志。</li>}
  </ol>;
}
function JobEvidence({ job }: { job: LocalJob }) {
  const run = job.run;
  return <aside className="local-panel local-proof" aria-label="链上与内容证据">
    <div className="local-panel-heading"><h2>证据与资金</h2><span>链上可复核</span></div>
    <dl className="local-details">
      <dt>需求方</dt><dd>{job.client}</dd><dt>服务方</dt><dd>{job.provider}</dd>
      <dt>验收者</dt><dd>{job.evaluator}</dd><dt>到期时间（链上）</dt><dd>{dateTime(job.expiredAt, true)}</dd>
    </dl>
    <details className="local-commitments"><summary>任务与交付承诺</summary><dl className="local-details">
      <dt>description · bytes32</dt><dd>{job.description}</dd>
      <dt>deliverable · bytes32</dt><dd>{job.deliverable}</dd>
    </dl><p className="local-muted">承诺是 CID 字符串的 keccak256，不能从 bytes32 反推出 CID。</p></details>
    {run?.verified && <>
      <h3>已确认交易</h3><div className="local-transactions">
        {run.transactions.map(tx => <details key={tx.hash}>
          <summary><span>{roleLabel(tx.role)} · {tx.command}</span><span>区块 {tx.blockNumber}</span></summary>
          <p className="local-hash">{tx.hash}</p><small className="local-positive">真实回执 · success</small>
        </details>)}
      </div>
      {run.balanceBefore && run.balanceAfter && <>
        <h3>本任务余额变化</h3><p className="local-muted">单位：无价值 BOUNTY</p>
        <table className="local-table local-balance-table"><thead><tr><th>角色</th><th>前 → 后</th><th>变化</th></tr></thead>
          <tbody>{BALANCE_ROLES.map(role => {
            const before = run.balanceBefore![role], after = run.balanceAfter![role];
            const delta = BigInt(after) - BigInt(before);
            return <tr key={role}><td>{ROLE_LABELS[role]}</td><td>{formatBounty(before)} → {formatBounty(after)}</td>
              <td className={delta > BigInt(0) ? "local-positive" : delta < BigInt(0) ? "local-negative" : ""}>
                {delta > BigInt(0) ? "+" : ""}{formatBounty(delta.toString())}
              </td></tr>;
          })}</tbody>
        </table>
      </>}
      <h3>内容与 CID</h3><div className="local-artifacts">
        {run.artifacts.map(artifact => <details key={`${artifact.kind}-${artifact.cid}`}>
          <summary>{ARTIFACT_LABELS[artifact.kind] ?? artifact.kind} <span>{artifact.byteLength} B</span></summary>
          <dl className="local-details"><dt>文件</dt><dd>{artifact.logicalPath}</dd><dt>CID</dt><dd>{artifact.cid}</dd>
            <dt>原始内容 keccak256</dt><dd>{artifact.contentHash}</dd><dt>CID 承诺</dt><dd>{artifact.cidCommitment}</dd></dl>
        </details>)}
      </div>
      {run.settlement && <details className="local-settlement" open>
        <summary>报告与结算绑定 <span className={run.settlement.verified ? "local-positive" : "local-negative"}>
          {run.settlement.verified ? "已核验" : "核验失败"}</span></summary>
        <dl className="local-details"><dt>报告 CID</dt><dd>{run.settlement.reportCid}</dd>
          <dt>报告承诺</dt><dd>{run.settlement.reason}</dd><dt>真实 calldata reason</dt><dd>{run.settlement.decodedReason}</dd>
          <dt>结算交易</dt><dd>{run.settlement.transactionHash}</dd></dl>
      </details>}
    </>}
  </aside>;
}

export function LocalWorkbench() {
  const [data, setData] = useState<LocalDashboard | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState("");
  const [filter, setFilter] = useState<JobState | "all">("all");
  const [tab, setTab] = useState<Tab>("timeline");
  const request = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    setLoading(true);
    try {
      const response = await fetch("/api/local-demo", { cache: "no-store", signal: controller.signal });
      const result: unknown = await response.json();
      if (!response.ok || !isLocalDashboard(result)) throw new Error("Unavailable");
      setData(result); setError("");
    } catch {
      if (!controller.signal.aborted) {
        setData(null);
        setError("无法读取最新本地证据。请确认 Anvil、本地部署与 plugin 构建可用，再刷新。上次快照已收起，页面不会显示占位数据。");
      }
    } finally { if (!controller.signal.aborted) setLoading(false); }
  }, []);
  useEffect(() => {
    void refresh();
    return () => request.current?.abort();
  }, [refresh]);
  const jobs = data?.jobs.filter(job => filter === "all" || job.status === filter) ?? [];
  const selected = jobs.find(job => job.jobId === selectedId) ?? jobs[0];
  const completed = data?.jobs.filter(job => job.status === "Completed").length ?? 0;
  return <div className="local-workbench">
    <header className="local-header"><a href="/local" className="local-brand">AgentBounty<span>基于 Souq · 课程演示</span></a>
      <div className="local-header-actions"><span className={`local-network ${data ? "" : "offline"}`}><i />
        {data ? `Anvil · ${data.deployment.chainId}` : "目标网络 Anvil · 31337"}</span><WalletConnection /></div>
    </header>
    <section className="local-intro"><div><p className="local-eyebrow">LOCAL / ON-CHAIN EVIDENCE</p>
      <h1>让交付与资金，都有迹可循。</h1><p>需求方托管预算，服务方交付代码，独立验收者裁定。这里展示真实链上状态与本次执行证据。</p>
    </div><button className="local-button" onClick={() => void refresh()} disabled={loading}>{loading ? "读取链上证据…" : "刷新链上证据 ↻"}</button></section>
    <div className="local-notice"><span className="local-badge scripted">SCRIPTED · 明确演练</span>
      <p>本轮使用固定 Python 修复产物与真实独立测试；模型调用为 0。交易由本地 CLI 发起，页面只读。</p></div>
    {error && <div className="local-alert" role="alert">{error}</div>}
    {data ? <>
      <section className="local-stats" aria-label="真实链上概览">
        <div><span>当前区块</span><strong>#{data.chain.blockNumber}</strong><small>链上时间 {dateTime(data.chain.timestamp, true)}</small></div>
        <div><span>链上任务总数</span><strong>{data.chain.jobCount}</strong><small>当前展示最新 {data.jobs.length} 个任务</small></div>
        <div><span>当前列表完成</span><strong>{completed}</strong><small>完成、拒绝、到期退款均为链上终局</small></div>
        <div><span>托管合约余额</span><strong>{formatBounty(data.balances.escrow)} <em>BOUNTY</em></strong><small>无价值测试币 · 6 位精度</small></div>
      </section>
      <div className="local-workspace">
        <aside className="local-panel local-jobs"><div className="local-panel-heading"><h2>链上任务</h2><span>{jobs.length}</span></div>
          <label className="local-filter">状态筛选<select value={filter} onChange={event => setFilter(event.target.value as JobState | "all")}>
            <option value="all">所有链上状态</option>{JOB_STATES.map(state => <option key={state} value={state}>{STATE_LABELS[state]} · {state}</option>)}
          </select></label>
          <div className="local-job-list">{jobs.map(job => <button key={job.jobId} className={`local-job-card ${selected?.jobId === job.jobId ? "selected" : ""}`}
            onClick={() => { setSelectedId(job.jobId); setTab("timeline"); }} aria-pressed={selected?.jobId === job.jobId}>
            <span className="local-job-id">JOB #{job.jobId}<span>{formatBounty(job.budgetBaseUnits)} BOUNTY</span></span>
            <strong>{job.run?.title ?? "未附执行证据的链上任务"}</strong><StatusBadge state={job.status} />
            <small>{job.run ? `${job.run.templateId} · scripted` : "早期链上演示 / 无运行记录"}</small>
          </button>)}</div>
          {jobs.length === 0 && <p className="local-empty">当前筛选下没有链上任务。</p>}
          <div className="local-cli"><h3>运行一次真实演练</h3><p>在项目终端执行，完成后刷新。</p>
            <code>make demo-success MODE=scripted</code><code>make demo-reject MODE=scripted</code>
          </div>
        </aside>
        <section className="local-panel local-execution" aria-label="所选任务执行详情">
          {selected ? <>
            <div className="local-detail-heading"><p className="local-eyebrow">JOB #{selected.jobId} / {selected.run?.templateId ?? "ON-CHAIN"}</p>
              <h2>{selected.run?.title ?? "链上任务"}</h2><StatusBadge state={selected.status} />
              {selected.run && <p className="local-muted">运行 {selected.run.runId} · 模型调用 {selected.run.modelCalls} 次 · 链下阶段 {PHASE_LABELS[selected.run.stage] ?? selected.run.stage}</p>}
            </div>
            <div className="local-state-legend" aria-label="Souq 六种真实链上状态">{JOB_STATES.map(state => <span key={state} className={selected.status === state ? "active" : ""}>{STATE_LABELS[state]}</span>)}</div>
            <div className="local-tabs" role="tablist" aria-label="任务证据视图">{TABS.map(item => <button key={item.id} role="tab" id={`tab-${item.id}`}
              aria-selected={tab === item.id} aria-controls={`panel-${item.id}`} tabIndex={tab === item.id ? 0 : -1}
              onKeyDown={event => {
                if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                event.preventDefault();
                const index = TABS.findIndex(value => value.id === tab);
                const next = TABS[(index + (event.key === "ArrowRight" ? 1 : -1) + TABS.length) % TABS.length].id;
                setTab(next); document.getElementById(`tab-${next}`)?.focus();
              }} onClick={() => setTab(item.id)}>{item.label}</button>)}</div>
            <div className="local-tab-content" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} tabIndex={0}><RunContent run={selected.run} tab={tab} /></div>
          </> : <div className="local-empty">尚无可展示任务。请在终端运行上方演练命令。</div>}
        </section>
        {selected ? <JobEvidence job={selected} /> : <aside className="local-panel local-proof"><h2>证据与资金</h2><p className="local-empty">选择链上任务后展示。</p></aside>}
      </div>
      <details className="local-deployment"><summary>部署、角色与当前余额 <span>读取于 {dateTime(data.fetchedAt)}</span></summary>
        <div className="local-deployment-grid"><dl className="local-details"><dt>环境 ID</dt><dd>{data.deployment.environmentId}</dd>
          <dt>Escrow</dt><dd>{data.deployment.escrowAddress}</dd><dt>Mock BOUNTY</dt><dd>{data.deployment.tokenAddress}</dd>
          <dt>owner（业务开始前冻结）</dt><dd>{data.deployment.ownerAddress}</dd>
          <dt>平台 / 验收手续费</dt><dd>{data.deployment.platformFeeBP} / {data.deployment.evaluatorFeeBP} BP</dd></dl>
          <table className="local-table"><thead><tr><th>角色</th><th>实际地址</th><th>BOUNTY</th></tr></thead>
            <tbody>{Object.entries(data.roles).map(([role, address]) => <tr key={role}><td>{roleLabel(role)}</td><td className="local-hash">{address}</td>
              <td>{role in data.balances ? formatBounty(data.balances[role as BalanceRole]) : "未采集"}</td></tr>)}</tbody>
          </table></div>
      </details>
    </> : !loading && <div className="local-empty">暂无可用链上快照。恢复本地服务后点击刷新。</div>}
    <footer className="local-footer"><span>AgentBounty · Souq 派生实现</span><span>本地 Anvil 与公开课程样例 · 无价值测试资产 · 上海时间</span></footer>
  </div>;
}
