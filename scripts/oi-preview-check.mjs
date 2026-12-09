import { homedir } from 'node:os';
import {chromium} from '../.runtime/prototype-browser/node_modules/playwright-core/index.mjs';
import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const b=await chromium.launch({executablePath:`${homedir()}/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell`,headless:true,args:['--no-sandbox']});
const p=await b.newPage({viewport:{width:1440,height:1000}});const errors=[];p.on('pageerror',e=>errors.push(e.message));
try{
 for(const [path,name] of [['/create','create-compact'],['/jobs/62','completed-compact']]){
  await p.goto('http://127.0.0.1:3000'+path);await p.getByRole('heading',{name:path==='/create'?'题目':'代码',exact:true}).waitFor();
  if(path==='/create')await p.getByLabel('标题',{exact:true}).waitFor();
  else { await p.locator('.task-result').filter({hasText:'隐藏测试'}).getByText('通过',{exact:true}).waitFor(); assert.equal(await p.getByTestId('oi-candidate').count(),0); }
  await p.screenshot({path:`evidence/oi-20261020/${name}.png`,fullPage:true});
 }
 await p.setViewportSize({width:390,height:844});await p.goto('http://127.0.0.1:3000/create');await p.getByLabel('标题',{exact:true}).waitFor();
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
 await p.screenshot({path:'evidence/oi-20261020/create-mobile.png',fullPage:true});assert.deepEqual(errors,[]);
 await writeFile('evidence/oi-20261020/preview.json',JSON.stringify({ok:true,errors,checks:['Concise creation form','Completed custom verdict','Mobile no horizontal overflow']},null,2));
}finally{await b.close();}
