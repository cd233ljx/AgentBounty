import { homedir } from 'node:os';
import assert from 'node:assert/strict';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createWalletClient, decodeFunctionData, http } from '../plugin/node_modules/viem/_esm/index.js';
import { foundry } from '../plugin/node_modules/viem/_esm/chains/index.js';
import { localAccount } from '../plugin/dist/local/roles.js';
import { formatBounty } from '../frontend/src/lib/local-demo.ts';

// Keys remain in this Node process. Only EIP-1193 requests/results cross into the browser.
// This fixture is explicitly identified in the actual UI; it does not claim extension coverage.
const root = resolve(import.meta.dirname, '..');
const web = 'http://127.0.0.1:3000';
const rpc = 'http://127.0.0.1:8545';
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const out = resolve(root, 'evidence/m4-20261011-prototype/browser', stamp);
const playwrightPath = resolve(root, '.runtime/prototype-browser/node_modules/playwright-core/index.mjs');
const chrome = `${homedir()}/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell`;
const writesEnabled = process.env.PROTOTYPE_BROWSER_TRANSACTIONS === '1';
const report = { schemaVersion: 'agentbounty.prototype.browser.v1', startedAt: new Date().toISOString(),
  mode: writesEnabled ? 'real-local-transactions-and-scripted' : 'read-only',
  wallet: { kind: 'Node-side public-development-account EIP1193 fixture', keysInBrowser: false, extensionVerified: false },
  checks: [], screenshots: [], pageErrors: [], consoleErrors: [], blockedExternal: [], walletRequests: [] };
await access(playwrightPath); await access(chrome); await mkdir(resolve(out, 'screenshots'), { recursive: true });
const { chromium } = await import(pathToFileURL(playwrightPath).href);
const manifest = JSON.parse(await readFile(resolve(root, 'deployments/course-local.json'), 'utf8'));
assert.equal(manifest.chainId, 31337); assert.equal(manifest.rpcPublicUrl, rpc);
const configResponse = await fetch(web + '/api/prototype/config');
assert.equal(configResponse.status, 200, 'Start the local prototype and Web services before running this script');
const config = await configResponse.json();
assert.equal(config.deployment.environmentId, manifest.environmentId);
const recoveryFile = process.env.PROTOTYPE_BROWSER_RECOVERY_FILE;
const recovery = recoveryFile ? JSON.parse(await readFile(resolve(root, recoveryFile), 'utf8')) : null;
if (recovery) {
  assert.equal(recovery.journal.environmentId, manifest.environmentId);
  assert.equal(recovery.journal.client.toLowerCase(), config.roles.client.toLowerCase());
  report.recoverySource = recoveryFile; report.originalJobId = recovery.journal.jobId;
}
const browser = await chromium.launch({ executablePath: chrome, headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--disable-background-networking', '--no-proxy-server'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1,
  locale: 'zh-CN', timezoneId: 'Asia/Shanghai', acceptDownloads: true });
