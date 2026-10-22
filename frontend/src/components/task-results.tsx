import type { PrototypeRun } from "@/lib/prototype-api";
export function TaskResults({ run, status }: { run?: PrototypeRun; status: string }) {
  return <section className="task-results" aria-label="评测结果">{[["公开测试", run?.publicTests], ["隐藏测试", run?.verification?.summary]].map(([label, raw]) => {
    const result = typeof raw === "object" ? raw : undefined;
    const passed = result && result.total > 0 && result.passed === result.total;
    return <div className="task-result" key={String(label)}><span>{String(label)}</span>{result && result.total > 0 ? <><strong className={passed ? "prototype-pass" : "prototype-error-text"}>{result.passed}<small> / {result.total}</small></strong><span className={passed ? "prototype-pass" : "prototype-error-text"}>{passed ? "通过" : "未通过"}</span></> : <p role="status">{status === "Submitted" && label === "隐藏测试" ? "评测中…" : "待评测"}</p>}</div>;
  })}</section>;
}
