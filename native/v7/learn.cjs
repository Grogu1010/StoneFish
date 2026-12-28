'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const v7=process.argv[2]==='report'?{}:require('./index.cjs');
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

const shard=Number(process.argv[2]), file='learn-'+shard+'.jsonl';
fs.writeFileSync(file,'');
const uci=m=>m.from+m.to+(m.promotion||'');
for(let k=0;k<128;k++){
  const id=20000+Number(process.env.GENERATION||0)*100000+16*k+shard,g=position(id),rows=[];
  v7.reset();
  for(let ply=0;ply<240&&!g.game_over();ply++){
    const fen=g.fen(),m=v7.move(g,{nodes:1024});
    assert(m&&Number.isFinite(v7.last.score));
    rows.push({fen,move:uci(m),score:v7.last.score,side:g.side});
    assert(g.move(m));
  }
  const winner=g.in_checkmate()?-g.side:g.in_draw()?0:null;
  // Review the steepest score drops from the mover's perspective.
  const drops=rows.slice(0,-1).map((r,i)=>({r,loss:r.score+rows[i+1].score}))
    .filter(x=>x.loss>=35&&Math.abs(x.r.score)<1000).sort((a,b)=>b.loss-a.loss);
  for(const {r,loss} of drops.slice(0,3)){
    const root=new Chess(r.fen),m=v7.move(root,{nodes:65536});
    const best=v7.last.score;
    assert(m&&root.move({from:r.move.slice(0,2),to:r.move.slice(2,4),promotion:r.move[4]}));
    let played=best;
    if(uci(m)!==r.move){
      if(root.game_over())played=root.in_checkmate()?30000:0;
      else {v7.move(root,{nodes:65536});played=-v7.last.score;}
    }
    r.review={move:uci(m),best,played,loss,regret:best-played};
  }
  fs.appendFileSync(file,JSON.stringify({id,winner,rows})+'\n');
  if(k%16===15)console.log('games',k+1);
}
