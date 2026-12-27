'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const Chess=vm.runInThisContext(fs.readFileSync('StonefishChess.js','utf8')+';Chess');
const engines=[require('./before.cjs'),require('./index.cjs')];
const positions=[new Chess(),...require('./plan-slow.json').map(([fen,line])=>{
 const g=new Chess(fen);
 for(const u of line)assert(g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}));
 return g;
}),new Chess('8/1K1B4/5k2/pp2p3/4P2p/2Pn4/Pr4p1/6B1 w - - 0 52'),
new Chess('r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3')];
const autonomous=process.argv.includes('--autonomous');
const ms=[0,0],nodes=[0,0];
for(let round=-1;round<(autonomous?1:2);round++)for(const g of autonomous?[positions[0],...positions.slice(-2)]:positions){
 let sig;
 for(const i of round===1?[1,0]:[0,1]){
  const e=engines[i];e.reset();
  const t=performance.now(),m=e.move(g,autonomous&&round>=0?{}:{nodes:round<0?32768:524288}),elapsed=performance.now()-t;
  const s=e.last,now=[m.from,m.to,m.promotion,s.nodes,s.score,s.depth];
  if(autonomous&&round>=0)assert(s.autonomous&&!('nodeLimit' in s));
  if(sig)assert.deepEqual(sig,now);sig=now;
  if(round>=0){ms[i]+=elapsed;nodes[i]+=s.nodes;}
 }
}
console.log({autonomous,ms,nodes,nps:nodes.map((n,i)=>Math.round(n*1000/ms[i])),speedup:ms[0]/ms[1]});
