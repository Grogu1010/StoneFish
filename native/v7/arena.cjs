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
const defaultConfig={mix:65,policy:.55,protect:5,tactics:true,tie:4};
const first=[{...defaultConfig,mix:100},{...defaultConfig,mix:40,policy:.4,protect:4},
  {...defaultConfig,policy:.85,protect:9,tie:6},{...defaultConfig,policy:.3,tie:2}];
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
const round1=first.map(c=>evaluate(c,41000,6)).sort(sort);
const [a,b]=round1.map(x=>x.cfg);
const next=[a,b,{...a,policy:b.policy,protect:b.protect,tie:b.tie},
  {...b,mix:Math.round((a.mix+b.mix)/2),protect:a.protect}];
// Mutate any duplicate after crossover before spending games on it.
const seen=new Set();
for(const c of next){
  while(seen.has(JSON.stringify(c)))c.mix=c.mix>=98?52:c.mix+3;
  seen.add(JSON.stringify(c));
}
const round2=next.map(c=>evaluate(c,41500,8)).sort(sort);
const winner=round2[0].cfg;
console.log('SELECT',JSON.stringify(winner));
fs.writeFileSync('native/v7/selected.json',JSON.stringify(winner));
fs.writeFileSync('native/v7/selection.json',JSON.stringify({round1,round2},null,2));
