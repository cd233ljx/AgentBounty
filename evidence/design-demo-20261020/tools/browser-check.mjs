import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const base=process.env.DESIGN_BASE_URL??'http://127.0.0.1:3001';
const out=process.env.DESIGN_EVIDENCE??'evidence/design-demo-20261020/browser-final';
await mkdir(out,{recursive:true});
const chrome=spawn('/home/cd233/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell',['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--remote-debugging-pipe'],{stdio:['ignore','ignore','pipe','pipe','pipe']});
let sequence=0,buffer=Buffer.alloc(0),session;
const pending=new Map(); const errors=[],requests=[],failures=[]; let stderr='';
chrome.stderr.on('data',c=>stderr+=c);
chrome.stdio[4].on('data',chunk=>{buffer=Buffer.concat([buffer,chunk]);let end;while((end=buffer.indexOf(0))!==-1){const raw=buffer.subarray(0,end).toString();buffer=buffer.subarray(end+1);if(!raw)continue;const m=JSON.parse(raw);if(m.id){const p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(new Error(p.method+': '+JSON.stringify(m.error))):p.resolve(m.result);}}else if(m.method==='Fetch.requestPaused'){void intercept(m.params);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails);else if(m.method==='Network.requestWillBeSent')requests.push(m.params.request.url);else if(m.method==='Network.loadingFailed'&&!m.params.canceled)failures.push(m.params);}});
function send(method,params={},attach=true){return new Promise((resolve,reject)=>{const id=++sequence;const timer=setTimeout(()=>{pending.delete(id);reject(new Error('CDP timeout: '+method));},30000);pending.set(id,{resolve,reject,timer,method});chrome.stdio[3].write(JSON.stringify({id,method,params,...(attach&&session?{sessionId:session}:{})})+'\0');});}
const mocks=new Map();
async function intercept(params) { const path=new URL(params.request.url).pathname; const mock=mocks.get(path); if(mock){await send('Fetch.fulfillRequest',{requestId:params.requestId,responseCode:mock.status??200,responseHeaders:[{name:'Content-Type',value:'application/json'}],body:Buffer.from(JSON.stringify(mock.body)).toString('base64')});}else await send('Fetch.continueRequest',{requestId:params.requestId}); }
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value;}
async function waitFor(expression,timeout=15000){const start=Date.now();while(Date.now()-start<timeout){if(await evaluate(`Boolean(${expression})`))return;await sleep(100);}throw new Error('Timed out: '+expression);}
async function screenshot(name){const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});await writeFile(out+'/'+name+'.png',Buffer.from(shot.data,'base64'));}
async function viewport(width){await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false});}
async function open(path,ready){await send('Page.navigate',{url:base+path});await waitFor(`document.querySelector(${JSON.stringify(ready)})`);await evaluate('document.fonts.ready.then(()=>true)');await sleep(350);}
async function font(selector){const doc=await send('DOM.getDocument');const {nodeId}=await send('DOM.querySelector',{nodeId:doc.root.nodeId,selector});assert(nodeId,'Missing font target '+selector);return {selector,...await send('CSS.getPlatformFontsForNode',{nodeId})};}
const report={base,scope:process.env.DESIGN_FOCUS??'full',startedAt:new Date().toISOString(),checks:[],layouts:[],fonts:[],screenshots:[],errors,failures};
const check=(name,detail)=>{report.checks.push({name,status:'PASS',detail});console.log('PASS '+name);};
try{
 const target=await send('Target.createTarget',{url:'about:blank'},false);
 session=(await send('Target.attachToTarget',{targetId:target.targetId,flatten:true},false)).sessionId;
 for(const method of ['Page.enable','Runtime.enable','DOM.enable','CSS.enable','Network.enable'])await send(method);
 await send('Network.setBlockedURLs',{urls:['*fonts.googleapis.com*','*fonts.gstatic.com*']});
 const data=await(await fetch(base+'/api/prototype/relay/jobs/62')).json();
 const config=await(await fetch(base+'/api/prototype/config')).json();
 const runId=data.runs.at(-1).runId;
 if (!process.env.DESIGN_FOCUS) {
 const routes=[['/','home','[data-testid=job-62]'],['/jobs','jobs','[data-testid=job-62]'],['/create','create','input[aria-label="标题"]'],['/jobs/62','task','.settlement-amounts strong'],['/jobs/61','refund','.settlement-amounts strong'],['/agents','agents','.prototype-agent-card'],['/runs/'+runId,'run','[data-testid=run-status]'],['/evidence/jobs/62','evidence','.evidence-cases'],['/demo','demo','.prototype-mode-card']];
 for(const width of [1440,1366,768,390]){
  await viewport(width);
  for(const [path,name,ready] of routes){await open(path,ready);const dimensions=await evaluate(`({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,heading:document.querySelector('h1')?.textContent,fonts:document.fonts.status})`);assert(dimensions.scrollWidth<=width,`${path} overflows at ${width}: ${dimensions.scrollWidth}`);assert.equal(dimensions.fonts,'loaded');report.layouts.push({path,...dimensions,status:'PASS'});if(width===1440||width===390){const file=name+'-'+width;await screenshot(file);report.screenshots.push(file+'.png');}}
 }
 check('9 routes × 4 widths: no horizontal page overflow',report.layouts.length);
 await viewport(1440);await open('/','[data-testid=job-62]');
 assert.equal(await evaluate("document.querySelectorAll('.prototype-header nav a').length"),2);
 assert.equal(await evaluate("document.querySelectorAll('.task-row').length"),6);
 await evaluate("document.querySelector('[data-testid=status-filter]').value='Rejected';document.querySelector('[data-testid=status-filter]').dispatchEvent(new Event('change',{bubbles:true}))");
 await waitFor("document.querySelectorAll('.task-row').length>0&&[...document.querySelectorAll('.task-status')].every(s=>s.dataset.status==='Rejected')");
 check('Navigation and status filter retain a six-task ledger');
 await open('/','[data-testid=job-62]');
 await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='更早的任务').click()");
 await waitFor("!document.querySelector('[data-testid=job-62]')&&document.querySelectorAll('.task-row').length>0");
 await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='最新任务').click()");
 await waitFor("document.querySelector('[data-testid=job-62]')");
 await evaluate("document.querySelector('[data-testid=job-62]').click()");
 await waitFor("document.querySelector('.settlement-amounts strong')");
 assert.deepEqual(await evaluate("[...document.querySelectorAll('.settlement-amounts strong')].map(n=>n.textContent)"),['90','5','5']);
 assert(!(await evaluate("[...document.querySelectorAll('button')].some(b=>b.textContent==='提交评测')")));
 check('Pagination opens the real completed task with 90/5/5 and no inactive submission controls');
 await evaluate("document.querySelector('.code-switch button').click()");await waitFor("document.querySelector('[data-testid=oi-candidate]').textContent.includes('sorted(set')");
 await evaluate("document.querySelectorAll('.code-switch button')[1].focus()");await send('Input.dispatchKeyEvent',{type:'keyDown',key:' ',code:'Space',windowsVirtualKeyCode:32});await send('Input.dispatchKeyEvent',{type:'keyUp',key:' ',code:'Space',windowsVirtualKeyCode:32});
 await waitFor("document.querySelector('[data-testid=oi-candidate]').textContent.includes('dict.fromkeys')");
 await evaluate("window.__codeNode=document.querySelector('.task-code');true");await sleep(4500);
 assert(await evaluate("window.__codeNode===document.querySelector('.task-code')"));
 check('Keyboard source switch and polling preserve the selected code panel');
 report.fonts.push(await font('.bounty-wordmark'),await font('.task-heading h1'),await font('.task-code-line > span:last-child'));
 assert(report.fonts[0].fonts.some(f=>/Google Sans/.test(f.familyName)&&f.isCustomFont));assert(report.fonts[1].fonts.some(f=>/Noto Sans SC/.test(f.familyName)&&f.isCustomFont));assert(report.fonts[2].fonts.some(f=>/Google Sans Code/.test(f.familyName)&&f.isCustomFont));
 check('Local Google Latin, Chinese, and monospace fonts render',report.fonts);
 await evaluate("document.querySelector('.settlement-receipt summary').click()");await waitFor("document.querySelector('.settlement-receipt').open");await sleep(300);
 assert(await evaluate("document.querySelector('.settlement-receipt').textContent.includes('0xaa2e3e')"));
 await screenshot('task-receipt-open-1440');
 check('Settlement receipt opens on demand with the actual transaction');
 await open('/jobs/61','.settlement-amounts strong');
 assert.equal(await evaluate("document.querySelector('.settlement-amounts strong').textContent"),'100');
 assert(await evaluate("document.querySelector('.task-results').textContent.includes('未通过')"));
 check('Real rejected task shows failed tests and 100 BOUNTY refund');
 await open('/create','input[aria-label="标题"]');
 assert(await evaluate("document.querySelector('[data-testid=prepare-task]').disabled"));
 await evaluate("document.querySelector('[aria-label=测试类型] button:last-child').click()");
 await waitFor(`document.querySelector('textarea[aria-label="隐藏测试 · JSON"]')`);
 assert.equal(JSON.parse(await evaluate(`document.querySelector('textarea[aria-label="隐藏测试 · JSON"]').value`)).length,3);
 await evaluate("document.querySelector('[aria-label=测试类型] button:first-child').click()");
 assert.equal(JSON.parse(await evaluate(`document.querySelector('textarea[aria-label="公开测试 · JSON"]').value`)).length,2);
 await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='填入示例').click()");
 assert.equal(await evaluate("document.querySelector('input[aria-label=标题]').value"),'稳定去重');
 check('Public/private test editors, example, and wallet guard remain functional');
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 const reduced=await evaluate("({content:getComputedStyle(document.querySelector('.prototype-content')).animationName,switch:getComputedStyle(document.querySelector('.code-switch button')).transitionDuration,details:getComputedStyle(document.querySelector('details'),'::details-content').transitionDuration})");assert.equal(reduced.content,'none');assert.equal(reduced.switch,'0s');assert.equal(reduced.details,'0s');
 check('Reduced motion disables entrance, switches, and disclosures',reduced);
 await send('Emulation.setEmulatedMedia',{features:[]});
 const external=[...new Set(requests.filter(u=>/^https?:/.test(u)&&!u.startsWith(base+'/')))];assert.deepEqual(external,[]);check('All production assets, fonts, and APIs use the local origin',external);
 }
 await viewport(1440);
 // The following fixtures affect only this isolated browser. No signatures or transactions are allowed.
 await send('Fetch.enable',{patterns:[{urlPattern:base+'/api/prototype/*'}]});
 const init=await send('Page.addScriptToEvaluateOnNewDocument',{source:`window.__walletAddress=${JSON.stringify(config.roles.client)};window.__walletChain='0x7a69';window.__walletCalls=[];window.__walletListeners={};window.ethereum={isAgentBountyTestWallet:true,request:async({method})=>{window.__walletCalls.push(method);if(method==='eth_accounts'||method==='eth_requestAccounts')return [window.__walletAddress];if(method==='eth_chainId')return window.__walletChain;throw new Error('Read-only UI fixture: '+method)},on:(name,listener)=>{(window.__walletListeners[name]??=[]).push(listener)},removeListener:(name,listener)=>{window.__walletListeners[name]=(window.__walletListeners[name]??[]).filter(x=>x!==listener)}};`});
 await open('/create','input[aria-label="标题"]');
 await waitFor("!document.querySelector('[data-testid=prepare-task]').disabled");
 check('Read-only Client wallet fixture enables preparation without signing');
 const journal={schemaVersion:'agentbounty.wallet.creation.v1',environmentId:config.deployment.environmentId,escrowAddress:config.deployment.escrowAddress,client:config.roles.client,preparation:{preparationId:'design-fixture',templateId:'custom-fixture',taskManifestCid:data.task.taskManifestCid,descriptionCommitment:data.job.description,taskManifest:{title:'已准备题目 · UI 测试夹具',description:'只验证恢复页面，不创建交易。'},client:config.roles.client,provider:config.roles.provider,evaluator:config.roles.evaluator,expiredAt:data.job.expiredAt,budgetBaseUnits:data.job.budgetBaseUnits},jobId:'62',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),steps:['create','budget','approve','fund'].map((name,index)=>({name,status:index===0?'confirmed':'ready',...(index===0?{hash:'0x'+'1'.repeat(64),blockNumber:'1'}:{})}))};
 const journalKey=`agentbounty:creation:v1:${config.deployment.environmentId}:${config.deployment.escrowAddress.toLowerCase()}:${config.roles.client.toLowerCase()}`;
 await evaluate(`localStorage.setItem(${JSON.stringify(journalKey)},${JSON.stringify(JSON.stringify(journal))})`);
 await open('/create','.prepared-question');
 assert.equal(await evaluate("document.querySelector('.prepared-question h2').textContent"),'已准备题目 · UI 测试夹具');
 assert.equal(await evaluate("document.querySelector('[data-testid=next-creation-step]').textContent"),'设置任务预算');
 assert.equal(await evaluate("document.querySelectorAll('.prototype-steps li').length"),4);
 assert.equal(await evaluate("document.querySelector('.create-checkout time').textContent"),new Date(Number(journal.preparation.expiredAt)*1000).toLocaleString('zh-CN',{hour12:false}));
 assert(!(await evaluate("document.querySelector('[data-testid=task-expiry]')!==null")));
 await screenshot('fixture-creation-in-progress-1440');
 check('Restored creation displays the frozen title and correct next wallet step');
 await evaluate(`localStorage.removeItem(${JSON.stringify(journalKey)})`);
 const active=structuredClone(data);active.job.status='Funded';active.runs.at(-1).verification=null;active.runs.at(-1).publicTests=null;active.runs.at(-1).settlement=null;active.runs.at(-1).stage='Generating';active.runs.at(-1).status='IN_PROGRESS';active.runs.at(-1).artifacts=active.runs.at(-1).artifacts.filter(a=>a.kind!=='delivery');
 mocks.set('/api/prototype/relay/jobs/62',{body:active});
 mocks.set('/api/prototype/interactive/'+runId+'/candidate',{body:{initial:data.runs.at(-1).source.initial,source:data.runs.at(-1).source.candidate,hash:'0x'+'2'.repeat(64),frozen:false,stage:'Generating'}});
 await open('/jobs/62','[data-testid=oi-candidate]');
 assert(await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='提交评测').disabled"));
 await evaluate(`window.__walletAddress=${JSON.stringify(config.roles.provider)};window.__walletListeners.accountsChanged.forEach(listener=>listener())`);
 await waitFor("![...document.querySelectorAll('button')].find(b=>b.textContent==='提交评测').disabled");
 await screenshot('fixture-provider-submit-ready-1440');
 await viewport(390);await screenshot('fixture-provider-submit-ready-390');
 assert(await evaluate("document.documentElement.scrollWidth<=innerWidth"));
 await evaluate("window.__walletChain='0x1';window.__walletListeners.chainChanged.forEach(listener=>listener())");
 await waitFor("[...document.querySelectorAll('button')].find(b=>b.textContent==='提交评测').disabled");
 assert(!(await evaluate("window.__walletCalls.some(m=>!['eth_accounts','eth_requestAccounts','eth_chainId'].includes(m))")));
 check('Read-only fixtures: Provider enables submit; wrong role/network disables it; zero signing or sends');
 await send('Page.removeScriptToEvaluateOnNewDocument',{identifier:init.identifier});mocks.clear();await send('Fetch.disable');
 assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);check('No browser exceptions or failed requests');
 report.ok=true;
}catch(error){report.ok=false;report.error=String(error.stack??error);try{await screenshot('failure');}catch{}console.error(report.error);process.exitCode=1;
}finally{report.finishedAt=new Date().toISOString();await writeFile(out+'/report.json',JSON.stringify(report,null,2)+'\n');await writeFile(out+'/chromium.log',stderr);try{await send('Browser.close',{},false);}catch{}chrome.kill();for(const p of pending.values())clearTimeout(p.timer);}
