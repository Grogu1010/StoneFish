'use strict';
const fs=require('node:fs'),vm=require('node:vm'),{execFileSync}=require('node:child_process');
require('./buildBA.cjs');
const original=fs.readFileSync('precision.js','utf8');
const encoded=original.match(/__WASM_B64_START__ \*\/ '([^']+)'/)[1];
fs.writeFileSync('stock.wasm',Buffer.from(encoded,'base64'));
const sources=[original];
for(const opt of ['-O3','-O4','-Os']){
 const dest=opt.slice(1)+'.wasm';
 execFileSync('wasm-opt',['stock.wasm','--all-features',opt,'-o',dest]);
 const bytes=fs.readFileSync(dest);
 if(!WebAssembly.validate(bytes))throw Error(dest);
 sources.push(original.replace(encoded,bytes.toString('base64')));
}
function player(source){
 const ctx=vm.createContext({atob,Buffer,console,performance});
 for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
 vm.runInContext(source,ctx);
 const Chess=vm.runInContext('Chess',ctx),e=ctx.createStonefishV67Engine();
 return (line,fen)=>{
   const game=new Chess();
   for(const m of line)if(!game.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]||'q'}))throw Error(m);
   if(game.fen()!==fen)throw Error('Replay failed');
   e.stonefishV67ResetSearch();
   const t=performance.now();
   const m=e.getStonefishV67Move(game,{nodes:524288});
   const elapsed=performance.now()-t;
   const {nodes,depth,score}=e.SF67_LAST_SEARCH;
   if(game.fen()!==fen || !game.move(m))throw Error('Illegal');
   return {key:JSON.stringify([m.from,m.to,m.promotion,nodes,depth,score]),elapsed};
 };
}
const players=sources.map(player);
const timings=[];
for(const file of fs.readdirSync('games').filter(f=>f.endsWith('.json')).sort()){
 const g=JSON.parse(fs.readFileSync('games/'+file));
 const choices=g.moves.filter(m=>m.legalMoves>1 && m.ply>18);
 if(!choices.length)continue;
 const m=choices[(g.jobId*37)%choices.length];
 const line=g.opening.concat(g.moves.slice(0,g.moves.indexOf(m)).map(x=>x.move));
 const scores=[];
 for(let n=0;n<4;n++){
   const k=(timings.length+n)%4;
   scores[k]=players[k](line,m.fen);
 }
 if(scores.some(s=>s.key!==scores[0].key))throw Error(file+JSON.stringify(scores));
 timings.push(scores.map(s=>s.elapsed));
}
if(timings.length<80)throw Error('Not enough positions');
const rows=timings.slice(8);
const totals=players.map((_,i)=>rows.reduce((s,r)=>s+r[i],0));
console.log('Kernel results',JSON.stringify({checked:timings.length,timed:rows.length,totals,speed:totals.map(v=>totals[0]/v)}));
fs.writeFileSync('timings.json',JSON.stringify(timings));
