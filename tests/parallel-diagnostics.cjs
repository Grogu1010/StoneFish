const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const fs=require('node:fs');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const page=await browser.newPage();
  page.on('dialog',d=>d.accept());
  page.on('pageerror',e=>console.error(e));
  const open=()=>page.goto('http://127.0.0.1:8391/dev.html');
  await open();
  const field=id=>page.locator('#diag-'+id);
  for(const [id,v] of Object.entries({a:'v66',b:'v66',workers:'16',count:'100'}))assert.equal(await field(id).inputValue(),v);
  assert.equal(await field('nodes').count(),0);
  await field('count').fill('17');
  await field('cap').fill('13');
  await field('run').click();
  async function done(){
   await page.waitForFunction(()=>!document.getElementById('diag-run').disabled,null,{timeout:240000});
   const status=await field('status').innerText();
   console.log(status);
   assert.doesNotMatch(status,/Error/);
  }
  await done();
  const download=page.waitForEvent('download');
  await field('json').click();
  const {games,config}=JSON.parse(fs.readFileSync(await (await download).path(),'utf8'));
  assert.equal(config.workers,16);
  assert.equal(games.length,17);
  for(const [i,g] of games.entries()){
   assert.equal(g.jobId,i+1);
   assert.equal(g.openingIndex,i);
   assert.equal(g.moves.length,3);
   assert.equal(g.result,'*');
   assert.equal(g.moves[2].loss,null);
   for(const [j,m] of g.moves.entries()){
    assert.equal(m.model,'v66');
    assert.equal(m.reviewBefore.score,m.playerWhiteScore);
    assert.equal(m.reviewAfter.score,g.moves[j+1]?.playerWhiteScore??null);
    assert.equal(m.search.nodeLimit,undefined);
   }
  }
  await field('preview').click();
  assert.ok((await field('report').inputValue()).includes('=== GAME 17 '));
  console.log('Real parallel self-play and export passed');
  await page.addInitScript(()=>{
   const Native=Worker;
   window.jobs=[];
   window.Worker=class{
    constructor(url){if(!url.includes('diagnostic-worker'))return new Native(url)}
    postMessage(job){jobs.push({job,worker:this})}
    terminate(){this.stopped=true}
   };
   window.complete=id=>{
    const {job,worker}=jobs[id-1];
    worker.onmessage({data:{jobId:id,result:{jobId:id,white:job.whiteModelKey,black:job.blackModelKey,opening:[],moves:[],result:'*'}}});
   };
  });
  await open();
  await field('b').selectOption('v65');
  await field('run').click();
  const jobs=await page.evaluate(()=>window.jobs.map(x=>x.job));
  assert.equal(jobs.length,16);
  assert.equal(jobs[0].whiteModelKey,jobs[1].blackModelKey);
  assert.equal(jobs[0].openingIndex,jobs[1].openingIndex);
  await page.evaluate(()=>complete(10));
  await field('cancel').click();
  await done();
  assert.ok(await page.evaluate(()=>jobs.every(x=>x.worker.stopped)));
  await field('range-start').fill('10');
  await field('range-end').fill('10');
  await field('preview').click();
  assert.match(await field('report').inputValue(),/=== GAME 10 /);
  await page.evaluate(()=>{window.jobs=[]});
  await field('run').click();
  await field('stop').click();
  await page.evaluate(()=>{for(let i=16;i>=1;i--)complete(i)});
  await done();
  assert.equal(await page.evaluate(()=>jobs.length),16);
  assert.equal(await field('progress').getAttribute('value'),'16');
  console.log('Paired scheduling, cancellation, ranges and graceful stop passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
