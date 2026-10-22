"use client";
import { useState } from "react";
const caseText = (cases: {input:unknown;expected:unknown}[]) => "[\n" + cases.map(c=>"  "+JSON.stringify(c)).join(",\n") + "\n]";
export const DEMO_QUESTION = {
  title: "稳定去重",
  description: "实现 solve(payload)：输入整数数组，移除重复项并保留首次出现的顺序，返回数组。",
  initialSource: "def solve(payload):\n    return sorted(set(payload))\n",
  publicCases: caseText([{input:[],expected:[]},{input:[3,1,3,2],expected:[3,1,2]}]),
  privateCases: caseText([{input:[2,2,1,2,0],expected:[2,1,0]},{input:[-1,0,-1,3],expected:[-1,0,3]},{input:[7],expected:[7]}]),
};
export type QuestionDraft = typeof DEMO_QUESTION;
export function CustomTaskForm({value,onChange,disabled}:{value:QuestionDraft;onChange:(v:QuestionDraft)=>void;disabled:boolean}) {
  const [cases, setCases] = useState<"publicCases" | "privateCases">("publicCases");
  const field=(key:keyof QuestionDraft,label:string,rows:number)=><label className="prototype-field" key={key}><span className={key.endsWith("Cases") ? "sr-only" : undefined}>{label}</span>{key === "title" ? <input aria-label={label} value={value[key]} disabled={disabled} onChange={e=>onChange({...value,[key]:e.target.value})} /> : <textarea className={key === "initialSource" || key.endsWith("Cases") ? "oi-code-input" : undefined} spellCheck={false} aria-label={label} rows={rows} value={value[key]} disabled={disabled} onChange={e=>onChange({...value,[key]:e.target.value})} />}</label>;
  return <div className="oi-question">
    <fieldset disabled={disabled}><div className="form-section-heading"><h2>题目</h2><button type="button" className="text-button secondary" onClick={()=>onChange({...DEMO_QUESTION})}>填入示例</button></div>
      {field("title","标题",1)}{field("description","要求",3)}{field("initialSource","初始代码",3)}
    </fieldset>
    <div className="form-section-heading test-editor-heading"><h2>测试用例</h2><div className="code-switch" aria-label="测试类型">{(["publicCases", "privateCases"] as const).map(key => <button type="button" className="secondary" key={key} aria-pressed={cases === key} onClick={() => setCases(key)}>{key === "publicCases" ? "公开" : "隐藏"}</button>)}</div></div>
    {field(cases, cases === "publicCases" ? "公开测试 · JSON" : "隐藏测试 · JSON", 6)}
  </div>;
}
