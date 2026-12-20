'use strict';
const fs=require('node:fs'),vm=require('node:vm'),z=require('node:zlib'),assert=require('node:assert/strict');
const scripts=['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'].map(f=>new vm.Script(fs.readFileSync(f+'.js','utf8')));
function build(code){
 const c=vm.createContext({atob,Buffer,console,performance});
 for(const s of scripts)s.runInContext(c);
 vm.runInContext(code,c);
 return {Chess:vm.runInContext('Chess',c),engine:c.createStonefishV67Engine()};
}
const fens=fs.readdirSync('samples').sort().filter(f=>/^2-.*gz$/.test(f)).flatMap(f=>JSON.parse(z.gunzipSync(fs.readFileSync('samples/'+f))).moves.filter(m=>m.model==='v67'&&m.legalMoves>4&&Math.abs(m.search.score)<500).map(m=>m.fen));
function compare(codes){
 const engines=codes.map(build),stats=engines.map(()=>[]),n=32;
 assert(fens.length>=n);
 for(let i=-5;i<n;i++){
  const fen=fens[Math.floor(Math.abs(i)*fens.length/n)];
  let first;
  for(let k=0;k<engines.length;k++){
   const j=(k+i+engines.length*10)%engines.length;
   const {engine:e,Chess}=engines[j],game=new Chess(fen);
   const start=performance.now(),m=e.getStonefishV67Move(game,{nodes:i<0?65536:262144});
   const elapsed=performance.now()-start,s=e.SF67_LAST_SEARCH;
   const trace=[m.from,m.to,m.promotion,s.nodes,s.score,s.depth,s.fullRootDepth];
   assert.equal(game.fen(),fen);assert(game.move(m));
   if(first)assert.deepEqual(trace,first,'fixed search mismatch at '+fen);
   first=trace;
   if(i>=0)stats[j].push(elapsed);
  }
 }
 const median=xs=>xs.sort((a,b)=>a-b)[xs.length>>1],sum=xs=>xs.reduce((a,b)=>a+b,0);
 return stats.map((times,i)=>({i,ms:sum(times),ratio:sum(stats[0])/sum(times),median:median(times.map((v,j)=>stats[0][j]/v))}));
}
module.exports={build,compare,fens};
