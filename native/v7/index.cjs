'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const kernel=require('./engine.node');
const src=fs.readFileSync(require.resolve('../../models/v6_7.js'),'utf8');
const native=src.replace(/const wasmModule = customWasmB64[^]*?const W = wasmInst.exports;/,'const W = kernel;');
if(native===src) throw Error('Unrecognized v6.7 host');
const ctx={kernel,atob,performance};
vm.runInNewContext(native,ctx);
const engine=ctx.createStonefishV67Engine({confidenceMode:true});
module.exports={
  reset:engine.stonefishV67ResetSearch,
  evaluate:engine.stonefishV67EvaluateRaw,
  get last(){return engine.SF67_LAST_SEARCH;},
  move(game,options={}){
    const start=performance.now();
    const move=engine.getStonefishV67Move(game,options);
    if(engine.SF67_LAST_SEARCH) Object.assign(engine.SF67_LAST_SEARCH,{ms:performance.now()-start,armxVariant:'v7'});
    return move;
  }
};
