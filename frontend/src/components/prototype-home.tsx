"use client";

import Link from "next/link";
import archive from "@/lib/demo-archive.json";
import { useEffect, useState } from "react";
import { JOB_STATES, STATE_LABELS, formatBounty, type LocalJob } from "@/lib/local-demo";
import type { JobsResponse, PrototypeConfig } from "@/lib/prototype-api";
import { useResource } from "./prototype-resource";

function taskTitle(job: LocalJob, config: PrototypeConfig | null) {
  const indexed = job as LocalJob & { title?: string; templateId?: string };
  return indexed.title ?? job.run?.title ?? config?.templates?.find(t => t.id === indexed.templateId)?.title ?? `任务 #${job.jobId}`;
}

export function PrototypeHome({ config, loading }: { config: PrototypeConfig | null; loading: boolean }) {
  const [status, setStatus] = useState("");
  const [cursor, setCursor] = useState("");
  const [refresh, setRefresh] = useState(0);
  const resource = useResource<JobsResponse>(config ? `/relay/jobs?limit=6${status ? `&status=${status}` : ""}${cursor ? `&cursor=${cursor}` : ""}` : null, refresh);
  useEffect(() => {
    const timer = setInterval(() => setRefresh(value => value + 1), 5000);
    return () => clearInterval(timer);
  }, []);
  const archivedThrough = config?.deployment.environmentId === archive.environmentId && config.deployment.escrowAddress.toLowerCase() === archive.escrowAddress.toLowerCase() ? BigInt(archive.throughJobId) : BigInt(0);
  const jobs = (resource.data?.jobs ?? []).filter(job => BigInt(job.jobId) > archivedThrough);
  const nextCursor = resource.data?.nextCursor && BigInt(resource.data.nextCursor) > archivedThrough ? resource.data.nextCursor : null;
  return <section className="task-index">
    <div className="index-heading"><h1>任务</h1><Link className="prototype-button" href="/create">发布任务</Link></div>
    <div className="index-tools">
      <label className="index-filter"><span className="sr-only">任务状态</span><select data-testid="status-filter" value={status} onChange={event => { setStatus(event.target.value); setCursor(""); }}>
        <option value="">全部任务</option>{JOB_STATES.map(state => <option value={state} key={state}>{STATE_LABELS[state]}</option>)}
      </select></label>
      <span className="index-column-label">预算 · BOUNTY</span>
    </div>
    {resource.error && <div className="prototype-notice is-error" role="alert">{resource.error}<button className="secondary" onClick={() => setRefresh(value => value + 1)}>重试</button></div>}
    {(loading || resource.loading) && !jobs.length && <p className="bounty-loading" role="status">读取任务中…</p>}
    <div className="task-ledger" aria-label="任务列表">
      {jobs.map(job => <Link className="task-row" data-testid={`job-${job.jobId}`} href={`/jobs/${job.jobId}`} key={job.jobId}>
        <span className="task-number">#{job.jobId.padStart(3, "0")}</span>
        <h2>{taskTitle(job, config)}</h2>
        <span className={`task-status state-${job.status.toLowerCase()}`} data-status={job.status}>{STATE_LABELS[job.status] ?? job.status}</span>
        <span className="task-budget">{formatBounty(job.budgetBaseUnits)}<span className="mobile-budget-unit"> BOUNTY</span></span>
      </Link>)}
    </div>
    {!loading && !resource.loading && !resource.error && config && !jobs.length && <div className="index-empty">暂无{status ? "符合条件的" : ""}任务</div>}
    <div className="prototype-pagination">{cursor && <button className="secondary" onClick={() => setCursor("")}>最新任务</button>}{nextCursor && <button className="secondary" onClick={() => setCursor(nextCursor!)}>更早的任务</button>}</div>
  </section>;
}