const fixture = { role: 'client', wrongChain: false, rejectNext: null, loseNextSendResponse: false };
const sendHashes = [...(recovery?.transactionHashes ?? [])];
async function rpcRead(method, params = []) {
  const response = await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const result = await response.json(); if (result.error) throw new Error(result.error.message); return result.result;
}
await context.exposeBinding('__agentBountyWalletRequest', async (_source, request) => {
  const account = localAccount(fixture.role);
  const { method, params = [] } = request;
  report.walletRequests.push({ at: new Date().toISOString(), method, role: fixture.role });
  if (fixture.rejectNext === method) { fixture.rejectNext = null; throw new Error('User rejected the request (test fixture, code 4001)'); }
  if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [account.address];
  if (method === 'eth_chainId') return fixture.wrongChain ? '0x1' : rpcRead('eth_chainId');
  if (method === 'personal_sign') {
    const [message, address] = params;
    assert.equal(address.toLowerCase(), account.address.toLowerCase());
    return account.signMessage({ message: { raw: message } });
  }
  if (method === 'eth_sendTransaction') {
    assert(writesEnabled, 'Real transactions require PROTOTYPE_BROWSER_TRANSACTIONS=1');
    assert.equal(await rpcRead('eth_chainId'), '0x7a69'); assert(!fixture.wrongChain);
    const tx = params[0]; assert.equal(tx.from.toLowerCase(), account.address.toLowerCase());
    const token = tx.to?.toLowerCase() === config.deployment.tokenAddress.toLowerCase();
    assert(token || tx.to?.toLowerCase() === config.deployment.escrowAddress.toLowerCase());
    const call = decodeFunctionData({ abi: token ? config.abis.token : config.abis.escrow, data: tx.data });
    assert(['createJob', 'setBudget', 'approve', 'fund'].includes(call.functionName));
    assert.equal(fixture.role, 'client');
    const client = createWalletClient({ account, chain: foundry, transport: http(rpc, { retryCount: 0 }) });
    const hash = await client.sendTransaction({ account, chain: foundry, to: tx.to, data: tx.data,
      value: tx.value ? BigInt(tx.value) : 0n,
      ...(tx.nonce ? { nonce: Number(tx.nonce) } : {}),
      ...(tx.gas ? { gas: BigInt(tx.gas) } : {}),
      ...(tx.gasPrice ? { gasPrice: BigInt(tx.gasPrice) } : {}),
      ...(tx.maxFeePerGas ? { maxFeePerGas: BigInt(tx.maxFeePerGas) } : {}),
      ...(tx.maxPriorityFeePerGas ? { maxPriorityFeePerGas: BigInt(tx.maxPriorityFeePerGas) } : {}) });
    sendHashes.push(hash);
    if (fixture.loseNextSendResponse) {
      fixture.loseNextSendResponse = false;
      throw new Error('钱包通讯中断，未收到原交易哈希（测试注入，真实交易已广播）');
    }
    return hash;
  }
  if (['eth_getTransactionReceipt', 'eth_getTransactionByHash', 'eth_blockNumber', 'eth_estimateGas', 'eth_gasPrice', 'eth_getBlockByNumber', 'eth_call'].includes(method)) return rpcRead(method, params);
  throw new Error('Unsupported test wallet method: ' + method);
});
await context.addInitScript(({ journal, storageKey, origin }) => {
  const listeners = new Map();
  const provider = {
    isAgentBountyTestWallet: true,
    request: (request) => window.__agentBountyWalletRequest(request),
    on: (event, listener) => { const set = listeners.get(event) ?? new Set(); set.add(listener); listeners.set(event, set); },
    removeListener: (event, listener) => listeners.get(event)?.delete(listener),
  };
  Object.defineProperty(window, 'ethereum', { value: provider, configurable: false });
  window.__agentBountyWalletEmit = (event) => { for (const listener of listeners.get(event) ?? []) listener(); };
  if (journal && window.location.origin === origin && !localStorage.getItem(storageKey)) localStorage.setItem(storageKey, JSON.stringify(journal));
}, { journal: recovery?.journal ?? null,
  storageKey: `agentbounty:creation:v1:${config.deployment.environmentId}:${config.deployment.escrowAddress.toLowerCase()}:${config.roles.client.toLowerCase()}`, origin: web });
