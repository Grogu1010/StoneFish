'use strict';
const fs=require('node:fs'),vm=require('node:vm'),kernel=require('./engine.node');
const src=fs.readFileSync(require.resolve('../../models/dev/v7.js'),'utf8');
const native=src.replace(/const wasmModule = customWasmB64[^]*?const W = wasmInst.exports;/,'const W = kernel;');
if(native===src)throw Error('Unrecognized host');
function create(config){
  const ctx={kernel,atob,performance,StonefishV7Kernel:'native'};
  vm.runInNewContext(config?native.replace(/const cfg=.*?;/,'const cfg='+JSON.stringify(config)+';'):native,ctx);
  const engine=ctx.createStonefishV7Engine();
  return {reset:engine.stonefishV7ResetSearch,evaluate:engine.stonefishV7EvaluateRaw,
    get last(){return engine.SF7_LAST_SEARCH;},move:engine.getStonefishV7Move};
}
module.exports=create();module.exports.create=create;
