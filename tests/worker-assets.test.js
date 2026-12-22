'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {manifest,buildWorkerBundle}=require('../worker-assets.cjs');
function boot(code,name){
  const messages=[];
  const context=vm.createContext({console,performance,atob,btoa,TextEncoder,TextDecoder,setTimeout,clearTimeout,
    location:{search:'?v=smoke'},postMessage:m=>messages.push(m),
    importScripts(){throw new Error('Bundled workers must never make nested network requests');}});
  context.self=context;
  new vm.Script(code,{filename:name}).runInContext(context);
  assert.equal(typeof context.onmessage,'function');
  return {context,messages};
}
test('all classic worker dependencies execute as one payload without network imports',async()=>{
  for(const name of Object.keys(manifest)){
    const {context}=boot(buildWorkerBundle(name),name);
    if(name==='test-worker.js'){
      assert.equal(vm.runInContext('Object.keys(workerModels).length',context),21);
      assert.equal(vm.runInContext('Object.keys(workerModels).filter(k=>k.startsWith("v67")).join(",")',context),'v67');
      assert.equal(vm.runInContext('Object.values(workerModels).every(f=>typeof f==="function")',context),true);
      assert.equal(vm.runInContext('typeof getStonefishV63Move',context),'function');
      assert.equal(vm.runInContext('typeof getStonefishV64Move',context),'function');
      assert.equal(vm.runInContext('typeof getStonefishV66Move',context),'function');
      assert.equal(vm.runInContext('typeof getStonefishV67Move',context),'function');
      assert.equal(vm.runInContext('typeof StonefishDevCloseProof.getStonefishV65Move',context),'function');
      assert.equal(vm.runInContext('typeof StonefishDevPackedV4.getStonefishV65Move',context),'function');
      for (const model of ['v65','v66','v67','v7','devcloseproof','devpackedv4']) {
        const valid=vm.runInContext(`(()=>{const g=new Chess(),fen=g.fen(),m=workerModels[${JSON.stringify(model)}](g,{nodes:4096});return g.fen()===fen&&!!g.move(m)})()`,context);
        assert.equal(valid,true,model);
      }
      const result=await vm.runInContext('playTestGame("v1","v2",12,0)',context);
      assert.ok(['white','black','draw'].includes(result.outcome));
    }else if(name==='coach-worker.js'){
      assert.equal(vm.runInContext('typeof getStonefishV66Move',context),'function');
      assert.equal(vm.runInContext('typeof stonefishV66EvaluateRaw',context),'function');
    }else{
      assert.equal(vm.runInContext('typeof getStonefishV63Move',context),'function');
      assert.equal(vm.runInContext('typeof getStonefishV62ZeroMove',context),'function');
      assert.equal(vm.runInContext('typeof getStonefishV64Move',context),'function');
    }
  }
});
test('HTTP worker endpoints serve JavaScript bundles even with cache-busting query',async()=>{
  const port=18341;
  const server=spawn(process.execPath,['server.js'],{cwd:require('node:path').resolve(__dirname,'..'),env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','pipe']});
  try{
    let started=false;
    for(let i=0;i<100;i++){
      try{const r=await fetch('http://127.0.0.1:'+port+'/');if(r.ok){started=true;break;}}catch{}
      await new Promise(r=>setTimeout(r,50));
    }
    assert.ok(started,'HTTP server did not start');
    for(const name of Object.keys(manifest)){
      const r=await fetch('http://127.0.0.1:'+port+'/'+name+'?v=smoke');
      assert.equal(r.status,200);
      assert.match(r.headers.get('content-type'),/javascript/);
      assert.equal(r.headers.get('cache-control'),'no-store');
      const code=await r.text();assert.equal(code,buildWorkerBundle(name));
      boot(code,name);
    }
    for(const asset of ['models/v5_5.js','models/v6.js','models/v6_1.js','ARMX/ARMX-preview.js','ARMX/ARMX.js','ARMX/ARMX_1_5.js','ARMX/ARMX_1_1.js']){
      const r=await fetch('http://127.0.0.1:'+port+'/'+asset);assert.equal(r.status,200);assert.match(r.headers.get('content-type'),/javascript/);await r.text();
    }
  }finally{if(server.exitCode===null){server.kill();await once(server,'exit');}}
});
