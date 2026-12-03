import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {keccak256,toHex,decodeEventLog} from '../plugin/node_modules/viem/_esm/index.js';
import {createPrototypeApp} from '../plugin/dist/local/prototype/server.js';
import {createPrototypeRuntime,prepareInteractive,getRun,candidatePreview,submitInteractive} from '../plugin/dist/local/prototype/runtime.js';
import {LocalWalletAdapter} from '../plugin/dist/local/wallet.js';
import {localAccount} from '../plugin/dist/local/roles.js';
import {bodyHash} from '../plugin/dist/local/prototype/auth.js';
import {loadDeployment} from '../plugin/dist/local/manifest.js';
const app=await createPrototypeApp({runtime:createPrototypeRuntime()});
async function signed(role,path,action,jobId,data){
 const account=localAccount(role);const requestId=randomUUID();
 const challenge=await app.dispatch('POST','/auth/challenge',{address:account.address,jobId,action,requestId,bodyHash:bodyHash(data)});
 assert.equal(challenge.status,200);
 try { return await app.dispatch('POST',path,{auth:{challengeId:challenge.body.challengeId,address:account.address,signature:await account.signMessage({message:challenge.body.message})},data}); } catch(error) { return {status:error.status??500,body:{error:error.message}}; }
}
const out=process.env.AGENTBOUNTY_EVIDENCE_DIR ?? 'evidence/protected-delivery';
const results=[];const {manifest,abis}=await loadDeployment();
const client=await LocalWalletAdapter.fromManifest({role:'client'});const provider=await LocalWalletAdapter.fromManifest({role:'provider'});
for(const scenario of ['pass','fail']){
 const question={title:'自定义稳定去重 '+scenario,description:'保留整数首次出现顺序。',initialSource:'def solve(payload):\n    return sorted(set(payload))\n',publicCases:[{input:[1,1,2],expected:[1,2]}],privateCases:[{input:[3,1,3,2],expected:[3,1,2]}]};
 let jobId,run,prep;
 if(scenario==='pass' && process.env.OI_RESUME_JOB) {
  jobId=process.env.OI_RESUME_JOB; run=await prepareInteractive(jobId); const saved=await getRun(run.runId);prep={templateId:saved.templateId};
 } else {
 const response=await signed('client','/tasks/prepare','tasks.prepare','0',{templateId:'dedupe-stable-v1',customTask:question});assert.equal(response.status,200,JSON.stringify(response));
 prep=response.body;assert(prep.templateId.startsWith('custom-'));assert(!JSON.stringify(prep).includes('privateCases'));assert(!JSON.stringify(prep).includes('"input":[3,1,3,2]'));
 const creation=await client.createJob({provider:manifest.roles.provider,description:prep.taskCommitment,expiredAt:BigInt(Math.floor(Date.now()/1000)+86400)});
 const receipt=await client.waitForReceipt(creation);
 const e=receipt.logs.map(l=>{try{return decodeEventLog({abi:abis.escrow,data:l.data,topics:l.topics})}catch{return null}}).find(e=>e?.eventName==='JobCreated');
 jobId=String(e.args.jobId);
 await client.waitForReceipt(await client.setBudget(BigInt(jobId),100000000n));await client.waitForReceipt(await client.approve(BigInt(jobId)));await client.waitForReceipt(await client.fund(BigInt(jobId),100000000n));
 run=await prepareInteractive(jobId);
 }
 const base=`/interactive/${run.runId}`;
 const privateRead=(role,action)=>signed(role,base+'/'+action,'interactive.'+action,jobId,{runId:run.runId});
 assert.notEqual((await app.dispatch('GET',base+'/candidate')).status,200);
 assert.equal((await privateRead('client','candidate')).status,403);
 assert.equal((await privateRead('provider','candidate')).status,200);
 let preview=await candidatePreview(run.runId);
 const denied=await signed('client',base+'/package','interactive.package',jobId,{candidateHash:preview.hash});assert.equal(denied.status,403);
 const solution=scenario==='pass'?'def solve(payload):\n    return list(dict.fromkeys(payload))\n':question.initialSource;
 if(scenario==='pass'){
  await writeFile(run.workspace+'/src/solution.py',solution);
  const stale=await signed('provider',base+'/test','interactive.test',jobId,{candidateHash:preview.hash});assert.notEqual(stale.status,200);
 }
 preview=await candidatePreview(run.runId);
 const tested=await signed('provider',base+'/test','interactive.test',jobId,{candidateHash:preview.hash});assert.equal(tested.status,200,JSON.stringify(tested));assert.equal(tested.body.verdict,'pass');assert.equal((await provider.getJob(BigInt(jobId))).status,1);
 const packed=await signed('provider',base+'/package','interactive.package',jobId,{candidateHash:preview.hash});assert.equal(packed.status,200,JSON.stringify(packed));assert(packed.body.deliveryCommitment);
 const packaged=await getRun(run.runId);
 const ref=packaged.artifacts.find(a=>a.kind==='candidate');
 assert.equal(ref.mediaType,'application/vnd.agentbounty.source.aes-256-gcm');
 const pinned=await app.dispatch('GET','/ipfs/'+ref.cid);
 assert.equal(pinned.status,200);assert(!Buffer.from(pinned.body.bytesBase64,'base64').equals(Buffer.from(solution)));
 assert.equal((await privateRead('client','download')).status,403);
 const projection=await app.dispatch('GET','/runs/'+run.runId);assert.equal(projection.status,200);assert(!projection.body.source?.candidate);
 await writeFile(run.workspace+'/src/solution.py','def solve(payload):\n    return None\n');
 assert.equal((await candidatePreview(run.runId)).source,solution);
 const again=await submitInteractive(run.runId,{packageOnly:true,expectedHash:preview.hash});assert.equal(again.deliveryCommitment,packed.body.deliveryCommitment);
 await provider.waitForReceipt(await provider.submit(BigInt(jobId),packed.body.deliveryCommitment));
 const watcher=spawn(process.execPath,['plugin/dist/local/prototype/runtime.js','watch-evaluator'],{stdio:['ignore','ignore','pipe']});let logs='';watcher.stderr.on('data',b=>logs+=b);
 try{let done=false;for(let i=0;i<90;i++){await new Promise(r=>setTimeout(r,1000));const result=await getRun(run.runId);if(result.status==='PASS'){assert.equal(result.verified,true);assert.equal(result.verification.verdict,scenario);done=true;break;}}assert(done,logs);}finally{watcher.kill('SIGTERM');await new Promise(r=>watcher.once('exit',r));await writeFile(`${out}/${scenario}-watcher.log`,logs);}
 const claim=await privateRead('client','download');
 assert.equal(claim.status,scenario==='pass'?200:403,JSON.stringify(claim.body.error));
 if(scenario==='pass'){
   assert.equal(Buffer.from(claim.body.bytesBase64,'base64').toString(),solution);
   assert.equal((await privateRead('client','download')).body.bytesBase64,claim.body.bytesBase64);
 }
 assert.equal((await privateRead('provider','download')).status,403);
 results.push({scenario,jobId,runId:run.runId,templateId:prep.templateId});
}
await writeFile(out+'/integration.json',JSON.stringify({ok:true,results,checks:['Client custom task freeze','Hidden cases not in preparation response','Client submission forbidden','Stale preview rejected','Public tests do not submit','Frozen version survives edit and retry','Provider signs real submit','Watcher automatic pass/payment and fail/refund','Evidence verified','Signed preview only','Ciphertext in Kubo','No public candidate','No early or refunded download','Client receives identical bytes after completion'],provenance:'Deterministic test candidates; no model invoked; Node wallets, browser tested separately'},null,2));
console.log(JSON.stringify(results));
