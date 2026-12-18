'use strict';
const fs=require('node:fs'),vm=require('node:vm');
function player(name){
 const ctx=vm.createContext({atob,Buffer,console,performance});
 for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra',name])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
 const Chess=vm.runInContext('Chess',ctx),e=ctx.createStonefishV67Engine();
 return fen=>{
  const b=new Chess(fen);
  const m=e.getStonefishV67Move(b,{nodes:131072}),s=e.SF67_LAST_SEARCH;
  if(b.fen()!==fen||!b.move(m))throw Error('Mutation or illegal move');
  return [m.from,m.to,m.promotion,s.score,s.depth,s.nodes].join(',');
 };
}
const players=['sentinel','zero','guide','vector','surge'].map(player);
let count=0,changed=0;
for(let i=+process.argv[2]+1;i<=100;i+=16){
 const g=JSON.parse(fs.readFileSync('games/game-'+i+'.json'));
 const pool=g.moves.filter(m=>m.legalMoves>1);
 for(const m of [pool[0],pool[Math.floor(pool.length/2)],pool.at(-1)]){
  const results=players.map(p=>p(m.fen));
  if(results[0]!==results[1])throw Error('Zero table mismatch '+m.fen);
  changed+=Number(results.some(r=>r!==results[0]));
  count++;
 }
}
console.log('Parity',count,changed);
