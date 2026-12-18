'use strict';
const fs=require('node:fs'),vm=require('node:vm');
require('./build16.cjs');
fs.copyFileSync('v6_7.js','diagonal16.js');
function player(name){
 const ctx=vm.createContext({atob,Buffer,console,performance});
 for(const f of ['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra',name])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
 const Chess=vm.runInContext('Chess',ctx),e=ctx.createStonefishV67Engine();
 return fen=>{
  const b=new Chess(fen);
  e.stonefishV67ResetSearch();
  const t=performance.now(),m=e.getStonefishV67Move(b),ms=performance.now()-t;
  const z=e.SF67_LAST_SEARCH;
  if(!m||b.fen()!==fen||!b.move(m))throw Error('Illegal or changed root');
  return {fen,ms,d:z.depth,move:m.from+m.to+(m.promotion||''),plan:z.armxVersion,trade:z.tradeSquare,chain:z.pawnColour,changes:z.strategyChanges};
 };
}
require('node:child_process').execFileSync(process.execPath,['benchmarks/buildBN.cjs','select']);
fs.writeFileSync('original16.js',fs.readFileSync('v6_7.js','utf8').replace('const pace=0.43*riskFactor;','const pace=0.38*riskFactor;'));
const players=['original16','diagonal16'].map(player),rows=[];
for(let i=1;i<=100;i++){
 const g=JSON.parse(fs.readFileSync('games/game-'+i+'.json'));
 const set=g.moves.filter(m=>m.legalMoves>1&&m.ply>=15&&m.fen.split(' ')[0].includes(m.color==='w'?'B':'b'));
 if(!set.length)continue;
 const {fen}=set[(17*i)%set.length],r=[];
 for(const k of rows.length%2?[1,0]:[0,1])r[k]=players[k](fen);
 if(r[1].plan!=='1.6'||r[0].plan==='1.6')throw Error('Control isolation failed');
 rows.push(r);
}
const sample=rows.slice(4);
if(sample.length<50)throw Error('Insufficient samples');
const mean=(k,f)=>sample.reduce((a,r)=>a+r[k][f],0)/sample.length;
console.log('Comparison',JSON.stringify({n:sample.length,ms:[mean(0,'ms'),mean(1,'ms')],depth:[mean(0,'d'),mean(1,'d')],trade:sample.filter(r=>r[1].trade>=0).length,chain:sample.filter(r=>r[1].chain>=0).length,changedOrder:sample.filter(r=>r[1].changes).length,differentMoves:sample.filter(r=>r[0].move!==r[1].move).length}));
