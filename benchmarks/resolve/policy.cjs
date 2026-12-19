'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),crypto=require('node:crypto');
const scripts=['StonefishChess','ARMX/ARMX_1_5','ARMX/ARMX_1_5_Ultra'].map(f=>new vm.Script(fs.readFileSync(f+'.js','utf8')));
function check(code){
 const c=vm.createContext({atob,Buffer,console,performance});
 for(const script of scripts)script.runInContext(c);
 vm.runInContext(code,c);
 const Chess=vm.runInContext('Chess',c),e=c.createStonefishV67Engine();
 const b=new Chess();
 let checksum=0,seed=937,roots=0;
 for(let i=0;i<90&&!b.game_over();i++){
  const legal=b.fastMoves();
  if(!legal.length)break;
  if(i%5===0)checksum+=e.stonefishV67EvaluateRaw(b)*(i+1);
  if(i===0||i===20||i===45||i===70){
   e.stonefishV67ResetSearch();
   const fen=b.fen(),m=e.getStonefishV67Move(b,{nodes:65536});
   if(b.fen()!==fen||!m||!new Chess(fen).move(m))throw Error('Illegal fixed search');
   roots++;
  }
  seed=(1664525*seed+1013904223)>>>0;
  b._applyRaw(legal[seed%legal.length],true);
 }
 if(roots<2)throw Error('Insufficient checks');
 const fresh=new Chess(),fen=fresh.fen();
 e.stonefishV67ResetSearch();
 const m=e.getStonefishV67Move(fresh);
 if(fresh.fen()!==fen||!m||!fresh.move(m))throw Error('Illegal natural search');
 return {roots,checksum};
}



const original=fs.readFileSync('original/1.js','utf8');
const learned=fs.readFileSync('field/1.js','utf8');
const methods={};
require('../field/search.cjs')((name,desc,kind,make)=>methods[name]=make);
const configs=[
 ['Measure',learned,['Disputed','Volatility']],
 ['Shelter',learned,['Scarcity','Disputed']],
 ['Surge',learned,['Elastic','Momentum']],
 ['Counter',learned,['Recheck','FullBoard']],
 ['Survey',original,['Disputed','RootShare']],
 ['Balance',original,['MaterialOdds','Scarcity']],
 ['Exchange',original,['Recapture','Volatility']],
 ['Initiative',original,['Elastic','Recheck']],
 ['Precision',learned,['FullBoard','Disputed','Momentum']],
 ['Tension',learned,['RootShare','Recapture','WideRetry']],
 ['Judgement',learned,['MaterialOdds','Recheck','Volatility']],
 ['Tempo',learned,['Scarcity','Momentum','Trust']]
];
const models=[];
const anchor='const pace=0.38*riskFactor;';
for(const [name,source,features] of configs){
 let code=features.reduce((s,key)=>methods[key](s),source);
 assert.equal(code.split(anchor).length,2);
 // Reserve time for uncertainty by reducing the allowance for settled
 // advantages and positions with a stable principal variation.
 code=code.replace(anchor,`const pace=riskFactor*(!natural || race || rootInCheck || critical ? 0.38 :
      Math.abs(staticScore)>320 ? 0.30 : riskFactor===0.75 ? 0.33 : 0.37);`);
 const marker='const budget=extraEffort*';
 assert.equal(code.split(marker).length,2);
 code=code.replace(marker,`const disputedChoice=natural && full && !race && !largeEdge &&
      Math.abs(prevScore)<185 && (bestMove!==prevBestMove || Math.abs(prevScore-prevPrevScore)>28 ||
      (secondBestGap>=0 && secondBestGap<=14 && completedRootRun<3));
    const budget=(disputedChoice ? 1.35 : 1)*extraEffort*`);
 const id=models.length+1,hash=crypto.createHash('sha256').update(code).digest('hex');
 const result=check(code);
 assert.equal(result.checksum,source===original?-50867:-53366);
 console.log('Verified',id,name,result.checksum);
 fs.writeFileSync('field/'+id+'.js',code);
 models.push({id,name,features,hash,...result});
}
assert.equal(new Set(models.map(m=>m.hash)).size,12);
fs.writeFileSync('field/models.json',JSON.stringify(models,null,2));
