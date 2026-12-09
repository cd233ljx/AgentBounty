#!/usr/bin/env node
// Uses the existing locked ws dependency and an installed browser; installs nothing.
import { homedir } from 'node:os';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(resolve(root, 'plugin/package.json'));
const WebSocket = require('ws');
const demoMode = process.env.BROWSER_DEMO_MODE ?? 'scripted';
if (!['scripted', 'live'].includes(demoMode)) throw new Error('BROWSER_DEMO_MODE must be scripted or live');
const evidence = resolve(root, process.env.AGENTBOUNTY_EVIDENCE_DIR ??
  (demoMode === 'live' ? 'evidence/m3-20261010-agy' : 'evidence/m2-20261010-demo'));
if (!evidence.startsWith(resolve(root, 'evidence') + '/')) throw new Error('Evidence must be inside the project evidence directory');
const shots = resolve(evidence, 'screenshots');
const profile = resolve(root, `.runtime/browser-demo-${process.pid}`);
const origin = 'http://127.0.0.1:3000';
const chromium = `${homedir()}/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell`;
const runStamp = new Date().toISOString().replace(/[:.]/g, '-');
await Promise.all([mkdir(profile, { recursive: true }), mkdir(shots, { recursive: true })]);

const report = {
  schemaVersion: 'agentbounty.browser-checks.v1', startedAt: new Date().toISOString(),
  browserBinary: chromium,
  mode: demoMode,
  scope: 'Actual local browser, real HTTP dashboard and RPC-backed records; explicitly marked client-only negative fixtures',
  checks: [], screenshots: [], console: [], requests: [], responses: [], failures: [],
};
function check(name, passed, detail, source = 'real browser and live local API') {
  report.checks.push({ name, status: passed ? 'PASS' : 'FAIL', detail, source });
  if (!passed) throw new Error(name);
}
const delay = ms => new Promise(resolveDelay => setTimeout(resolveDelay, ms));
async function until(fn, label, timeout = 20_000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { const value = await fn(); if (value) return value; } catch { /* retry browser readiness */ }
    await delay(150);
  }
  throw new Error(`Timed out: ${label}`);
}

