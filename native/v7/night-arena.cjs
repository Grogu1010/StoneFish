'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const v7=require('./index.cjs');
const {buildWorkerBundle}=require('../../worker-assets.cjs');
const ctx=vm.createContext({performance,console,atob});
ctx.self=ctx;
vm.runInContext(buildWorkerBundle('test-worker.js'),ctx);
const Chess=vm.runInContext('Chess',ctx);
const models=vm.runInContext('workerModels',ctx);
models.v7=v7.move;
function position(id){
  const g=new Chess();
  ctx.applyVariedOpening(g,id);
  return g;
}

const ref=require('../../reference/native/v7/index.cjs');
const round=Number(process.env.ROUND);
const parent=require('./selected.json');
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
const first=[parent,
  {...parent,mix:clamp(parent.mix+(round%2?8:-8),25,95),policy:.45},
  {...parent,protect:4+round%7,policy:.8,tie:2+round%4},
  {...parent,policy:.22,protect:5,tie:1,tactics:round%3!==0}];
function diversify(arr){
  const used=new Set();
  for(const c of arr){
    while(used.has(JSON.stringify(c)))c.mix=c.mix>=96?31:c.mix+3;
    used.add(JSON.stringify(c));
  }
}
diversify(first);
const evaluate=(cfg,start,pairs)=>{
  const engine=v7.create(cfg);let wins=0,losses=0,draws=0;
  for(let k=0;k<pairs;k++)for(const side of [1,-1]){
    const game=position(start+k);
    engine.reset();ref.reset();
    for(let ply=0;ply<240&&!game.game_over();ply++){
      const bot=game.side===side?engine:ref;
      const move=bot.move(game,{nodes:4096});
      assert(move&&game.move(move));
      if(bot===engine&&bot.last.wdl)assert(Math.abs(bot.last.wdl.reduce((s,x)=>s+x)-1)<1e-6);
    }
    if(!game.in_checkmate())draws++;
    else if(game.side===side)losses++;else wins++;
  }
  const result={cfg,wins,draws,losses,score:wins+.5*draws};
  console.log('METRIC',JSON.stringify(result));return result;
};
const sort=(a,b)=>b.score-a.score||b.wins-a.wins;
const round1=first.map(c=>evaluate(c,41000+round*20,6)).sort(sort);
const [a,b]=round1.map(x=>x.cfg);
const next=[a,b,{...a,policy:b.policy,protect:b.protect,tie:b.tie},
  {...b,mix:Math.round((a.mix+b.mix)/2),protect:a.protect}];
// Mutate any duplicate after crossover before spending games on it.
diversify(next);
const round2=next.map(c=>evaluate(c,41010+round*20,8)).sort(sort);
const winner=round2[0].cfg;
console.log('SELECT',JSON.stringify(winner));
fs.writeFileSync('native/v7/selected.json',JSON.stringify(winner));
fs.writeFileSync('native/v7/selection.json',JSON.stringify({round1,round2},null,2));
