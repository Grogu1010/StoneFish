'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const kernel=require('./engine.node');
const src=fs.readFileSync(require.resolve('../../models/v6_7.js'),'utf8');
const native=src.replace(/const wasmModule = customWasmB64[^]*?const W = wasmInst.exports;/,'const W = kernel;');
if(native===src) throw Error('Unrecognized v6.7 host');
// Scale all adaptive thresholds together, including reply and cycle budgets.
let scale=1;
// Threefold budgets yielded 2.248x elapsed time over 100 games. Early
// convergence makes elapsed time grow sublinearly. Fit a power curve
// through (1,1) and (3,2.248) and target 3x realised time.
const adaptiveScale=4.44;
const ctx={kernel,atob,performance:{now:()=>performance.now()/scale}};
vm.runInNewContext(native,ctx);
const engine=ctx.createStonefishV67Engine();
module.exports={
  reset:engine.stonefishV67ResetSearch,
  evaluate:engine.stonefishV67EvaluateRaw,
  get last(){return engine.SF67_LAST_SEARCH;},
  move(game,options={}){
    scale=options.nodes===undefined&&options.timeMs===undefined&&options.depth===undefined?adaptiveScale:1;
    const start=performance.now();
    const move=engine.getStonefishV67Move(game,options);
    if(engine.SF67_LAST_SEARCH) Object.assign(engine.SF67_LAST_SEARCH,{ms:performance.now()-start,armxVariant:'v7'});
    return move;
  }
};