await context.route('**/*', async (route) => {
  const target = new URL(route.request().url());
  if (['http:', 'https:', 'ws:', 'wss:'].includes(target.protocol) && target.hostname !== '127.0.0.1') {
    report.blockedExternal.push({ url: target.origin + target.pathname, resourceType: route.request().resourceType() });
    return route.abort('blockedbyclient');
  }
  return route.continue();
});
const page = await context.newPage();
page.on('pageerror', (error) => report.pageErrors.push(error.message));
page.on('console', (message) => { if (message.type() === 'error') report.consoleErrors.push(message.text().slice(0, 500)); });
async function readApi(path) {
  const response = await fetch(web + '/api/prototype' + path); const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body)); return body;
}
async function goto(path, testId) {
  await page.goto(web + path, { waitUntil: 'domcontentloaded' });
  await page.getByTestId(testId).waitFor({ state: 'visible', timeout: 45000 });
  await page.waitForFunction(() => !document.body.textContent.includes('正在读取本地链上数据'));
  await page.evaluate(() => document.fonts.ready);
}
async function capture(name, scope = {}) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const path = resolve(out, 'screenshots', name + '.png');
  await page.screenshot({ path, animations: 'disabled', fullPage: false });
  report.screenshots.push({ name, path, url: page.url(), viewport: page.viewportSize(),
    at: new Date().toISOString(), environmentId: manifest.environmentId, fixture: 'public test injected wallet', ...scope });
}
async function check(name, work) {
  try { const detail = await work(); report.checks.push({ name, status: 'PASS', detail: detail ?? null }); console.log(JSON.stringify({ name, status: 'PASS' })); }
  catch (error) { report.checks.push({ name, status: 'FAIL', error: error.message }); console.log(JSON.stringify({ name, status: 'FAIL', error: error.message })); throw error; }
}
async function switchRole(role, wrongChain = false) {
  fixture.role = role; fixture.wrongChain = wrongChain;
  await page.evaluate(() => { window.__agentBountyWalletEmit('accountsChanged'); window.__agentBountyWalletEmit('chainChanged'); });
  await page.waitForFunction(({ address, wrong }) => document.querySelector('[data-testid="connect-wallet"]')?.textContent.includes(address.slice(0, 6)) &&
    (!wrong || document.body.textContent.includes('钱包网络不匹配')), { address: localAccount(role).address, wrong: wrongChain });
}
let createdJobId; let runId;
try {
  await check('real marketplace and state filter', async () => {
    await goto('/jobs', 'prototype-jobs'); await capture('01-marketplace');
    await page.getByTestId('status-filter').selectOption('Completed');
    await page.waitForFunction(() => [...document.querySelectorAll('[data-testid^="job-"] [data-status]')].every((item) => item.getAttribute('data-status') === 'Completed'));
    const data = await readApi('/relay/jobs?status=Completed&limit=24'); assert(data.jobs.every((job) => job.status === 'Completed'));
    return { jobs: data.jobs.length, sync: data.sync };
  });
  if (!recovery) await check('wrong-chain wallet blocks preparation', async () => {
    fixture.role = 'client'; fixture.wrongChain = true; await goto('/create', 'prototype-create');
    await page.getByTestId('connect-wallet').click(); await page.getByText('钱包网络不匹配。请切换至 Anvil 31337 后继续；已保存的交易记录仍可查询。').waitFor();
    assert(await page.getByTestId('prepare-task').isDisabled()); fixture.wrongChain = false;
    await page.evaluate(() => window.__agentBountyWalletEmit('chainChanged'));
    await page.waitForFunction(() => !document.querySelector('[data-testid="prepare-task"]')?.disabled);
    return { faultInjection: 'eth_chainId=1; chain remains actual Anvil 31337' };
  });
  if (writesEnabled) {
    if (!recovery) await check('EIP191 signature rejection preserves creation state', async () => {
      fixture.rejectNext = 'personal_sign'; await page.getByTestId('prepare-task').click();
      await page.getByRole('alert').filter({ hasText: '取消钱包签名' }).waitFor();
      assert.equal(sendHashes.length, 0); assert(await page.getByTestId('prepare-task').isVisible());
      return { faultInjection: 'personal_sign rejection', sentTransactions: 0 };
    });
    if (!recovery) await check('prepare actual template without model calls', async () => {
      await page.getByTestId('prepare-task').click(); await page.getByText('已冻结的任务输入').waitFor({ timeout: 45000 });
      await capture('02-create-prepared', { templateId: await page.getByTestId('task-template').inputValue() });
      return { templateId: await page.getByTestId('task-template').inputValue() };
    });
    if (!recovery) await check('transaction rejection allows retry without broadcast', async () => {
      fixture.rejectNext = 'eth_sendTransaction'; await page.getByTestId('next-creation-step').click();
      await page.getByRole('alert').filter({ hasText: '取消钱包签名' }).waitFor();
      assert.equal(sendHashes.length, 0); return { faultInjection: 'eth_sendTransaction rejection', sentTransactions: 0 };
    });
    if (recovery) await check('recover original job and pending nonce without recreating', async () => {
      await goto('/create', 'prototype-create'); await page.getByTestId('query-receipt').click();
      const pending = recovery.journal.steps.find((step) => step.status === 'pending');
      await page.waitForFunction((name) => document.querySelector(`[data-testid="creation-${name}"]`)?.getAttribute('data-step-status') === 'confirmed', pending.name, { timeout: 45000 });
      assert.equal(sendHashes.length, recovery.transactionHashes.length);
      return { jobId: recovery.journal.jobId, originalHashes: recovery.transactionHashes, duplicateBroadcasts: 0 };
    });
    await check('four real wallet transactions and reload recovery', async () => {
      for (const [index, step] of ['create', 'budget', 'approve', 'fund'].entries()) {
        if (await page.getByTestId(`creation-${step}`).getAttribute('data-step-status') === 'confirmed') continue;
        if (index === 0) {
          // Real transaction, injected read outage: the chain may have mined it, but the browser has no receipt yet.
          // Never interpret this as a slow real chain or use this test-only state for product screenshots.
          await page.route(rpc + '/', async (route) => {
            const input = route.request().postDataJSON();
            if (input?.method === 'eth_getTransactionReceipt') return route.fulfill({ status: 200,
              contentType: 'application/json', body: JSON.stringify({ jsonrpc: '2.0', id: input.id, result: null }) });
            return route.continue();
          });
        }
        if (index === 1) fixture.loseNextSendResponse = true;
        await page.getByTestId('next-creation-step').click();
        if (index === 0) {
          await page.waitForFunction(() => document.querySelector('[data-testid="creation-create"]')?.getAttribute('data-step-status') === 'pending');
          await page.waitForFunction(() => document.querySelector('[data-testid="creation-create"] .prototype-hash')?.textContent.startsWith('0x'));
          const count = sendHashes.length; await page.reload({ waitUntil: 'domcontentloaded' });
          await page.getByTestId('query-receipt').waitFor({ timeout: 45000 }); assert.equal(sendHashes.length, count);
          await page.unroute(rpc + '/'); await page.getByTestId('query-receipt').click();
        }
        if (index === 1) {
          await page.getByRole('alert').waitFor();
          const count = sendHashes.length; assert.equal(count, 2);
          await page.getByTestId('query-receipt').click();
          await page.waitForFunction(() => document.querySelector('[data-testid="creation-budget"]')?.getAttribute('data-step-status') === 'confirmed', undefined, { timeout: 45000 });
          assert.equal(sendHashes.length, count);
        }
        await page.waitForFunction((name) => document.querySelector(`[data-testid="creation-${name}"]`)?.getAttribute('data-step-status') === 'confirmed', step, { timeout: 60000 });
      }
      assert.equal(sendHashes.length, 4); createdJobId = (await page.getByTestId('open-created-job').getAttribute('href')).split('/').at(-1);
      const detail = await readApi('/relay/jobs/' + createdJobId); assert.equal(detail.job.status, 'Funded'); assert.equal(detail.job.budgetBaseUnits, '100000000');
      await capture('03-create-funded-receipts', { jobId: createdJobId, transactionHashes: [...sendHashes] });
      return { jobId: createdJobId, transactionHashes: [...sendHashes], recovery: ['receipt-read outage with reload', 'send-response loss recovered by original nonce'], duplicateBroadcasts: 0 };
    });
    await check('signed provider starts actual scripted worker', async () => {
      await goto('/jobs/' + createdJobId, 'prototype-job'); await switchRole('provider');
      await page.getByTestId('start-run').click(); await page.waitForURL(/\/runs\/[0-9a-f-]+/, { timeout: 45000 });
      runId = page.url().split('/').at(-1); const started = Date.now(); let run;
      do {
        run = await readApi('/runs/' + runId);
        if (run.status === 'PASS' || run.status === 'FAIL') break;
        await new Promise((resolveWait) => setTimeout(resolveWait, 1000));
      } while (Date.now() - started < 180000);
      assert.equal(run.status, 'PASS', run.failure ?? run.stage); assert.equal(run.mode, 'scripted'); assert.equal(run.modelCalls, 0);
      assert.equal(run.scope.jobId, createdJobId); await page.waitForFunction(() => document.querySelector('[data-testid="run-status"]')?.textContent === '执行完成', undefined, { timeout: 30000 });
      await page.getByRole('heading', { name: '执行控制', exact: true }).waitFor();
      await page.waitForFunction(() => !document.querySelector('[data-testid="start-run"]'));
      await page.setViewportSize({ width: 1440, height: 1150 });
      await capture('04-scripted-run-timeline', { jobId: createdJobId, runId, mode: run.mode, modelCalls: run.modelCalls });
      await page.setViewportSize({ width: 1440, height: 1000 });
      return { jobId: createdJobId, runId, status: run.status, publicTests: run.publicTests, verification: run.verification.summary };
    });
  } else {
    for (const name of ['EIP191 signature rejection', 'transaction rejection', 'four wallet transactions', 'provider scripted worker']) report.checks.push({ name, status: 'NOT_RUN', reason: 'PROTOTYPE_BROWSER_TRANSACTIONS is not enabled' });
  }
  const all = await readApi('/relay/jobs?limit=100');
  const requestedCaptureJob = process.env.PROTOTYPE_SCREENSHOT_JOB_ID;
  const completed = all.jobs.find((job) => job.jobId === (requestedCaptureJob ?? createdJobId)) ?? all.jobs.find((job) => job.status === 'Completed');
  const rejected = all.jobs.find((job) => job.status === 'Rejected');
  if (completed) {
    await check('actual candidate source and job history', async () => {
      await goto('/jobs/' + completed.jobId, 'prototype-job'); await page.getByRole('tab', { name: '候选代码' }).click();
      const details = await readApi('/relay/jobs/' + completed.jobId); const latest = details.runs.at(-1);
      assert(latest?.source?.candidate); assert.equal(await page.getByTestId('candidate-source').textContent(), latest.source.candidate);
      await capture('05-task-candidate-source', { jobId: completed.jobId, runId: latest.runId, mode: latest.mode });
      if (!runId) { await goto('/runs/' + latest.runId, 'prototype-run'); await page.getByTestId('run-events').waitFor(); await page.getByRole('heading', { name: '执行控制', exact: true }).waitFor(); await page.waitForFunction(() => !document.querySelector('[data-testid="start-run"]')); await page.setViewportSize({ width: 1440, height: 1150 }); await capture('04-existing-run-timeline', { jobId: completed.jobId, runId: latest.runId, mode: latest.mode }); await page.setViewportSize({ width: 1440, height: 1000 }); }
      return { jobId: completed.jobId, runId: latest.runId };
    });
    await check('actual independent evidence, settlement, and JSON export', async () => {
      await goto('/evidence/jobs/' + completed.jobId, 'prototype-evidence');
      const evidence = await readApi('/evidence/jobs/' + completed.jobId); assert.equal(evidence.verified, true);
      assert.equal(evidence.settlement.verified, true); assert.equal(evidence.report.summary.failed, 0);
      assert.equal(evidence.balances.attribution.verified, true);
      assert.equal(evidence.balances.attribution.jobId, completed.jobId);
      const table = page.getByTestId('balance-deltas'); await table.waitFor();
      assert.deepEqual(await table.locator('thead th').allTextContents(), ['角色', '本任务净变化']);
      for (const [index, role] of ['client', 'provider', 'evaluator', 'treasury', 'escrow'].entries()) {
        const delta = evidence.balances.jobAttributedDelta[role];
        assert.equal(await table.locator('tbody tr').nth(index).locator('td').nth(1).textContent(),
          (BigInt(delta) > 0n ? '+' : '') + formatBounty(delta));
      }
      await capture('06-independent-evidence-settlement', { jobId: completed.jobId, verified: evidence.verified,
        fundAttributionVerified: true, jobAttributedDelta: evidence.balances.jobAttributedDelta,
        windowContainsOtherActivity: evidence.balances.windowContainsOtherActivity });
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-evidence').click()]);
      const exportPath = resolve(out, download.suggestedFilename()); await download.saveAs(exportPath);
      const saved = JSON.parse(await readFile(exportPath, 'utf8')); assert.equal(saved.scope.jobId, completed.jobId); assert.equal(saved.verified, true);
      return { jobId: completed.jobId, exportPath, cases: evidence.report.summary, missing: evidence.missing,
        jobAttributedDelta: evidence.balances.jobAttributedDelta, windowDelta: evidence.balances.windowDelta,
        otherActivityDelta: evidence.balances.otherActivityDelta };
    });
  }
  if (rejected) await check('actual rejected evidence and refund', async () => {
    await goto('/evidence/jobs/' + rejected.jobId, 'prototype-evidence'); const evidence = await readApi('/evidence/jobs/' + rejected.jobId);
    assert.equal(evidence.job.status, 'Rejected'); assert.equal(evidence.verified, true); assert(evidence.report.summary.failed > 0);
    await capture('07-rejected-evidence-refund', { jobId: rejected.jobId, mode: evidence.runs.at(-1)?.mode, verified: true });
    return { jobId: rejected.jobId, cases: evidence.report.summary };
  });
  await check('actual participant directory and task history', async () => {
    await goto('/agents', 'prototype-agents'); await capture('08-agent-directory');
    await goto('/agents/' + config.roles.provider, 'prototype-agent'); const history = await readApi('/relay/agents/' + config.roles.provider);
    assert(history.jobs.every((job) => job.provider.toLowerCase() === config.roles.provider.toLowerCase()));
    await capture('08-provider-task-history', { address: config.roles.provider, jobs: history.jobs.length }); return { jobs: history.jobs.length };
  });
  await check('actual mode navigation and responsive marketplace', async () => {
    await goto('/demo', 'prototype-demo'); await capture('09-demo-mode-navigation');
    await page.setViewportSize({ width: 390, height: 844 }); await goto('/jobs', 'prototype-jobs');
    const width = await page.evaluate(() => ({ body: document.documentElement.scrollWidth, viewport: window.innerWidth }));
    assert(width.body <= width.viewport, JSON.stringify(width));
    await page.screenshot({ path: resolve(out, 'screenshots', '10-responsive-marketplace.png'), animations: 'disabled' });
    report.screenshots.push({ name: '10-responsive-marketplace', path: resolve(out, 'screenshots', '10-responsive-marketplace.png'),
      url: page.url(), at: new Date().toISOString(), viewport: { width: 390, height: 844 }, environmentId: manifest.environmentId,
      fixture: 'public test injected wallet' });
    await page.setViewportSize({ width: 1440, height: 1000 }); return { width };
  });
  await check('safe source rendering and local-only requests', async () => {
    assert.equal(report.pageErrors.length, 0, JSON.stringify(report.pageErrors)); assert.equal(report.blockedExternal.length, 0, JSON.stringify(report.blockedExternal));
    const html = await page.content(); assert(!/test test test test test test test test test test test junk/.test(html));
    assert(!/privateKey|serializedTransaction/.test(html)); return { pageErrors: 0, externalRequests: 0, fixtureWalletOnly: true };
  });
} catch (error) {
  report.failure = error.message; process.exitCode = 1;
} finally {
  try {
    const journals = await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('agentbounty:creation:v1:')).map((key) => JSON.parse(localStorage.getItem(key))));
    await writeFile(resolve(out, 'creation-journals.json'), JSON.stringify(journals, null, 2) + '\n');
    const own = journals.find((journal) => journal.client.toLowerCase() === config.roles.client.toLowerCase());
    if (!createdJobId) createdJobId = own?.jobId;
    report.creationJournalPath = resolve(out, 'creation-journals.json');
    report.transactionHashes = [...sendHashes];
  } catch { /* Browser crashes are retained as failed checks; no replacement journal is invented. */ }
  report.finishedAt = new Date().toISOString(); report.jobId = createdJobId; report.runId = runId;
  report.summary = { passed: report.checks.filter((item) => item.status === 'PASS').length,
    failed: report.checks.filter((item) => item.status === 'FAIL').length, notRun: report.checks.filter((item) => item.status === 'NOT_RUN').length };
  await writeFile(resolve(out, 'browser-report.json'), JSON.stringify(report, null, 2) + '\n');
  await context.close(); await browser.close(); console.log(JSON.stringify({ evidenceDir: out, summary: report.summary }));
}
