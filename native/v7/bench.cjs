'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const v7=require('./index.cjs');
const {buildWorkerBundle}=require('../../worker-assets.cjs');
const ctx=vm.createContext({performance,console,atob});
ctx.self=ctx;
vm.runInContext(buildWorkerBundle('test-worker.js'),ctx);
const Chess=vm.runInContext('Chess',ctx);
const models=vm.runInContext('workerModels',ctx);
models.v7=v7.move;
function position(id){
  const g=new Chess();
  ctx.applyVariedOpening(g,id);
  return g;
}
function verify(){
  const old=ctx.createStonefishV67Engine();
  const rows=[];
  for(let id=800;id<816;id++){
    const g=position(id);
    const test=which=>{
      const native=which==='v7';
      if(native)v7.reset();else old.stonefishV67ResetSearch();
      const options={nodes:300000};
      const start=performance.now();
      const m=native?v7.move(g,options):old.getStonefishV67Move(g,options);
      const ms=performance.now()-start;
      const {score,depth,nodes}=native?v7.last:old.SF67_LAST_SEARCH;
      return {ms,info:[m.from,m.to,m.promotion,score,depth,nodes]};
    };
    const [a,b]=id%2?[test('v7'),test('v67')]:[test('v67'),test('v7')];
    assert.deepEqual(a.info,b.info);
    assert(a.info[5]>0);
    const result={id,v7:id%2?a.ms:b.ms,v67:id%2?b.ms:a.ms,info:a.info};
    console.log(JSON.stringify(result));
    if(id>=804)rows.push(result);
  }
  const total=k=>rows.reduce((s,r)=>s+r[k],0);
  console.log('Fixed work',JSON.stringify({speed:total('v67')/total('v7'),ms7:total('v7'),ms67:total('v67')}));
}
if(process.argv[2]==='verify')verify();
