import { homedir } from 'node:os';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Read-only native element captures. Restore only an archived, fully confirmed
// browser journal; verify every original transaction against the actual chain.
// No signatures, model calls, or transactions are supported by this fixture.
const root = resolve(import.meta.dirname, '..');
const web = 'http://127.0.0.1:3000';
const rpc = 'http://127.0.0.1:8545';
const journalSource = 'evidence/m4-20261011-prototype/browser/2026-10-11T09-39-30-439Z/creation-journals.json';
const out = resolve(root, 'evidence/m4-20261011-prototype/browser', new Date().toISOString().replace(/[:.]/g, '-'));
await mkdir(resolve(out, 'screenshots'), { recursive: true });
const report = { schemaVersion: 'agentbounty.prototype.screenshot-regions.v1', mode: 'read-only-native-elements',
  journalSource, startedAt: new Date().toISOString(), screenshots: [], receipts: [], errors: [] };
async function get(path) {
  const response = await fetch(web + '/api/prototype' + path);
  assert.equal(response.status, 200); return response.json();
}
async function chainRead(method, params) {
  const response = await fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
  const result = await response.json(); assert(!result.error, JSON.stringify(result.error)); return result.result;
}
const config = await get('/config');
const journal = JSON.parse(await readFile(resolve(root, journalSource), 'utf8')).find((item) => item.jobId === '19');
assert(journal); assert.equal(journal.environmentId, config.deployment.environmentId);
assert.equal(journal.client.toLowerCase(), config.roles.client.toLowerCase());
assert.equal(await chainRead('eth_chainId', []), '0x7a69');
for (const step of journal.steps) {
  assert.equal(step.status, 'confirmed');
  const receipt = await chainRead('eth_getTransactionReceipt', [step.hash]);
  assert.equal(receipt.status, '0x1'); assert.equal(BigInt(receipt.blockNumber).toString(), step.blockNumber);
  report.receipts.push({ step: step.name, hash: step.hash, blockNumber: step.blockNumber });
}
const { chromium } = await import(pathToFileURL(resolve(root, '.runtime/prototype-browser/node_modules/playwright-core/index.mjs')).href);
const browser = await chromium.launch({ executablePath: `${homedir()}/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell`,
  headless: true, args: ['--no-sandbox', '--disable-gpu', '--disable-background-networking', '--no-proxy-server'] });
const context = await browser.newContext({ viewport: { width: 1150, height: 1400 }, deviceScaleFactor: 1, locale: 'zh-CN', timezoneId: 'Asia/Shanghai' });
await context.addInitScript(({ account, journal, storageKey }) => {
  Object.defineProperty(window, 'ethereum', { value: { isAgentBountyTestWallet: true,
    request: async ({ method }) => {
      if (method === 'eth_accounts' || method === 'eth_requestAccounts') return [account];
      if (method === 'eth_chainId') return '0x7a69';
      throw new Error('Read-only screenshot fixture: unsupported method ' + method);
    }, on() {}, removeListener() {} }, configurable: false });
  if (window.location.origin === 'http://127.0.0.1:3000') localStorage.setItem(storageKey, JSON.stringify(journal));
}, { account: config.roles.client, journal,
  storageKey: `agentbounty:creation:v1:${config.deployment.environmentId}:${config.deployment.escrowAddress.toLowerCase()}:${config.roles.client.toLowerCase()}` });
await context.route('**/*', (route) => {
  const url = new URL(route.request().url());
  if (['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol) && url.hostname !== '127.0.0.1') return route.abort('blockedbyclient');
  return route.continue();
});
const page = await context.newPage();
page.on('pageerror', (error) => report.errors.push(error.message));
async function open(path, testId) {
  await page.goto(web + path, { waitUntil: 'domcontentloaded' });
  await page.getByTestId(testId).waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForFunction(() => !document.body.textContent.includes('正在读取本地链上数据'));
  await page.evaluate(() => document.fonts.ready);
}
async function capture(name, locator, scope) {
  await locator.waitFor({ state: 'visible' });
  const bounds = await locator.boundingBox();
  const path = resolve(out, 'screenshots', name + '.png');
  await locator.screenshot({ path, animations: 'disabled' });
  report.screenshots.push({ name, path, url: page.url(), at: new Date().toISOString(), viewport: page.viewportSize(),
    nativeElementBounds: bounds, environmentId: config.deployment.environmentId, scope,
    fixture: 'public development account read-only EIP1193 fixture; archived confirmed journal restored' });
}
try {
  await open('/create', 'prototype-create');
  await page.getByTestId('open-created-job').waitFor();
  await capture('region-create-confirmed-receipts', page.getByTestId('creation-receipts'), { jobId: '19', sourceJournal: journalSource });
  await open('/jobs/19', 'prototype-job');
  await page.getByRole('tab', { name: '候选代码' }).click();
  await capture('region-job-candidate-source', page.locator('.detail-columns > .prototype-panel').first(), { jobId: '19', mode: 'scripted' });
  const details = await get('/relay/jobs/44');
  const run = details.runs.at(-1);
  assert.equal(run.mode, 'live'); assert.equal(run.status, 'PASS');
  await open('/runs/' + run.runId, 'prototype-run');
  await page.getByRole('heading', { name: '执行控制', exact: true }).waitFor();
  await page.getByTestId('run-events').waitFor();
  await capture('region-live-run-events', page.locator('.detail-columns > .prototype-panel').first(), { jobId: '44', runId: run.runId, mode: run.mode, modelCalls: run.modelCalls });
  await open('/evidence/jobs/19', 'prototype-evidence');
  const evidence = await get('/evidence/jobs/19');
  assert.equal(evidence.verified, true); assert.equal(evidence.balances.attribution?.verified, true);
  report.fundAttribution = evidence.balances.attribution;
  await page.getByTestId('balance-deltas').waitFor();
  await capture('region-independent-report', page.locator('.prototype-columns > .prototype-panel').first(), { jobId: '19', mode: 'scripted', verified: true });
  await capture('region-actual-balances', page.locator('.prototype-columns > .prototype-panel').nth(1), { jobId: '19', mode: 'scripted', verified: true,
    jobAttributedDelta: evidence.balances.jobAttributedDelta, windowContainsOtherActivity: evidence.balances.windowContainsOtherActivity });
  await page.locator('.prototype-balance-window summary').click();
  await capture('region-attribution-and-account-window', page.locator('.prototype-columns > .prototype-panel').nth(1), { jobId: '19', mode: 'scripted', verified: true,
    jobAttributedDelta: evidence.balances.jobAttributedDelta, windowDelta: evidence.balances.windowDelta,
    otherActivityDelta: evidence.balances.otherActivityDelta });
  assert.equal(report.errors.length, 0, JSON.stringify(report.errors));
  report.status = 'PASS';
} catch (error) {
  report.status = 'FAIL'; report.failure = error.message; process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  await writeFile(resolve(out, 'region-report.json'), JSON.stringify(report, null, 2) + '\n');
  await browser.close();
  console.log(JSON.stringify({ evidenceDir: out, status: report.status, images: report.screenshots.length }));
}
