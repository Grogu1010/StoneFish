'use strict';
const fs=require('node:fs'),vm=require('node:vm'),kernel=require('./engine.node');
const src=fs.readFileSync(require.resolve('../../models/dev/v7.js'),'utf8');
const native=src.replace(/const wasmModule = customWasmB64[^]*?const W = wasmInst.exports;/,'const W = kernel;');
if(native===src)throw Error('Unrecognized host');
function create(config){
  const traceDepth=(...args)=>{
    const nodes=()=> (kernel.getNodeCount()>>>0)+(kernel.getNodeHigh?.()>>>0)*4294967296;
    console.log('DEPTH_START',__dirname,args[0],'nodes',nodes());
    const result=kernel.searchDepth(...args);
    console.log('DEPTH_END',__dirname,args[0],'nodes',nodes(),'status',result);
    return result;
  };
  const ctx={kernel,atob,performance,StonefishV7Kernel:'native',traceDepth};
  const source=process.env.PLAN_TRACE==='1'?native.replaceAll('W.searchDepth(','traceDepth('):native;
  vm.runInNewContext(config?source.replace(/const cfg=.*?;/,'const cfg='+JSON.stringify(config)+';'):source,ctx);
  const engine=ctx.createStonefishV7Engine();
  return {reset:engine.stonefishV7ResetSearch,evaluate:engine.stonefishV7EvaluateRaw,
    get last(){return engine.SF7_LAST_SEARCH;},move:engine.getStonefishV7Move};
}
module.exports=create();module.exports.create=create;
