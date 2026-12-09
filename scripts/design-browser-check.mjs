import { homedir } from 'node:os';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Read-only visual and interaction checks against the real local API.
// No signing, model invocation, transaction submission, or invented job data.
const root = resolve(import.meta.dirname, '..');
const base = process.env.DESIGN_URL || 'http://127.0.0.1:3001';
assert.equal(new URL(base).hostname, '127.0.0.1');
const output = resolve(root, process.env.DESIGN_OUTPUT || `evidence/design-20261019/browser-${new Date().toISOString().replace(/[:.]/g, '-')}`);
await mkdir(output, { recursive: true });
const { chromium } = await import(pathToFileURL(resolve(root, '.runtime/prototype-browser/node_modules/playwright-core/index.mjs')).href);
const browser = await chromium.launch({ executablePath: `${homedir()}/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell`, headless: true, args: ['--no-sandbox', '--disable-gpu', '--disable-background-networking', '--no-proxy-server'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai', permissions: ['clipboard-read', 'clipboard-write'] });
const report = { startedAt: new Date().toISOString(), base, mode: 'read-only-real-local-api', checks: [], screenshots: [], pageErrors: [], blockedRequests: [], writes: [], layouts: [], contrast: [] };
await context.route('**/*', route => {
  const request = route.request();
  if (new URL(request.url()).hostname !== '127.0.0.1') { report.blockedRequests.push(request.url()); return route.abort(); }
  if (request.method() !== 'GET' && request.method() !== 'HEAD') { report.writes.push({ url: request.url(), method: request.method() }); return route.abort(); }
  return route.continue();
});
const page = await context.newPage();
page.on('pageerror', e => report.pageErrors.push(e.message));
async function open(path) {
  await page.goto(base + path, { waitUntil: 'domcontentloaded' });
  await page.locator('.prototype-content').waitFor();
  await page.waitForFunction(() => !document.querySelector('.bounty-loading') && !document.body.innerText.includes('正在读取环境'));
  if(path === '/' && await page.locator('.desk-task').count()) await page.getByTestId('home-delivery').waitFor();
  // The run's control card depends on a second read of its parent job.
  if (path.startsWith('/runs/')) await page.getByRole('heading', { name: '执行控制', exact: true }).waitFor();
  await page.evaluate(() => document.fonts.ready);
}
async function capture(name, fullPage = false) {
  const file = resolve(output, `${name}.png`);
  await page.screenshot({ path: file, fullPage, animations: 'disabled' });
  report.screenshots.push({ name, file, url: page.url(), viewport: page.viewportSize(), fullPage });
}
async function check(name, fn) {
  try { await fn(); report.checks.push({ name, status: 'PASS' }); }
  catch (error) { report.checks.push({ name, status: 'FAIL', error: error.message }); throw error; }
}
async function data(path) { const r = await fetch(base + '/api/prototype' + path); assert(r.ok); return r.json(); }
async function contrast() {
  return page.evaluate(() => {
    const rgb = v => (v.match(/[\d.]+/g) || []).map(Number);
    const luminance = c => c.slice(0,3).map(v => { const n=v/255; return n<=.04045?n/12.92:((n+.055)/1.055)**2.4; }).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
    const failures=[];
    for(const e of document.querySelectorAll('.prototype-app *')) {
      if (!e.getClientRects().length || ![...e.childNodes].some(n=>n.nodeType===3 && n.textContent.trim()) || e.closest('button:disabled,[role="img"]')) continue;
      const s=getComputedStyle(e), fg=rgb(s.color);
      if(s.visibility==='hidden'||Number(s.opacity)===0)continue;
      let p=e,bg;
      while(p) { const c=rgb(getComputedStyle(p).backgroundColor); if(c.length===3 || c[3]===1){bg=c;break;} p=p.parentElement; }
      if(!bg)continue;
      const a=luminance(fg),b=luminance(bg),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
      const large=parseFloat(s.fontSize)>=24 || (parseFloat(s.fontSize)>=18.66&&Number(s.fontWeight)>=700);
      if(ratio < (large?3:4.5))failures.push({text:e.textContent.trim().slice(0,65),ratio:Math.round(ratio*100)/100,color:s.color,background:bg,fontSize:s.fontSize});
    }
    return failures;
  });
}
try {
  const config = await data('/config');
  const detail = await data('/relay/jobs/19');
  const run = detail.runs.at(-1);
  await check('home content and market navigation', async () => {
    await open('/'); assert.equal(await page.locator('h1').count(),1);
    assert((await page.locator('h1').innerText()).includes('任务档案'));
    await page.getByTestId('home-delivery').waitFor();
    const recent = await data('/relay/jobs?limit=5');
    const selected = recent.jobs.find(j=>j.status==='Completed') ?? recent.jobs[0];
    const preview = await data(`/relay/jobs/${selected.jobId}`);
    const previewRun = preview.runs.at(-1);
    assert.equal(await page.getByTestId('home-delivery').getAttribute('aria-label'),`任务 ${selected.jobId} 交付记录`);
    assert.equal(await page.locator('.desk-delivery-title h2').innerText(),preview.task.title);
    const sourceText=async()=>page.locator('.desk-code-line > span:last-child').evaluateAll(xs=>xs.map(x=>x.textContent).join('\n'));
    assert.equal(await sourceText(),previewRun.source.candidate.trimEnd());
    await capture('01-home-desktop', true);
    await page.locator('.desk-task[aria-pressed="true"]').hover();
    assert.equal((await contrast()).length,0,'Home hover must retain readable text');
    await page.getByRole('button',{name:'原始代码',exact:true}).click();
    assert.equal(await sourceText(),previewRun.source.initial.trimEnd());
    await page.getByRole('button',{name:'交付代码',exact:true}).click();
    const rejected=recent.jobs.find(j=>j.status==='Rejected');
    if(rejected){
      await page.locator('.desk-task').filter({hasText:`#${rejected.jobId}`}).click();
      await page.getByTestId('home-delivery').waitFor();
      assert.equal(await page.locator('.desk-delivery .prototype-state').getAttribute('data-status'),'Rejected');
      const failed=await data(`/relay/jobs/${rejected.jobId}`);
      assert.equal(await sourceText(),failed.runs.at(-1).source.candidate.trimEnd());
      await capture('home-rejected');
    }
    await page.getByRole('link', {name:'查看全部任务'}).click();
    await page.getByTestId('status-filter').waitFor();
    await page.locator('.market-job').first().waitFor();
    assert.equal(await page.locator('nav[aria-label="主导航"] [aria-current="page"]').innerText(),'任务市场');
  });
  await check('real state filter, search, empty state and pagination', async () => {
    await page.getByTestId('status-filter').selectOption('Completed');
    await page.locator('.market-job').first().waitFor();
    assert((await page.locator('.market-job .prototype-state').evaluateAll(xs=>xs.map(x=>x.dataset.status))).every(x=>x==='Completed'));
    const first = await page.locator('.market-job').first().getAttribute('data-testid');
    await page.getByRole('button',{name:'下一页',exact:true}).click();
    await page.locator('.market-job').first().waitFor();
    assert.notEqual(await page.locator('.market-job').first().getAttribute('data-testid'),first);
    await page.getByRole('button',{name:'回到首页',exact:true}).click();
    await page.locator('.market-job').first().waitFor();
    await page.getByTestId('job-search').fill('no-such-task-design-check');
    await page.locator('.prototype-empty').waitFor();
    assert.equal(await page.locator('.market-job').count(),0);
    await capture('02-market-empty');
    await page.getByTestId('job-search').fill('');
    await page.getByTestId('status-filter').selectOption('');
    await page.locator('.market-job').first().waitFor();
    await capture('03-market-desktop');
  });
  await check('creation form and disconnected-wallet guard', async () => {
    await open('/create');
    assert(await page.getByTestId('prepare-task').isDisabled());
    assert.equal(await page.locator('.prototype-steps li').count(),4);
    if(config.templates.length>1)await page.getByTestId('task-template').selectOption(config.templates[1].id);
    await page.getByTestId('task-expiry').selectOption('86400');
    assert.equal(await page.getByTestId('task-expiry').inputValue(),'86400');
    await capture('04-create-desktop',true);
    await page.getByTestId('connect-wallet').click();
    await page.getByRole('alert').filter({hasText:'未检测到浏览器钱包'}).waitFor();
  });
  await check('task data, disclosure, clipboard and keyboard tabs', async () => {
    await open('/jobs/19');
    assert.equal(await page.locator('.prototype-summary .prototype-state').getAttribute('data-status'),detail.job.status);
    assert.equal(await page.locator('.bounty-task-workspace details').first().getAttribute('open'),null);
    await page.getByText('展开完整任务清单 JSON',{exact:true}).click();
    assert((await page.locator('.bounty-task-workspace details pre').innerText()).includes(detail.task.templateId));
    await page.getByText('展开完整任务清单 JSON',{exact:true}).click();
    await page.getByRole('button',{name:'复制需求方地址',exact:true}).click();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),detail.job.client);
    await page.getByRole('tab',{name:'任务输入',exact:true}).focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.getByRole('tab',{name:'候选代码',exact:true}).getAttribute('aria-selected'),'true');
    assert.equal((await page.getByTestId('candidate-source').innerText()).trim(),run.source.candidate.trim());
    await capture('05-task-candidate');
    await page.keyboard.press('End');
    assert.equal(await page.getByRole('tab',{name:'运行历史',exact:true}).getAttribute('aria-selected'),'true');
    await page.keyboard.press('Home');
    await capture('06-task-desktop',true);
  });
  await check('run timeline and real evidence export', async () => {
    await open(`/runs/${run.runId}`);
    await page.getByTestId('run-events').waitFor();
    await capture('07-run-desktop',true);
    await open('/evidence/jobs/19');
    await page.getByTestId('balance-deltas').waitFor();
    const downloading=page.waitForEvent('download');
    await page.getByTestId('export-evidence').click();
    const download=await downloading;
    assert.equal(download.suggestedFilename(),'agentbounty-job-19-evidence.json');
    await download.saveAs(resolve(output,'exported-evidence.json'));
    await capture('08-evidence-desktop',true);
  });
  const routes=[['home','/'],['market','/jobs'],['create','/create'],['detail','/jobs/19'],['agents','/agents'],['demo','/demo'],['run',`/runs/${run.runId}`],['evidence','/evidence/jobs/19']];
  await check('responsive layout and visible text contrast across eight routes', async () => {
    for(const width of [360,390,768,1366,1920]) {
      await page.setViewportSize({width,height:width>=1366?1080:900});
      for(const [name,path] of routes) {
        await open(path);
        const metrics=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,h1:document.querySelectorAll('h1').length}));
        report.layouts.push({name,...metrics});
        assert(metrics.scroll<=width,`${name} overflows at ${width}: ${metrics.scroll}`);
        assert.equal(metrics.h1,1,`${name} requires one h1`);
        if(width===390 && name==='home') {
          const selectedId = await page.getByRole('combobox',{name:'选择最近任务'}).inputValue();
          const firstId = await page.locator('.desk-mobile-picker option').first().getAttribute('value');
          await page.getByRole('combobox',{name:'选择最近任务'}).selectOption(firstId);
          await page.locator(`[aria-label="任务 ${firstId} 交付记录"]`).waitFor();
          await page.getByRole('combobox',{name:'选择最近任务'}).selectOption(selectedId);
          await page.locator(`[aria-label="任务 ${selectedId} 交付记录"]`).waitFor();
        }
        if(width===390)await capture(`mobile-${name}`,name==='home');
        if(width===1366)report.contrast.push({name,failures:await contrast()});
      }
    }
    assert(report.contrast.every(x=>x.failures.length===0),'Visible text contrast below the measured threshold; inspect report.');
  });
  await check('reduced motion and skip navigation',async()=>{
    await page.emulateMedia({reducedMotion:'reduce'});
    await open('/');
    const animation=await page.locator('.desk-delivery').evaluate(e=>getComputedStyle(e).animationName);
    assert.equal(animation,'none');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'跳至主要内容');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement?.id),'bounty-content');
  });
  await check('API failure preserves home and retry recovers',async()=>{
    await page.route('**/api/prototype/config',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'TEST_UNAVAILABLE',message:'本地服务暂时不可用（故障注入验证）'}})}));
    await open('/');
    assert((await page.locator('h1').innerText()).includes('任务档案'));
    await page.getByText('本地服务未连接',{exact:true}).waitFor();
    await page.unroute('**/api/prototype/config');
    await page.getByRole('button',{name:'重新连接本地服务'}).click();
    await page.getByText('本地配置已连接',{exact:true}).waitFor();
  });
  await check('home detail failure and retry recover without stale records',async()=>{
    await page.setViewportSize({width:1440,height:1000});
    await open('/');
    const recent=await data('/relay/jobs?limit=5');
    const selected=recent.jobs.find(j=>j.status==='Completed') ?? recent.jobs[0];
    const another=recent.jobs.find(j=>j.jobId!==selected.jobId);
    assert(another,'Fixture requires another real task');
    const pattern=`**/api/prototype/relay/jobs/${another.jobId}`;
    await page.route(pattern,route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:{code:'TEST_UNAVAILABLE',message:'任务读取暂时不可用（故障注入验证）'}})}));
    await page.locator('.desk-task').filter({hasText:`#${another.jobId}`}).click();
    await page.getByRole('button',{name:'重新读取任务',exact:true}).waitFor();
    assert.equal(await page.getByTestId('home-delivery').count(),0,'Previous job must not masquerade as current selection');
    await page.unroute(pattern);
    await page.getByRole('button',{name:'重新读取任务',exact:true}).click();
    await page.locator(`[aria-label="任务 ${another.jobId} 交付记录"]`).waitFor();
  });
  await check('injected empty test summary does not claim a pass',async()=>{
    const recent=await data('/relay/jobs?limit=5');
    const selected=recent.jobs.find(j=>j.status==='Completed') ?? recent.jobs[0];
    const record=await data(`/relay/jobs/${selected.jobId}`);
    const fixture=structuredClone(record);
    fixture.runs.at(-1).publicTests={total:0,passed:0,failed:0,timedOut:0};
    const pattern=`**/api/prototype/relay/jobs/${selected.jobId}`;
    await page.route(pattern,route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(fixture)}));
    await open('/');
    await page.getByTestId('home-delivery').waitFor();
    const result=page.locator('.desk-result').first();
    assert((await result.innerText()).includes('尚无测试结果'));
    assert.equal(await result.locator('.prototype-pass').count(),0);
    await page.unroute(pattern);
  });
  assert.equal(report.pageErrors.length,0);
  assert.equal(report.writes.length,0);
  assert.equal(report.blockedRequests.length,0);
  report.status='PASS';
} catch(error) {report.status='FAIL';report.error=error.stack;process.exitCode=1;}
finally {report.finishedAt=new Date().toISOString();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2)+'\n');await browser.close();console.log(JSON.stringify({output,status:report.status,checks:report.checks,errors:report.pageErrors,contrast:report.contrast.filter(x=>x.failures.length),error:report.error}));}
