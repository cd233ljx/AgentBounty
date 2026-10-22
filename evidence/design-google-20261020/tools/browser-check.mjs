import {spawn} from 'node:child_process';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const base=process.env.DESIGN_BASE_URL??'http://127.0.0.1:3001';
const out=process.env.DESIGN_EVIDENCE??'evidence/design-google-20261020/browser';
await mkdir(out,{recursive:true});
const chrome=spawn('/home/cd233/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell',['--headless','--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--remote-debugging-pipe'],{stdio:['ignore','ignore','pipe','pipe','pipe']});
let sequence=0,buffer=Buffer.alloc(0),session;
const pending=new Map(); const errors=[],requests=[],failures=[]; let stderr='';
chrome.stderr.on('data',c=>stderr+=c);
chrome.stdio[4].on('data',chunk=>{buffer=Buffer.concat([buffer,chunk]);let end;while((end=buffer.indexOf(0))!==-1){const raw=buffer.subarray(0,end).toString();buffer=buffer.subarray(end+1);if(!raw)continue;const m=JSON.parse(raw);if(m.id){const p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(new Error(p.method+': '+JSON.stringify(m.error))):p.resolve(m.result);}}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails);else if(m.method==='Network.requestWillBeSent')requests.push(m.params.request.url);else if(m.method==='Network.loadingFailed'&&!m.params.canceled)failures.push(m.params);}});
function send(method,params={},attach=true){return new Promise((resolve,reject)=>{const id=++sequence;const timer=setTimeout(()=>{pending.delete(id);reject(new Error('CDP timeout: '+method));},30000);pending.set(id,{resolve,reject,timer,method});chrome.stdio[3].write(JSON.stringify({id,method,params,...(attach&&session?{sessionId:session}:{})})+'\0');});}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value;}
async function waitFor(expression,timeout=15000){const start=Date.now();while(Date.now()-start<timeout){if(await evaluate(`Boolean(${expression})`))return;await sleep(100);}throw new Error('Timed out: '+expression);}
async function screenshot(name){const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});await writeFile(out+'/'+name+'.png',Buffer.from(shot.data,'base64'));}
async function viewport(width){await send('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:false});}
async function open(path,ready){await send('Page.navigate',{url:base+path});await waitFor(`document.querySelector(${JSON.stringify(ready)})`);await evaluate('document.fonts.ready.then(()=>true)');await sleep(350);}
async function font(selector){const doc=await send('DOM.getDocument');const {nodeId}=await send('DOM.querySelector',{nodeId:doc.root.nodeId,selector});assert(nodeId,'Missing font target '+selector);return {selector,...await send('CSS.getPlatformFontsForNode',{nodeId})};}
const report={base,startedAt:new Date().toISOString(),checks:[],layouts:[],fonts:[],screenshots:[],errors,failures};
const check=(name,detail)=>{report.checks.push({name,status:'PASS',detail});console.log('PASS '+name);};
try{
 const target=await send('Target.createTarget',{url:'about:blank'},false);
 session=(await send('Target.attachToTarget',{targetId:target.targetId,flatten:true},false)).sessionId;
 for(const method of ['Page.enable','Runtime.enable','DOM.enable','CSS.enable','Network.enable'])await send(method);
 await send('Network.setBlockedURLs',{urls:['*fonts.googleapis.com*','*fonts.gstatic.com*']});
 const data=await(await fetch(base+'/api/prototype/relay/jobs/62')).json();
 const runId=data.runs.at(-1).runId;
 const routes=[['/','home','[data-testid=home-source]'],['/jobs','jobs','[data-testid=job-62]'],['/create','create','textarea[aria-label="标题"]'],['/jobs/62','task','[data-testid=oi-candidate]'],['/agents','agents','.prototype-agent-card'],['/agents/'+data.job.provider,'provider','.prototype-table tbody tr'],['/runs/'+runId,'run','[data-testid=run-status]'],['/evidence/jobs/62','evidence','.prototype-evidence-heading'],['/demo','demo','.prototype-mode-card']];
 for(const width of [1440,1366,768,390]){
  await viewport(width);
  for(const [path,name,ready] of routes){await open(path,ready);const dimensions=await evaluate(`({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,heading:document.querySelector('h1')?.textContent,fonts:document.fonts.status})`);assert(dimensions.scrollWidth<=width,`${path} overflows at ${width}: ${dimensions.scrollWidth}`);assert.equal(dimensions.fonts,'loaded');report.layouts.push({path,...dimensions,status:'PASS'});if(width===1440||width===390){const file=name+'-'+width;await screenshot(file);report.screenshots.push(file+'.png');}}
 }
 check('9 routes at 4 viewport widths: no horizontal page overflow',report.layouts.length);
 await viewport(1440); await open('/','[data-testid=home-source]');
 report.fonts.push(await font('.bounty-wordmark'),await font('.desk-heading h1'),await font('.desk-code-line > span:last-child'));
 assert(report.fonts[0].fonts.some(f=>/Google Sans/.test(f.familyName)&&f.isCustomFont));
 assert(report.fonts[1].fonts.some(f=>/Noto Sans SC/.test(f.familyName)&&f.isCustomFont));
 assert(report.fonts[2].fonts.some(f=>/Google Sans Code/.test(f.familyName)&&f.isCustomFont));
 check('Rendered Latin, Chinese and code use bundled Google fonts',report.fonts);
 await open('/local','.local-workbench'); const localFonts=await font('.local-brand'); assert(localFonts.fonts.some(f=>/Google Sans/.test(f.familyName)&&f.isCustomFont));check('Chain environment also uses Google typography',localFonts); await open('/','[data-testid=home-source]');
 await evaluate("document.querySelector('.desk-source-bar button').click()");await waitFor("document.querySelector('[data-testid=home-source]').textContent.includes('sorted(set')");
 await evaluate("document.querySelectorAll('.desk-source-bar button')[1].click()");await waitFor("document.querySelector('[data-testid=home-source]').textContent.includes('dict.fromkeys')");
 check('Original and delivery code switches retain real source');
 await evaluate("document.querySelectorAll('.desk-task')[1].click()");await waitFor("document.querySelector('[data-testid=home-delivery]')?.getAttribute('aria-label')==='任务 61 交付记录'");
 await evaluate("document.querySelector('.desk-task').click()");await waitFor("document.querySelector('[data-testid=home-delivery]')?.getAttribute('aria-label')==='任务 62 交付记录'");
 check('Task selection loads the chosen chain record');
 await evaluate("document.querySelector('.prototype-header a[href=\"/create\"]').click()");await waitFor("location.pathname==='/create'&&document.querySelector('textarea[aria-label=标题]')");
 await evaluate("[...document.querySelectorAll('button')].find(b=>b.textContent==='填入示例').click()");
 assert.equal(await evaluate("document.querySelector('textarea[aria-label=标题]').value"),'稳定去重');
 assert(await evaluate("document.querySelector('[data-testid=prepare-task]').disabled"));
 check('Navigation, example form and disconnected-wallet guard remain usable');
 await open('/jobs/62','[data-testid=oi-candidate]');
 await evaluate("document.querySelector('[role=tab][aria-selected=true]').focus()");
 await send('Input.dispatchKeyEvent',{type:'keyDown',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});await send('Input.dispatchKeyEvent',{type:'keyUp',key:'ArrowRight',code:'ArrowRight',windowsVirtualKeyCode:39});
 await waitFor("document.querySelector('[data-testid=candidate-source]')");
 const animation=await evaluate("document.querySelector('[role=tabpanel]').getAnimations().map(a=>({name:a.animationName,duration:a.effect.getTiming().duration}))");assert(animation.some(a=>a.name==='surface-appear'&&a.duration===180));
 check('Keyboard tab change has a short content transition',animation);
 await sleep(4500);
 assert.equal(await evaluate("document.querySelector('[role=tabpanel]').getAnimations().filter(a=>a.playState==='running').length"),0);
 check('Background polling does not replay content transitions');
 await send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await evaluate("document.querySelector('[role=tab]').click()");
 const reduced=await evaluate("({content:getComputedStyle(document.querySelector('.prototype-content')).animationName,panel:getComputedStyle(document.querySelector('[role=tabpanel]')).animationName,tab:getComputedStyle(document.querySelector('[role=tab]'),'::after').transitionDuration,details:getComputedStyle(document.querySelector('details'),'::details-content').transitionDuration})");
 assert.equal(reduced.content,'none');assert.equal(reduced.panel,'none');assert.equal(reduced.tab,'0s');assert.equal(reduced.details,'0s');check('Reduced motion disables content, indicator and disclosure motion',reduced);
 const external=[...new Set(requests.filter(u=>/^https?:/.test(u)&&!u.startsWith(base+'/')))];assert.deepEqual(external,[]);check('All page and font requests stay on the local origin',external);
 assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);check('No browser exceptions or failed asset requests');
 report.ok=true;
}catch(error){report.ok=false;report.error=String(error.stack??error);try{await screenshot('failure');}catch{}console.error(report.error);process.exitCode=1;
}finally{report.finishedAt=new Date().toISOString();await writeFile(out+'/report.json',JSON.stringify(report,null,2)+'\n');await writeFile(out+'/chromium.log',stderr);try{await send('Browser.close',{},false);}catch{}chrome.kill();for(const p of pending.values())clearTimeout(p.timer);}
