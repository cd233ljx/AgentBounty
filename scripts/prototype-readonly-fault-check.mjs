import { homedir } from 'node:os';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');
const web = 'http://127.0.0.1:3000';
const jobId = process.env.PROTOTYPE_FAULT_JOB_ID ?? '36';
const expectedStatus = process.env.PROTOTYPE_EXPECT_JOB_STATUS ?? 'Funded';
assert(/^\d+$/.test(jobId)); assert(['Funded', 'Completed'].includes(expectedStatus));
const out = resolve(root, 'evidence/m4-20261011-prototype/browser', new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(resolve(out, 'screenshots'), { recursive: true });
const report = { mode: 'read-only-existing-fault', jobId, expectedStatus, startedAt: new Date().toISOString(), checks: [], screenshots: [], pageErrors: [] };
async function get(path) {
  const response = await fetch(web + '/api/prototype' + path);
  assert.equal(response.status, 200); return response.json();
}
const config = await get('/config');
const details = await get('/relay/jobs/' + jobId);
assert.equal(details.job.status, expectedStatus);
const original = details.runs.at(-1); assert(original); assert.equal(original.stage, 'Fault');
const run = await get('/runs/' + original.runId);
assert.equal(run.status, 'FAIL'); assert.equal(run.workerActive, false); assert.equal(run.scope.jobId, jobId);
assert.equal(run.settlement, null);
const evidence = await get('/evidence/jobs/' + jobId);
assert.equal(evidence.verified, false); assert.equal(evidence.settlement, null); assert.equal(evidence.balances.attribution, null);
report.api = { jobStatus: details.job.status, runId: run.runId, status: run.status, stage: run.stage,
  mode: run.mode, modelCalls: run.modelCalls, workerActive: run.workerActive, verified: run.verified,
  settlement: evidence.settlement, attribution: evidence.balances.attribution, missing: evidence.missing };
report.checks.push({ name: 'actual original Fault has no verified settlement or attribution', status: 'PASS' });
const { chromium } = await import(pathToFileURL(resolve(root, '.runtime/prototype-browser/node_modules/playwright-core/index.mjs')).href);
const browser = await chromium.launch({ executablePath: `${homedir()}/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell`,
  headless: true, args: ['--no-sandbox', '--disable-gpu', '--disable-background-networking', '--no-proxy-server'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1150 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
await context.addInitScript(({ account }) => {
  Object.defineProperty(window, 'ethereum', { value: { isAgentBountyTestWallet: true,
    request: async ({ method }) => {
      if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [account];
      if (method === 'eth_chainId') return '0x7a69';
      throw new Error('This read-only fixture forbids signing and transactions: ' + method);
    }, on() {}, removeListener() {} } });
}, { account: config.roles.provider });
await context.route('**/*', (route) => {
  const url = new URL(route.request().url());
  if (['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) && url.hostname !== '127.0.0.1') return route.abort();
  return route.continue();
});
const page = await context.newPage();
page.on('pageerror', (error) => report.pageErrors.push(error.message));
async function capture(name) {
  const path = resolve(out, 'screenshots', name + '.png');
  await page.evaluate(() => document.fonts.ready); await page.screenshot({ path, animations: 'disabled' });
  report.screenshots.push({ name, path, url: page.url(), at: new Date().toISOString(), viewport: page.viewportSize(),
    jobId, runId: run.runId, fixture: 'public Provider read-only test wallet; no signatures or transactions' });
}
try {
  await page.goto(web + '/runs/' + run.runId, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('resume-run').waitFor();
  assert.equal(await page.getByTestId('run-status').textContent(), '执行暂停');
  assert.equal(await page.getByTestId('start-run').count(), 0);
  assert.equal(await page.getByTestId('resume-run').isEnabled(), true);
  assert.equal(await page.getByTestId('resume-run').textContent(), expectedStatus === 'Completed' ? '复核原运行' : '核对原交易并恢复执行');
  await capture('fault-original-run-' + expectedStatus.toLowerCase());
  report.checks.push({ name: 'original run remains Fault; only same-run recovery is offered', status: 'PASS' });
  if (process.env.PROTOTYPE_CHECK_DETAIL_CONTROLS === '1') {
    await page.goto(web + '/jobs/' + jobId, { waitUntil: 'domcontentloaded' });
    await page.getByTestId('resume-run').waitFor();
    assert.equal(await page.getByTestId('start-run').count(), 0);
    assert.equal(await page.getByTestId('resume-run').isEnabled(), true);
    assert.equal(await page.getByTestId('resume-run').textContent(), expectedStatus === 'Completed' ? '复核原运行' : '核对原交易并恢复执行');
    await capture('fault-task-detail-' + expectedStatus.toLowerCase());
    report.checks.push({ name: 'task details reuse actual inactive control state and never expose new start', status: 'PASS' });
  }
  await page.goto(web + '/evidence/jobs/' + jobId, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('attribution-unavailable').waitFor();
  assert.equal(await page.getByTestId('balance-deltas').count(), 0);
  assert.equal(await page.getByText('✓ 链上结算与报告绑定已核对', { exact: true }).count(), 0);
  assert(await page.locator('.prototype-evidence-heading [data-status]').getAttribute('data-status') === expectedStatus);
  await capture('fault-unverified-evidence-' + expectedStatus.toLowerCase());
  report.checks.push({ name: 'evidence does not infer a successful report or earnings from chain state', status: 'PASS' });
  assert.equal(report.pageErrors.length, 0); report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL'; report.failure = error.message; process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  await writeFile(resolve(out, 'fault-browser-report.json'), JSON.stringify(report, null, 2) + '\n');
  await browser.close(); console.log(JSON.stringify({ evidenceDir: out, status: report.status, checks: report.checks.length }));
}
