import { homedir } from 'node:os';
import assert from 'node:assert/strict';
import {writeFile,readFile} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {chromium} from '../.runtime/prototype-browser/node_modules/playwright-core/index.mjs';
import {createWalletClient,decodeFunctionData,http} from '../plugin/node_modules/viem/_esm/index.js';
import {foundry} from '../plugin/node_modules/viem/_esm/chains/index.js';
import {localAccount} from '../plugin/dist/local/roles.js';
import {prepareInteractive,getRun} from '../plugin/dist/local/prototype/runtime.js';
const out=process.env.AGENTBOUNTY_EVIDENCE_DIR ?? 'evidence/protected-delivery'; const web='http://127.0.0.1:3000',rpc='http://127.0.0.1:8545';
const config=await (await fetch(web+'/api/prototype/config')).json();
const browser=await chromium.launch({executablePath:`${homedir()}/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell`,headless:true,args:['--no-sandbox','--no-proxy-server']});
let watcher;let activePage;const sent=[];let role='client';let rejectNext=false;const report={mode:'Node-signed EIP1193 browser fixture; no installed extension or model',checks:[],errors:[]};
try{
 const context=await browser.newContext({viewport:{width:1440,height:1000}});
 const read=async(method,params=[])=>{const result=await(await fetch(rpc,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params})})).json();if(result.error)throw new Error(result.error.message);return result.result;};
 await context.exposeBinding('__wallet',async(_,req)=>{
  const account=localAccount(role);const p=req.params??[];
  if(['eth_accounts','eth_requestAccounts'].includes(req.method))return[account.address];
  if(req.method==='personal_sign')return account.signMessage({message:{raw:p[0]}});
  if(req.method==='eth_sendTransaction'){
   if(rejectNext){rejectNext=false;return {testRejected:true};}
   const tx=p[0];assert.equal(tx.from.toLowerCase(),account.address.toLowerCase());
   const call=decodeFunctionData({abi:tx.to.toLowerCase()===config.deployment.tokenAddress.toLowerCase()?config.abis.token:config.abis.escrow,data:tx.data});
   assert(role==='client'?['createJob','setBudget','approve','fund'].includes(call.functionName):call.functionName==='submit');
   const hash=await createWalletClient({account,chain:foundry,transport:http(rpc)}).sendTransaction({to:tx.to,data:tx.data,value:BigInt(tx.value??0),...(tx.nonce!==undefined?{nonce:Number(tx.nonce)}:{}),...(tx.gas?{gas:BigInt(tx.gas)}:{})});
   sent.push({role,method:call.functionName,hash});return hash;
  }
  return read(req.method,p);
 });
 await context.addInitScript(()=>{const listeners=new Map();window.ethereum={isAgentBountyTestWallet:true,request:async r=>{const v=await window.__wallet(r);if(v?.testRejected){const e=new Error('User rejected request');e.code=4001;throw e;}return v;},on:(e,f)=>{const a=listeners.get(e)??[];a.push(f);listeners.set(e,a);},removeListener:(e,f)=>listeners.set(e,(listeners.get(e)??[]).filter(v=>v!==f))};window.switchWallet=()=>{for(const f of listeners.get('accountsChanged')??[])f();};});
 await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
 const page=await context.newPage();activePage=page;page.on('pageerror',e=>report.errors.push(e.message));
 let run;
 if(process.env.OI_BROWSER_RESUME){
  const previous=JSON.parse(await readFile(out+'/browser-second.json','utf8'));report.jobId=previous.jobId;report.runId=previous.runId;report.checks=previous.checks.filter(c=>!c.startsWith('Rejected'));
  run=await prepareInteractive(previous.jobId);role='provider';await page.goto(web+'/jobs/'+previous.jobId);await page.getByRole('button',{name:'预览代码'}).click();await page.getByTestId('oi-candidate').waitFor();
 } else {
 await page.goto(web+'/create');await page.getByTestId('connect-wallet').click();
 await page.getByLabel(/^标题/).fill('浏览器自定义稳定去重');
 await page.screenshot({path:out+'/create.png',fullPage:true});
 await page.getByTestId('prepare-task').click();
 for(const step of ['create','budget','approve','fund']){
  await page.getByTestId('next-creation-step').click({timeout:60000});
  await page.waitForFunction(step=>document.querySelector(`[data-testid="creation-${step}"]`)?.getAttribute('data-step-status')==='confirmed',step,{timeout:60000});
 }
 const jobId=(await page.getByTestId('open-created-job').getAttribute('href')).split('/').at(-1);report.jobId=jobId;report.checks.push('Client creates custom question and funds with four browser transactions');
 run=await prepareInteractive(jobId);report.runId=run.runId;
 await page.goto(web+'/jobs/'+jobId);await page.getByRole('button',{name:'提交评测',exact:true}).waitFor();assert.equal(await page.getByTestId('oi-candidate').count(),0);
 assert.equal(await page.getByRole('button',{name:'提交评测',exact:true}).isDisabled(),true);report.checks.push('Client cannot submit');
 role='provider';await page.evaluate(()=>window.switchWallet());
 await writeFile(run.workspace+'/src/solution.py','def solve(payload):\n    return list(dict.fromkeys(payload))\n');
 await page.getByRole('button',{name:'预览代码'}).click();
 await page.waitForFunction(()=>document.querySelector('[data-testid="oi-candidate"]')?.textContent.includes('dict.fromkeys'));
 report.checks.push('Provider signs to preview the edited file');
 await page.getByRole('button',{name:'自测',exact:true}).click();await page.getByText('公开测试 2/2',{exact:true}).waitFor({timeout:60000});
 report.checks.push('Provider public self-test');
 }
 rejectNext=true;await page.getByRole('button',{name:'提交评测',exact:true}).click();await page.locator('.oi-workspace [role=alert]').waitFor({timeout:60000});console.log('rejection alert:',await page.locator('.oi-workspace [role=alert]').innerText());assert.equal(rejectNext,false,'Expected actual wallet rejection, not another error');
 assert.equal(sent.filter(t=>t.method==='submit').length,0);report.checks.push('Rejected wallet submission does not broadcast');
 await page.reload();await page.getByRole('button',{name:'预览代码'}).click();await page.getByTestId('oi-candidate').waitFor();
 watcher=spawn(process.execPath,['plugin/dist/local/prototype/runtime.js','watch-evaluator'],{stdio:['ignore','ignore','pipe']});let log='';watcher.stderr.on('data',b=>log+=b);
 await page.getByRole('button',{name:'提交评测',exact:true}).click();
 await page.locator('.task-result').filter({hasText:'隐藏测试'}).getByText('通过',{exact:true}).waitFor({timeout:120000});
 assert.equal(sent.filter(t=>t.method==='submit').length,1);assert.equal((await getRun(run.runId)).verified,true);
 report.checks.push('Reload after rejection resubmits same frozen version exactly once','Watcher evaluates and settles without manual evaluate','UI automatically displays verdict');
 role='client';await page.evaluate(()=>window.switchWallet());
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'下载源码'}).click();
 const saved=await download;assert.equal(saved.suggestedFilename(),'solution.py');
 assert.equal(await readFile(await saved.path(),'utf8'),'def solve(payload):\n    return list(dict.fromkeys(payload))\n');
 report.checks.push('Client downloads the tested bytes after settlement');
 await page.screenshot({path:out+'/completed.png',fullPage:true});
 await page.goto(web+'/evidence/jobs/'+report.jobId);await page.getByText('结算凭据已核对',{exact:true}).waitFor({timeout:30000});
 await page.screenshot({path:out+'/evidence.png',fullPage:true});
 await writeFile(out+'/browser-watcher.log',log);assert.deepEqual(report.errors,[]);report.ok=true;report.transactions=sent;
}catch(error){if(activePage){report.body=await activePage.locator('body').innerText();await activePage.screenshot({path:out+'/browser-failure.png',fullPage:true});}report.ok=false;report.error=error.stack;throw error;}finally{
 if(watcher){watcher.kill('SIGTERM');await new Promise(r=>watcher.once('exit',r));}
 await writeFile(out+'/browser.json',JSON.stringify(report,null,2));await browser.close();
}
