"use client";
import { useState } from "react";
import { createWalletClient, custom, decodeFunctionData, type Address, type Hex } from "viem";
import { foundry } from "viem/chains";
import { apiSigned, type PrototypeConfig, type PrototypeRun } from "@/lib/prototype-api";
import { checkWallet, localPublicClient, walletError, type InjectedWallet } from "@/lib/prototype-wallet";
import type { LocalJob } from "@/lib/local-demo";
import { TaskResults } from "./task-results";
import { TaskCode } from "./task-code";
type Candidate = { source:string; initial:string; hash:Hex; frozen:boolean; stage:string };
type Pending = { nonce:number; commitment:Hex; hash?:Hex };
export function InteractiveWorkspace({config,wallet,job,run,onChange}:{config:PrototypeConfig;wallet:{provider:InjectedWallet|null;address:Address|null;chainId:number|null};job:LocalJob;run:PrototypeRun;onChange:()=>void}) {
  const [candidate,setCandidate]=useState<Candidate|null>(null); const [error,setError]=useState(""); const [busy,setBusy]=useState("");
  const [result,setResult]=useState<{summary:{passed:number;total:number;failed:number;timedOut:number};previewHash:string}|null>(null);
  const [notice,setNotice]=useState("");
  const [testPhase,setTestPhase]=useState("");
  const canWrite=wallet.chainId===31337&&wallet.address?.toLowerCase()===job.provider.toLowerCase()&&job.status==="Funded";
  const key=`agentbounty:submission:${config.deployment.environmentId}:${run.runId}`;
  const isProvider=wallet.chainId===31337 && wallet.address?.toLowerCase()===job.provider.toLowerCase();
  const canDownload=wallet.chainId===31337 && wallet.address?.toLowerCase()===job.client.toLowerCase() && job.status==="Completed" && run.artifacts.some(a=>a.mediaType==="application/vnd.agentbounty.source.aes-256-gcm");
  async function read(action:"candidate"|"download") {
    if (!wallet.provider || !wallet.address) return;
    setBusy(action); setError("");
    try {
      const request={path:`/interactive/${run.runId}/${action}`,action:`interactive.${action}`,jobId:job.jobId,data:{runId:run.runId},wallet:wallet.provider,address:wallet.address,config};
      if(action==="candidate") { setCandidate(await apiSigned<Candidate>(request)); setResult(null); }
      else {
        const {bytesBase64}=await apiSigned<{bytesBase64:string}>(request);
        const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(bytesBase64), c=>c.charCodeAt(0))]));
        const link=document.createElement("a"); link.href=url; link.download="solution.py"; link.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
      }
    } catch(e){setError(walletError(e));} finally{setBusy("");}
  }
  async function signed<T>(action:string) {
    if(!wallet.provider||!wallet.address||!candidate)throw new Error("请连接服务方钱包");
    return apiSigned<T>({path:`/interactive/${run.runId}/${action}`,action:`interactive.${action}`,jobId:job.jobId,data:{candidateHash:candidate.hash},wallet:wallet.provider,address:wallet.address,config,onSigned:action==="test"?()=>setTestPhase("正在运行公开测试…"):undefined});
  }
  async function submit() {
    if(!wallet.provider||!wallet.address||!candidate)return;
    await checkWallet(wallet.provider,wallet.address);
    const client=localPublicClient(config);
    const current=await client.readContract({address:config.deployment.escrowAddress,abi:config.abis.escrow,functionName:"getJob",args:[BigInt(job.jobId)]}) as {status:number};
    if(Number(current.status)!==1){setNotice("已提交，等待评测");onChange();return;}
    let pending:Pending|null=JSON.parse(localStorage.getItem(key)??"null");
    if(!pending){
      const pack=await signed<{deliveryCommitment:Hex}>("package");
      if(!pack.deliveryCommitment)throw new Error("未能固定交付，请检查测试环境");
      await checkWallet(wallet.provider,wallet.address);
      pending={commitment:pack.deliveryCommitment,nonce:await client.getTransactionCount({address:wallet.address,blockTag:"pending"})};
      localStorage.setItem(key,JSON.stringify(pending));
      try {
        pending.hash=await createWalletClient({account:wallet.address,chain:foundry,transport:custom(wallet.provider)}).writeContract({address:config.deployment.escrowAddress,abi:config.abis.escrow,functionName:"submit",args:[BigInt(job.jobId),pending.commitment,"0x"],nonce:pending.nonce});
        localStorage.setItem(key,JSON.stringify(pending));
      } catch(e){let cause:unknown=e; for(let depth=0;cause&&depth<8;depth++){const item=cause as {code?:number;name?:string;cause?:unknown};if(item.code===4001||item.name==="UserRejectedRequestError"){localStorage.removeItem(key);break;}cause=item.cause;}throw e;}
    }
    if(!pending.hash){
      const head=await client.getBlockNumber();
      for(let n=head;n>=BigInt(0)&&n+BigInt(128)>=head;n--){
        const block=await client.getBlock({blockNumber:n,includeTransactions:true});
        const tx=block.transactions.find(t=>typeof t!=="string"&&t.from.toLowerCase()===wallet.address!.toLowerCase()&&t.nonce===pending!.nonce);
        if(tx&&typeof tx!=="string"){
          const decoded=decodeFunctionData({abi:config.abis.escrow,data:tx.input});
          if(tx.to?.toLowerCase()!==config.deployment.escrowAddress.toLowerCase()||decoded.functionName!=="submit"||decoded.args?.[0]!==BigInt(job.jobId)||decoded.args?.[1]!==pending.commitment)throw new Error("原交易序号已被其他交易使用，请核对钱包记录");
          pending.hash=tx.hash;localStorage.setItem(key,JSON.stringify(pending));break;
        }
      }
      if(!pending.hash)throw new Error("原钱包请求结果未知，请先检查钱包；不会重复发送");
    }
    const receipt=await client.waitForTransactionReceipt({hash:pending.hash,timeout:60000});
    if(receipt.status!=="success"){localStorage.removeItem(key);throw new Error("交易已回滚，可重新提交固定版本");}
    setNotice("已提交，等待评测");onChange();
  }
  async function act(action:"test"|"submit"){
    setBusy(action);setError("");if(action==="test"){setResult(null);setTestPhase("等待钱包签名…");}try{if(action==="test")setResult(await signed("test"));else await submit();}catch(e){setError(walletError(e));}finally{setBusy("");setTestPhase("");}
  }
  return <section className="oi-workspace" aria-label="代码与提交">
    {isProvider && <><button disabled={!!busy} onClick={()=>read("candidate")}>{candidate?"刷新代码":"预览代码"}</button><TaskCode initial={candidate?.initial} candidate={candidate?.source} /></>}
    {canDownload && <button disabled={!!busy} onClick={()=>read("download")}>下载源码</button>}
    {job.status==="Funded"&&<div className="workspace-submit"><p className="workspace-hint" role="status">{busy==="submit" ? "等待钱包确认" : result ? `公开测试 ${result.summary.passed}/${result.summary.total}${result.previewHash!==candidate?.hash?" · 代码已更新":""}` : !canWrite ? "切换至服务方钱包后提交" : candidate?.frozen ? "交付版本已固定" : "修改后请刷新预览"}</p><div className="prototype-actions"><button className="secondary" disabled={!canWrite||!!busy||!candidate||candidate.frozen} onClick={()=>act("test")}>{busy==="test"?"自测中…":"自测"}</button><button disabled={!canWrite||!!busy||!candidate} onClick={()=>act("submit")}>{busy==="submit"?"提交中…":"提交评测"}</button></div></div>}
    {busy==="test" && <p className="prototype-notice" role="status">{testPhase}</p>}
    {result && <p className={`prototype-notice ${result.summary.passed===result.summary.total && result.summary.total>0 ? "" : "is-error"}`} role="status">{result.previewHash!==candidate?.hash ? "代码已更新，请重新自测" : `自测${result.summary.passed===result.summary.total && result.summary.total>0 ? "通过" : "未通过"} · ${result.summary.passed}/${result.summary.total}`}</p>}
    <TaskResults run={result && result.previewHash===candidate?.hash ? {...run,publicTests:result.summary} : run} status={job.status} />
    {notice&&job.status==="Funded"&&<p role="status">{notice}</p>}{error&&<p className="prototype-error-text" role="alert">{error}</p>}
  </section>;
}
