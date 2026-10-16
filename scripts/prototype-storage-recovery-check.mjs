#!/usr/bin/env node
// Root runs this serially: stop only this project's Kubo at actual Submitted,
// verify no automatic reject, then restore Kubo and finish the original job.
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { PROJECT_ROOT, loadDeployment } from '../plugin/dist/local/manifest.js';
import { LocalWalletAdapter } from '../plugin/dist/local/wallet.js';
import { getRun, RUNTIME_ROOT } from '../plugin/dist/local/prototype/runtime.js';
import { verifyScriptedRun, balancesAt } from '../plugin/dist/local/verify-scripted.js';
const exec = promisify(execFile); const iso = () => new Date().toISOString();
const dir=resolve(PROJECT_ROOT,process.env.AGENTBOUNTY_STORAGE_RECOVERY_OUTPUT ?? 'evidence/m4-20261011-prototype/storage-recovery-'+iso().replace(/[:.]/g,'-'));
assert(dir.startsWith(join(PROJECT_ROOT,'evidence/m4-20261011-prototype')+'/')); await mkdir(dir,{recursive:false});
const runtime=join(PROJECT_ROOT,'plugin/dist/local/prototype/runtime.js');
const report={schemaVersion:'agentbounty.storage-recovery-check.v1',startedAt:iso(),finishedAt:null,status:'RUNNING',observations:[]};
const wallet=await LocalWalletAdapter.fromManifest({role:'client'});const {manifest,abis}=await loadDeployment();report.environmentId=manifest.environmentId;
let restoreRequired=false;
const env={...process.env};delete env.AGENTBOUNTY_PROTO_PAUSE_AFTER_BROADCAST;
async function recordCommand(label, binary, args, options={}) {
  let result;const startedAt=iso();
  try { result=await exec(binary,args,{cwd:PROJECT_ROOT,env,maxBuffer:4*1024*1024,timeout:180000,...options});result.code=0; }
  catch(error){result={code:typeof error.code==='number'?error.code:1,stdout:error.stdout??'',stderr:error.stderr??''};}
  await writeFile(join(dir,label+'.stdout.log'),result.stdout,{flag:'wx'});await writeFile(join(dir,label+'.stderr.log'),result.stderr,{flag:'wx'});
  report.observations.push({label,args,startedAt,finishedAt:iso(),exitCode:result.code});return result;
}
async function restoreKubo(label) {
  const result=await recordCommand(label,'docker',['compose','-f','infra/compose.local.yaml','up','-d','kubo']);assert.equal(result.code,0,'Restore only Kubo');
  for(let i=0;i<120;i++){try{const res=await fetch('http://127.0.0.1:5001/api/v0/version',{method:'POST',signal:AbortSignal.timeout(1000)});if(res.ok){restoreRequired=false;return;}}catch{}await new Promise(resolvePromise=>setTimeout(resolvePromise,250));}
  throw new Error('Kubo did not return ready after restoration');
}
async function chainSnapshot(jobId) {
  const block=await wallet.publicClient.getBlock();const nonces={};for(const role of ['client','provider','evaluator'])nonces[role]=await wallet.publicClient.getTransactionCount({address:manifest.roles[role],blockTag:'pending'});
  return{at:iso(),jobId,jobStatus:(await wallet.getJob(BigInt(jobId))).status,blockNumber:String(block.number),nonces,balances:await balancesAt(wallet,abis.token,block.number)};
}
try {
  const first=spawn(process.execPath,[runtime,'run-new','dedupe-stable-v1','success','scripted'],{cwd:PROJECT_ROOT,env:{...env,AGENTBOUNTY_PROTO_PAUSE_AFTER_BROADCAST:'submit'},detached:true,stdio:['ignore','pipe','pipe']});
  let stdout='',stderr='',buffer='';
  const marker=await new Promise((resolvePromise,reject)=>{
    const timer=setTimeout(()=>{if(first.pid)process.kill(-first.pid,'SIGKILL');reject(new Error('Submit checkpoint timeout'));},120000);
    first.stderr.on('data',bytes=>{stderr+=bytes;});first.stdout.on('data',bytes=>{stdout+=bytes;buffer+=bytes;let newline;while((newline=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,newline);buffer=buffer.slice(newline+1);try{const item=JSON.parse(line);if(item.interruptionPoint==='submit'){clearTimeout(timer);resolvePromise(item);}}catch{}}});
    first.once('error',error=>{clearTimeout(timer);reject(error);});first.once('exit',()=>{clearTimeout(timer);reject(new Error('Worker exited before submit checkpoint'));});
  });
  const closed=new Promise(resolvePromise=>first.once('close',(code,signal)=>resolvePromise({code,signal})));
  process.kill(-first.pid,'SIGKILL');const killed=await closed;assert.equal(killed.signal,'SIGKILL');
  await writeFile(join(dir,'before-interruption.stdout.log'),stdout,{flag:'wx'});await writeFile(join(dir,'before-interruption.stderr.log'),stderr,{flag:'wx'});
  report.runId=marker.runId;report.originalSubmitHash=marker.hash;report.originalSubmitNonce=marker.nonce;
  const initial=JSON.parse(await readFile(join(RUNTIME_ROOT,marker.runId,'evidence.json'),'utf8'));report.jobId=initial.scope.jobId;
  const before=await chainSnapshot(report.jobId);assert.equal(before.jobStatus,2);report.beforeStorageStop=before;
  restoreRequired=true;const stopped=await recordCommand('kubo-stop','docker',['compose','-f','infra/compose.local.yaml','stop','kubo']);assert.equal(stopped.code,0);
  const unavailable=await recordCommand('resume-storage-unavailable',process.execPath,[runtime,'resume',marker.runId]);assert.notEqual(unavailable.code,0,'Unavailable committed artifacts cannot be silently ignored');
  const paused=await chainSnapshot(report.jobId);assert.equal(paused.jobStatus,2);assert.deepEqual(paused.nonces,before.nonces);assert.deepEqual(paused.balances,before.balances);report.whileStorageUnavailable=paused;
  await writeFile(join(dir,'unavailable-run-snapshot.json'),await readFile(join(RUNTIME_ROOT,marker.runId,'evidence.json')),{flag:'wx'});
  await restoreKubo('kubo-restore');const resumed=await recordCommand('resume-storage-restored',process.execPath,[runtime,'resume',marker.runId]);assert.equal(resumed.code,0);
  const final=await getRun(marker.runId);await verifyScriptedRun(marker.runId);assert.equal(final.status,'PASS');assert.equal(final.verified,true);assert.equal(final.transactions.length,6);
  assert.equal(final.transactions.find(item=>item.command==='submit').hash,marker.hash);assert.equal(new Set(final.transactions.map(item=>item.hash)).size,6);
  const after=await chainSnapshot(report.jobId);assert.equal(after.jobStatus,3);assert.equal(after.nonces.client,before.nonces.client);assert.equal(after.nonces.provider,before.nonces.provider);assert.equal(after.nonces.evaluator,before.nonces.evaluator+1);report.afterStorageRestore=after;
  assert.equal(BigInt(before.balances.escrow)-BigInt(after.balances.escrow),100000000n);
  for(const [role,delta] of Object.entries({provider:90000000n,evaluator:5000000n,treasury:5000000n}))assert.equal(BigInt(after.balances[role])-BigInt(before.balances[role]),delta);
  report.assertions={actualSubmitted:true,actualKuboStopped:true,noAutomaticReject:true,noNonceOrBalanceChangeDuringFailure:true,sameSubmitHash:true,oneSettlement:true,finalFunds90_5_5:true};report.status='PASS';
} catch(error){report.status='FAIL';report.error=error instanceof Error?error.message:String(error);process.exitCode=1;}
finally {
  if(restoreRequired){try{await restoreKubo('kubo-finally-restore');}catch(error){report.restoreError=error instanceof Error?error.message:String(error);process.exitCode=1;}}
  report.finishedAt=iso();await writeFile(join(dir,'summary.json'),JSON.stringify(report,(_,item)=>typeof item==='bigint'?String(item):item,2)+'\n',{flag:'wx'});
  process.stdout.write(JSON.stringify({status:report.status,runId:report.runId,jobId:report.jobId,evidence:join(dir,'summary.json'),error:report.error,restoreError:report.restoreError})+'\n');
}
