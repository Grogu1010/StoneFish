'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const {performance} = require('node:perf_hooks');
const {execFileSync} = require('node:child_process');
const marker = /\/\* __WASM_B64_START__ \*\/ '([^']*)'/;
const file = 'models/v6_3.js';
const original = fs.readFileSync(file,'utf8');
const baseline = Buffer.from(original.match(marker)[1],'base64');
const prefix = ['StonefishChess.js','models/v6_2.js','models/v6_2_zero.js'].map(p=>fs.readFileSync(p,'utf8'));
function runtime(binary) {
  const ctx = vm.createContext({console,performance,Buffer,atob,TextEncoder,TextDecoder});
  for (const source of prefix) vm.runInContext(source,ctx);
  vm.runInContext('globalThis.Chess = Chess;',ctx);
  vm.runInContext(original.replace(marker,(_,old)=>"/* __WASM_B64_START__ */ '"+binary.toString('base64')+"'"),ctx);
  return ctx;
}
const fens = [
'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1',
'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
'8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',
'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
'8/2P2pk1/6p1/3R4/8/4K3/5PP1/8 w - - 0 1',
'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq - 3 3',
'4k3/8/8/3Pp3/8/8/8/4K3 w - e6 0 1'
];
const base = runtime(baseline);
let seed=381729;
for(let g=0;g<5;g++){
  const game=new base.Chess();
  for(let ply=0;ply<40;ply++){
    const moves=game.fastMoves();
    if(!moves.length||game.game_over())break;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    game.fastApply(moves[seed%moves.length]);
    if(ply===7||ply===15||ply===23||ply===31||ply===39)fens.push(game.fen());
  }
}
function run(ctx,fen,nodes,depth=16){
  const game=new ctx.Chess(fen);
  const start=performance.now();
  const move=ctx.getStonefishV63Move(game,{nodes,depth});
  const elapsed=performance.now()-start;
  const s=ctx.SF63_LAST_SEARCH;
  return {elapsed,signature:JSON.stringify([move?.from,move?.to,move?.promotion,s?.depth,s?.nodes,s?.score,s?.scoreFloor]),nodes:s?.nodes||0};
}
const candidates=[];
const rawPath='/tmp/stonefish-raw.wasm';
fs.writeFileSync('/tmp/stonefish-base.wasm',baseline);
try{fs.writeFileSync(rawPath,require('./build_v6_1_armx15_wasm.cjs').buildArmx15WasmBytes(true));}catch(e){console.log('RAW BUILD FAILED',e.message);}
const opt=process.argv[2];
for(const [source,path] of [['released','/tmp/stonefish-base.wasm'],['current-source',rawPath]]){
  if(!fs.existsSync(path))continue;
  for(const flags of [['-O2'],['-O3'],['-O4'],['-O3','--inlining-optimizing'],['-O3','--flatten']]){
    const name=source+' '+flags.join(' ');
    try{
      execFileSync(opt,['--enable-simd','--enable-bulk-memory',...flags,path,'-o','/tmp/stonefish-candidate.wasm'],{stdio:'pipe'});
      const binary=fs.readFileSync('/tmp/stonefish-candidate.wasm');
      if(!WebAssembly.validate(binary))throw Error('invalid wasm');
      if(binary.equals(baseline))continue;
      candidates.push({name,binary});
    }catch(e){console.log('SKIP',name,e.message);}
  }
}
let best=null;
for(const candidate of candidates){
  try{
    const ctx=runtime(candidate.binary);
    // Warm both instances; fixed-work resets mutable search state.
    for(const fen of fens.slice(0,3)){run(base,fen,65536);run(ctx,fen,65536);}
    let bt=0,ct=0,count=0,matched=true;
    for(const fen of fens){
      const a=run(base,fen,1048576,7),b=run(ctx,fen,1048576,7);
      if(a.signature!==b.signature){console.log('FIXED DEPTH MISMATCH',candidate.name,fen,a.signature,b.signature);matched=false;break;}
    }
    if(!matched)continue;
    for(let round=0;round<2&&matched;round++){
      const budget=round===0?65536:196608;
      for(let i=0;i<fens.length;i++){
        let a,b;
        if((i+round)%2){b=run(ctx,fens[i],budget);a=run(base,fens[i],budget);}
        else{a=run(base,fens[i],budget);b=run(ctx,fens[i],budget);}
        if(a.signature!==b.signature){console.log('MISMATCH',candidate.name,fens[i],a.signature,b.signature);matched=false;break;}
        bt+=a.elapsed;ct+=b.elapsed;count++;
      }
    }
    if(!matched)continue;
    const speed=bt/ct;
    console.log('RESULT',JSON.stringify({name:candidate.name,count,baselineMs:bt,candidateMs:ct,speed}));
    if(!best||speed>best.speed)best={...candidate,speed,count};
  }catch(e){console.log('CANDIDATE FAILED',candidate.name,e.stack);}
}
if(!best){console.log('NO EQUIVALENT CANDIDATE');process.exitCode=1;}
else{
  const ctx=runtime(best.binary);
  for(const fen of fens.slice(0,3)){run(ctx,fen,65536);run(base,fen,65536);}
  let bt=0,ct=0;
  for(let i=0;i<fens.length;i++){
    let a,b;
    if(i%2){a=run(base,fens[i],393216);b=run(ctx,fens[i],393216);}
    else{b=run(ctx,fens[i],393216);a=run(base,fens[i],393216);}
    if(a.signature!==b.signature)throw Error('Confirmation mismatch on '+fens[i]);
    bt+=a.elapsed;ct+=b.elapsed;
  }
  const speed=bt/ct;
  const result={name:best.name,initialSpeed:best.speed,confirmationSpeed:speed,matched:best.count+fens.length};
  console.log('CONFIRMATION',JSON.stringify(result));
  if(best.speed<=1 || speed<=1)throw Error('No repeatable speed increase');
  fs.writeFileSync(file,original.replace(marker,()=> "/* __WASM_B64_START__ */ '"+best.binary.toString('base64')+"'"));
  fs.writeFileSync('/tmp/stonefish-result.json',JSON.stringify(result,null,2));
  const encoded=best.binary.toString('base64');
  for(let i=0;i<encoded.length;i+=2048)console.log('VERIFIED_WASM_CHUNK '+(i/2048)+' '+encoded.slice(i,i+2048));
  if(best.speed<1.2||speed<1.2)console.log('TARGET NOT MET');
}
