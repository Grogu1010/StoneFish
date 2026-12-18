'use strict';
const fs=require('node:fs'),vm=require('node:vm');
require('./buildBQ.cjs');
function player(name){
 const ctx=vm.createContext({atob,Buffer,console,performance});
 for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra',name])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
 const Chess=vm.runInContext('Chess',ctx),e=ctx.createStonefishV67Engine();
 return fen=>{
  const b=new Chess(fen),t=performance.now();
  const m=e.getStonefishV67Move(b,{nodes:262144}),s=e.SF67_LAST_SEARCH;
  const elapsed=performance.now()-t;
  if(b.fen()!==fen||!b.move(m))throw Error('Illegal or changed root');
  return {key:[m.from,m.to,m.promotion,s.score,s.depth,s.nodes].join(','),elapsed,depth:s.depth};
 };
}
const players=['select','disabled','counter'].map(player);
let n=0,changed=0,ms=[0,0,0],depth=[0,0,0];
for(let i=1+Number(process.argv[2]);i<=100;i+=4){
 const g=JSON.parse(fs.readFileSync('games/game-'+i+'.json'));
 const pool=g.moves.filter(m=>m.legalMoves>1);
 for(const m of [pool[0],pool[Math.floor(pool.length/2)],pool.at(-1)]){
  const results=[];
  for(let k=0;k<3;k++){
   const j=(n+k)%3;
   results[j]=players[j](m.fen);
   ms[j]+=results[j].elapsed;depth[j]+=results[j].depth;
  }
  if(results[0].key!==results[1].key)throw Error('Disabled mismatch '+m.fen);
  changed+=Number(results[0].key!==results[2].key);
  n++;
 }
}
console.log('Parity',JSON.stringify({n,changed,ms,depth}));
if(n!==75||changed===0)throw Error('No effect');