const chrome = spawn(chromium, [
  '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-proxy-server',
  '--disable-background-networking', '--disable-component-update', '--disable-default-apps',
  '--disable-sync', '--no-first-run', '--no-default-browser-check', '--metrics-recording-only',
  '--disable-domain-reliability', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
  `--user-data-dir=${profile}`, 'about:blank',
], { cwd: root, stdio: ['ignore', 'ignore', 'pipe'] });
let chromeLog = '';
chrome.stderr.on('data', bytes => { chromeLog += bytes.toString(); });
let socket;
let sequence = 0;
const pending = new Map();
function cdp(method, params = {}) {
  const id = ++sequence;
  return new Promise((resolveCall, rejectCall) => {
    const timer = setTimeout(() => { pending.delete(id); rejectCall(new Error(`CDP timed out: ${method}`)); }, 20_000);
    pending.set(id, { resolveCall, rejectCall, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
}
async function click(selector) {
  const point = await evaluate(`(() => { const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) throw new Error('Missing control'); element.scrollIntoView({block:'center',behavior:'instant'});
    const box = element.getBoundingClientRect(); return {x:box.left+box.width/2,y:box.top+box.height/2}; })()`);
  await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', button: 'left', clickCount: 1, ...point });
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', button: 'left', clickCount: 1, ...point });
}
async function refresh() {
  await click('.local-intro .local-button');
  await until(async () => !await evaluate('document.querySelector(".local-intro .local-button").disabled'), 'refresh complete');
}
async function chooseJob(id) {
  const index = await evaluate(`Array.from(document.querySelectorAll('.local-job-card')).findIndex(element => element.querySelector('.local-job-id').textContent.startsWith('JOB #${id}'))`);
  if (index < 0) throw new Error(`Job ${id} not found in real page`);
  await click(`.local-job-card:nth-child(${index + 1})`);
  await until(async () => await evaluate(`document.querySelector('.local-job-card.selected .local-job-id').textContent.startsWith('JOB #${id}')`), 'job selection');
}
async function capture(name, width, height) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await evaluate(`window.scrollTo({top:${width} < 1500 ? Math.max(0, document.querySelector('.local-workspace').offsetTop - 24) : 0,behavior:'instant'})`);
  await delay(250);
  const png = await cdp('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const filename = `${runStamp}-${name}`;
  await writeFile(resolve(shots, filename), Buffer.from(png.data, 'base64'));
  report.screenshots.push({ path: `screenshots/${filename}`, width, height, source: 'verified real chain job; no simulated content' });
}

try {
  const port = await until(async () => (await readFile(resolve(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0], 'Chromium CDP startup');
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = targets.find(item => item.type === 'page');
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolveOpen, rejectOpen) => { socket.once('open', resolveOpen); socket.once('error', rejectOpen); });
  socket.on('message', bytes => {
    const message = JSON.parse(bytes.toString());
    if (message.id) {
      const entry = pending.get(message.id); if (!entry) return;
      pending.delete(message.id); clearTimeout(entry.timer);
      if (message.error) entry.rejectCall(new Error(message.error.message)); else entry.resolveCall(message.result);
    } else if (message.method === 'Network.requestWillBeSent') {
      report.requests.push({ requestId: message.params.requestId, url: message.params.request.url, method: message.params.request.method, type: message.params.type });
    } else if (message.method === 'Network.responseReceived') {
      report.responses.push({ requestId: message.params.requestId, url: message.params.response.url, status: message.params.response.status,
        mimeType: message.params.response.mimeType, type: message.params.type });
    } else if (message.method === 'Network.loadingFailed') {
      report.failures.push({ requestId: message.params.requestId, error: message.params.errorText, cancelled: message.params.canceled ?? false,
        type: message.params.type, blockedReason: message.params.blockedReason, corsErrorStatus: message.params.corsErrorStatus });
    } else if (message.method === 'Runtime.consoleAPICalled') {
      report.console.push({ type: message.params.type, args: message.params.args.map(item => item.value ?? item.description) });
    } else if (message.method === 'Runtime.exceptionThrown') {
      report.console.push({ type: 'exception', text: message.params.exceptionDetails.text });
    }
  });
  await Promise.all([cdp('Page.enable'), cdp('Runtime.enable'), cdp('Network.enable')]);
  await cdp('Network.setBlockedURLs', { urls: ['https://*'] });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: `${origin}/` });
  await until(async () => await evaluate('location.pathname === "/local" && !!document.querySelector(".local-job-card")'), 'root redirect and actual data rendering');
  check('local homepage redirect', await evaluate('location.pathname === "/local"'), 'Root routes to /local without cloud login');
  const response = await fetch(`${origin}/api/local-demo`, { cache: 'no-store' });
  const dashboard = await response.json();
  check('real dashboard HTTP and deployment', response.ok && dashboard.schemaVersion === 'agentbounty.dashboard.v1' && dashboard.deployment.chainId === 31337,
    { status: response.status, chainId: dashboard.deployment.chainId, blockNumber: dashboard.chain.blockNumber, jobCount: dashboard.chain.jobCount,
      cacheControl: response.headers.get('cache-control') });
  check('no-store API header', response.headers.get('cache-control')?.includes('no-store'), response.headers.get('cache-control'));
  report.chainJobs = dashboard.jobs.map(job => ({ jobId: job.jobId, status: job.status, runId: job.run?.runId ?? null,
    mode: job.run?.mode ?? null, modelCalls: job.run?.modelCalls ?? null, verified: job.run?.verified ?? null }));
  const success = dashboard.jobs.find(job => job.status === 'Completed' && job.run?.verified && job.run.mode === demoMode);
  const rejected = dashboard.jobs.find(job => job.status === 'Rejected' && job.run?.verified && job.run.mode === 'scripted');
  check(`${demoMode} success and real scripted reject evidence available`, !!success && !!rejected, report.chainJobs);
  await chooseJob(success.jobId);
  check('selected task mode matches API evidence', await evaluate(`document.querySelector('.local-notice').dataset.runMode === ${JSON.stringify(demoMode)} &&
    document.querySelector('.local-run-summary [data-run-mode]').dataset.runMode === ${JSON.stringify(demoMode)}`),
    { jobId: success.jobId, mode: success.run.mode, modelCalls: success.run.modelCalls });
  if (demoMode === 'live') {
    check('real agy generation metadata and attempts available', success.run.modelCalls > 0 &&
      success.run.model?.provider === 'agy-cli' && success.run.model.invocationSemantics === 'cli-generations' &&
      success.run.model.attempts.length > 0 && success.run.model.attempts.some(attempt => attempt.publicVerdict === 'pass'),
      { jobId: success.jobId, modelCalls: success.run.modelCalls, modelLabel: success.run.model?.label,
        attempts: success.run.model?.attempts.map(attempt => ({ attempt: attempt.attempt, status: attempt.status, publicVerdict: attempt.publicVerdict })) });
    check('real model label and generation count rendered', await evaluate(`document.querySelector('.local-model-label').textContent === ${JSON.stringify(success.run.model.label)} &&
      document.querySelector('.local-detail-heading').textContent.includes('agy CLI 生成 ${success.run.modelCalls} 次') &&
      document.querySelector('.local-notice').textContent.includes('真实模型调用') &&
      document.querySelector('.local-model-attempts').textContent.includes('公开测试通过')`),
      { modelLabel: success.run.model.label, modelCalls: success.run.modelCalls, attempts: success.run.model.attempts.length });
    await capture('live-timeline-1366x768.png', 1366, 768);
    await capture('live-timeline-1920x1080.png', 1920, 1080);
    const scripted = dashboard.jobs.find(job => job.run?.verified && job.run.mode === 'scripted');
    check('scripted fallback record remains explicit', !!scripted && scripted.run.modelCalls === 0, { jobId: scripted?.jobId });
    await chooseJob(scripted.jobId);
    check('switching task updates scripted mode and clears live model detail', await evaluate(`document.querySelector('.local-notice').dataset.runMode === 'scripted' &&
      document.querySelector('.local-notice').textContent.includes('预设 Python 修复产物') &&
      document.querySelector('.local-detail-heading').textContent.includes('模型调用 0 次') && !document.querySelector('.local-model-label, .local-model-attempts')`),
      { jobId: scripted.jobId, mode: scripted.run.mode, modelCalls: scripted.run.modelCalls });
    await chooseJob(success.jobId);
  } else {
    check('scripted task explicitly marks preset repair and zero model calls', success.run.modelCalls === 0 &&
      await evaluate(`document.querySelector('.local-notice').textContent.includes('预设 Python 修复产物') &&
        document.querySelector('.local-detail-heading').textContent.includes('模型调用 0 次')`),
      { jobId: success.jobId, mode: success.run.mode, modelCalls: success.run.modelCalls });
  }
  await click('#tab-source');
  check('verified code matches actual API artifact', await evaluate(`document.querySelectorAll('.local-source-grid code')[1]?.textContent === ${JSON.stringify(success.run.source.candidate)}`),
    { jobId: success.jobId, runId: success.run.runId });
  await click('#tab-diff');
  check('success task diff tab', await evaluate('!!document.querySelector(".local-diff .added") && !!document.querySelector(".local-diff .removed")'),
    { jobId: success.jobId, chainState: success.status });
  await capture(`${demoMode}-success-diff-1366x768.png`, 1366, 768);
  await capture(`${demoMode}-success-diff-1920x1080.png`, 1920, 1080);
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowRight', code: 'ArrowRight' });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowRight', code: 'ArrowRight' });
  check('keyboard tab navigation', await evaluate('document.querySelector("#tab-report").getAttribute("aria-selected") === "true"'), 'ArrowRight moves from diff to independent report');
  await chooseJob(rejected.jobId);
  await click('#tab-report');
  check('independent rejection report rendered', await evaluate('document.querySelector(".local-tab-content").textContent.includes("未通过") && !!document.querySelector(".local-tab-content tbody tr")'),
    { jobId: rejected.jobId, verdict: rejected.run.verification.verdict, summary: rejected.run.verification.summary });
  check('report bound to actual settlement CID and calldata', await evaluate(`document.querySelector('.local-settlement').textContent.includes(${JSON.stringify(rejected.run.settlement.reportCid)}) && document.querySelector('.local-settlement').textContent.includes(${JSON.stringify(rejected.run.settlement.decodedReason)})`),
    { reportCid: rejected.run.settlement.reportCid, transactionHash: rejected.run.settlement.transactionHash });
  await capture('rejected-report-1366x768.png', 1366, 768);
  await capture('rejected-report-1920x1080.png', 1920, 1080);
  await chooseJob(success.jobId);
  await click('#tab-timeline');
  check('real logs and transactions visible', await evaluate(`document.querySelector('.local-timeline').textContent.includes(${JSON.stringify(success.run.logs[0].message)}) && document.querySelector('.local-transactions').textContent.includes(${JSON.stringify(success.run.transactions[0].hash)})`),
    { jobId: success.jobId, logs: success.run.logs.length, transactions: success.run.transactions.length });
  const historical = dashboard.jobs.find(job => !job.run && ['Completed', 'Rejected', 'Expired'].includes(job.status));
  if (historical) {
    await chooseJob(historical.jobId);
    check('historical M1 task keeps absent execution evidence explicit', await evaluate(`document.querySelector('.local-tab-content').textContent.includes('早期 M1 合成链上演示') &&
      document.querySelector('.local-notice').dataset.runMode === 'none' && !document.querySelector('.local-run-summary, .local-timeline, .local-model-attempts')`),
      { jobId: historical.jobId, run: null });
    await chooseJob(success.jobId);
  }
  check('no horizontal viewport overflow', await evaluate('document.documentElement.scrollWidth <= innerWidth'), '1920 desktop layout fits viewport');

  await evaluate(`window.__walletRequests=[]; window.ethereum={request:async({method})=>{window.__walletRequests.push(method);throw new Error('user rejected');}};`);
  await click('.local-wallet button');
  await until(async () => await evaluate('document.querySelector(".local-wallet").textContent.includes("连接未完成")'), 'wallet rejection message');
  check('wallet permission rejection stays usable', await evaluate('!!document.querySelector(".local-job-card") && window.__walletRequests.join() === "eth_requestAccounts"'),
    'Injected provider rejects connection; no signing method called', 'client-only injected wallet fixture; no wallet extension installed');
  await evaluate(`window.__walletRequests=[]; window.ethereum={request:async({method})=>{window.__walletRequests.push(method);return method==='eth_requestAccounts'?['0x0000000000000000000000000000000000001234']:'0x1';}};`);
  await click('.local-wallet button');
  await until(async () => await evaluate('document.querySelector(".local-wallet").textContent.includes("请切换到 Anvil 31337")'), 'wrong wallet network message');
  check('wrong wallet chain only produces a hint', await evaluate('window.__walletRequests.join() === "eth_requestAccounts,eth_chainId" && !!document.querySelector(".local-job-card")'),
    'Chain ID 1 shown; no switch, signing or transaction request', 'client-only injected wallet fixture; no real mainnet operation');

  await evaluate(`window.__realFetch=window.fetch.bind(window);window.__clientFixture='none';window.fetch=async(input,options)=>{
    const response=await window.__realFetch(input,options);
    if(String(input)!=='/api/local-demo'||window.__clientFixture==='none')return response;
    if(window.__clientFixture==='503')return new Response(JSON.stringify({error:'controlled client test'}),{status:503,headers:{'Content-Type':'application/json'}});
    const data=await response.json();const job=data.jobs.find(item=>item.jobId==='${success.jobId}');
    if(window.__clientFixture==='unsafe-text'){job.run.source.initial='<script>window.__unsafeExecuted=true</script><img src="https://invalid.example/pixel" onerror="window.__unsafeExecuted=true">';}
    if(window.__clientFixture==='unverified'){job.run.verified=false;}
    return new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json'}});
  };window.__clientFixture='unsafe-text';`);
  await refresh(); await chooseJob(success.jobId); await click('#tab-source');
  check('untrusted code rendered as escaped text', await evaluate('document.querySelector(".local-code").textContent.includes("<script>") && !document.querySelector(".local-code script, .local-code img") && !window.__unsafeExecuted'),
    'Script and img strings appear only as code text', 'client-only response fixture based on live dashboard; no stored artifact was modified');
  await evaluate('window.__clientFixture="unverified"');
  await refresh(); await chooseJob(success.jobId); await click('#tab-source');
  check('unverified run hides code, reports and model claims', await evaluate(`document.querySelector('.local-tab-content').textContent.includes('核验失败') &&
    !document.querySelector('.local-code, .local-artifacts, .local-settlement, .local-model-label, .local-model-attempts') &&
    !document.querySelector('.local-detail-heading').textContent.includes('agy CLI 生成') &&
    !document.querySelector('.local-detail-heading').textContent.includes('模型调用 0 次')`),
    'Code, report, CID, settlement, model label and invocation claims hidden', 'client-only unverified flag fixture; no persisted evidence changed');
  await evaluate('window.__clientFixture="503"');
  await refresh();
  check('HTTP failure clears previous success snapshot', await evaluate('!!document.querySelector("[role=alert]") && !document.querySelector(".local-job-card, .local-stats, .local-workspace")'),
    'Previous jobs, balances and state cards are removed', 'client-only HTTP 503 fixture; live Anvil remained running');
  await evaluate('window.__clientFixture="none";window.fetch=window.__realFetch');
  await refresh();
  check('page recovers to real data after error', await evaluate('!!document.querySelector(".local-job-card") && !document.querySelector("[role=alert]")'), 'Real API snapshot restored after fixture removal');
  const external = report.requests.filter(item => /^(https?|wss?):/.test(item.url) && new URL(item.url).hostname !== '127.0.0.1');
  check('browser requests remain local', external.length === 0, { totalRequests: report.requests.length, external });
  const exceptions = report.console.filter(item => item.type === 'exception' || item.type === 'error');
  check('no browser exceptions or console errors', exceptions.length === 0, exceptions);
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL'; report.error = error.message; process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  await writeFile(resolve(evidence, `browser-checks-${runStamp}.json`), JSON.stringify(report, null, 2) + '\n');
  await writeFile(resolve(evidence, `browser-chromium-${runStamp}.log`), chromeLog);
  if (report.status === 'PASS') await writeFile(resolve(evidence, 'browser-checks.json'), JSON.stringify(report, null, 2) + '\n');
  if (socket?.readyState === WebSocket.OPEN) {
    try { await cdp('Browser.close'); } catch { /* browser socket closes before confirmation */ }
    socket.close();
  }
  chrome.kill('SIGTERM');
  console.log(JSON.stringify({ status: report.status, checks: report.checks.length, evidence: `browser-checks-${runStamp}.json`, screenshots: report.screenshots.map(item => item.path), error: report.error }));
}
