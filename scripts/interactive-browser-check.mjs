import { homedir } from 'node:os';
import { chromium } from '../.runtime/prototype-browser/node_modules/playwright-core/index.mjs';
import assert from 'node:assert/strict';
import { readFile,writeFile } from 'node:fs/promises';
const result=JSON.parse(await readFile('evidence/interactive-20261019/integration-final.log','utf8'));
const browser=await chromium.launch({executablePath:`${homedir()}/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell`,headless:true,args:['--no-sandbox','--no-proxy-server']});
try {
 const page=await browser.newPage({viewport:{width:1440,height:1000}}); const errors=[];page.on('pageerror',e=>errors.push(e.message));
 for(const path of ['/jobs/'+result.jobId,'/runs/'+result.runId,'/evidence/jobs/'+result.jobId]) {
  await page.goto('http://127.0.0.1:3002'+path);
  await page.getByText('交互式交付',{exact:false}).first().waitFor();
  if(path.startsWith('/runs/')) await page.getByText('未知 次',{exact:true}).waitFor();
 }
 await page.screenshot({path:'evidence/interactive-20261019/evidence-page.png',fullPage:true});
 assert.deepEqual(errors,[]);
 await writeFile('evidence/interactive-20261019/browser.json',JSON.stringify({ok:true,jobId:result.jobId,checks:['task mode','run usage unknown','evidence page'],errors},null,2));
} finally {await browser.close();}
