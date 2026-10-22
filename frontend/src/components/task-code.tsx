"use client";

import { useState } from "react";

export function TaskCode({ initial, candidate, live = false }: { initial?: string; candidate?: string; live?: boolean }) {
  const [version, setVersion] = useState<"initial" | "candidate">("candidate");
  const code = version === "initial" ? initial : candidate;
  return <div className="task-code">
    <div className="task-code-toolbar"><span className="task-code-file">solution.py</span><div className="code-switch" aria-label="代码版本">
      <button className="secondary" aria-pressed={version === "initial"} onClick={() => setVersion("initial")}>初始代码</button>
      <button className="secondary" aria-pressed={version === "candidate"} onClick={() => setVersion("candidate")}>{live ? "当前代码" : "交付代码"}</button>
    </div></div>
    {code ? <pre className="task-code-source" data-testid="oi-candidate" tabIndex={0} aria-label={version === "initial" ? "初始代码" : "交付代码"}><code>{code.trimEnd().split("\n").map((line, index) => <span className="task-code-line" key={index}><span className="task-code-number" aria-hidden="true">{index + 1}</span><span>{line || " "}</span></span>)}</code></pre> : <div className="task-code-waiting" role="status">等待 AI 作答</div>}
  </div>;
}
