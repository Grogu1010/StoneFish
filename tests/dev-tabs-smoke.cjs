'use strict';
const assert=require('node:assert/strict'),{spawn}=require('node:child_process'),{chromium}=require('playwright');
(async()=>{const server=spawn(process.execPath,['server.js'],{env:{...process.env,PORT:'18342'},stdio:'inherit'});let browser;
try{
 const url='http://127.0.0.1:18342';let ready=false;for(let i=0;i<100;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{}await new Promise(r=>setTimeout(r,100));}assert.ok(ready);
 browser=await chromium.launch({headless:true});const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 for(const [name,file] of [['Home','index.html'],['Blog','blog.html'],['Settings','settings.html'],['Dev','dev.html']]){
  await page.goto(url+'/'+file);assert.deepEqual(await page.locator('.nav-links a').allTextContents(),['Home','Blog','Settings','Dev']);assert.equal(await page.locator('.nav-links a[aria-current=page]').textContent(),name);
  if(name==='Home'){assert.equal(await page.locator('#model-select').inputValue(),'v64');assert.equal(await page.locator('#model-select option[value=v65]').count(),0);assert.equal(await page.locator('#run-test').count(),0);assert.equal(await page.locator('#board button').count(),64);}
  if(name==='Settings'){assert.equal(await page.locator('.settings-standalone').count(),1);assert.equal(await page.locator('#board').count(),0);}
  if(name==='Dev'){assert.equal(await page.locator('#model-select').inputValue(),'v65');assert.equal(await page.locator('#board button').count(),64);for(const id of ['v65','devcloseproof','devpackedv4']){await page.locator('#model-select').selectOption(id);assert.equal(await page.locator('#model-select').inputValue(),id);}
   await page.locator('#test-models input:checked').uncheck().catch(async()=>{for(const box of await page.locator('#test-models input:checked').all())await box.uncheck();});
   for(const id of ['v1','v2'])await page.locator('#test-models input[value='+id+']').check();
   await page.locator('#test-count').fill('2');await page.locator('#run-test').click();await page.locator('#test-results').getByText('Final — 2 / 2 total games').waitFor({timeout:120000});
  }
 }
 assert.deepEqual(errors,[]);console.log('Four-page navigation, Dev model selections and live worker round robin passed.');
}finally{if(browser)await browser.close();server.kill();}})().catch(e=>{console.error(e);process.exitCode=1;});
