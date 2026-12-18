'use strict';
const fs=require('node:fs'),{execFileSync:run}=require('node:child_process');
run(process.execPath,['benchmarks/buildBN.cjs','select'],{stdio:'inherit'});
const base=fs.readFileSync('v6_7.js','utf8').replace('const pace=0.43*riskFactor;','const pace=0.38*riskFactor;');
const token=base.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
fs.writeFileSync('original.wasm',Buffer.from(token,'base64'));
run('wasm2wat',['original.wasm','-o','original.wat']);
let wat=require('./structure16.cjs')(fs.readFileSync('original.wat','utf8'));
// Reuse the pawn-supported ordering experiment from the field.
require('./field/order.cjs')((name,desc,kind,make)=>{if(name==='Resupply')wat=make(wat)});
fs.writeFileSync('strategy.wat',wat);
run('wat2wasm',['strategy.wat','-o','strategy.wasm'],{stdio:'inherit'});
const binary=fs.readFileSync('strategy.wasm');
if(!WebAssembly.validate(binary))throw Error('Invalid native strategy');
let code=base.replace(token,binary.toString('base64'));
function change(a,b){if(code.split(a).length!==2)throw Error(a);code=code.replace(a,b)}
change('const ultraPlan = scope.ARMX_1_5_ULTRA && typeof scope.ARMX_1_5_ULTRA',`const ultraPlan = scope.ARMX_1_6?.plan ?
        scope.ARMX_1_6.plan(game,{phase,pieces},staticScore) :
        scope.ARMX_1_5_ULTRA && typeof scope.ARMX_1_5_ULTRA`);
change('W.orderRootMoves(phase);',`W.orderRootMoves(phase);
      const strategyChanges=natural && ultraPlan?.version==='1.6' ?
        scope.ARMX_1_6.order(game,ultraPlan,memI32,rootMoveBase,M_ROOT_SCORE_BUF>>>2,rootLen) : 0;`);
change('startingDepth, recovery, refutation, runner,',`startingDepth, recovery, refutation, runner,
        armxVersion:ultraPlan?.version, tradeSquare:ultraPlan?.trade, keepSquare:ultraPlan?.keep,
        pawnColour:ultraPlan?.chain, strategyChanges,`);
code=code.replaceAll('ultra-v67-bn-select','armx16-v67-diagonal').replace('BN Verify select','Diagonal ARMX 1.6');
fs.writeFileSync('control16.js',code);
fs.writeFileSync('v6_7.js',fs.readFileSync('ARMX/ARMX_1_6.js','utf8')+'\n'+code);
