'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {context,features,predict}=require('./features.cjs');
const Chess=vm.runInNewContext(fs.readFileSync('StonefishChess.js','utf8')+'\nChess');
let seed=93071+Number(process.env.ROUND);
const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
const matrix=(n,m)=>Array.from({length:n},()=>Array.from({length:m},()=>0.3*(rand()-.5)));
const net=(n,m)=>({a:matrix(16,n),b:matrix(m,16)});
const {policy,wdl}=JSON.parse(fs.readFileSync('native/v7/heads.json','utf8'));
function train(model,x,target,rate){
  const h=[],p=predict(model,x,h);
  for(let j=0;j<h.length;j++){
    let delta=0;
    for(let k=0;k<p.length;k++){
      const err=p[k]-Number(k===target);
      delta+=err*model.b[k][j];
      model.b[k][j]-=rate*err*h[j];
    }
    const step=rate*delta*(1-h[j]*h[j]);
    for(let k=0;k<x.length;k++)model.a[j][k]-=step*x[k];
  }
}
const stats={games:0,positions:0,reviewed:0,corrected:0,unfinished:0,policySamples:0};
const held=[],data=[];
for(let shard=0;shard<16;shard++){
  const games=fs.readFileSync('learn-'+shard+'.jsonl','utf8').trim().split('\n').map(JSON.parse);
  for(const {id,winner,rows} of games){
    stats.games++;if(winner===null)stats.unfinished++;
    for(const r of rows){
      stats.positions++;
      if(r.review)stats.reviewed++;
      const correct=r.review?.regret>=35&&r.review.move!==r.move;
      if(correct)stats.corrected++;
      if(!correct&&rand()>.37)continue;
      const g=new Chess(r.fen),legal=g.fastMoves();
      if(legal.length<2)continue;
      const key=m=>g._sq(m.slice(0,2))+64*g._sq(m.slice(2,4))+4096*(m[4]?' pnbrq'.indexOf(m[4]):0);
      const code=m=>m.from+64*m.to+4096*(m.promotion||0);
      const label=key(correct?r.review.move:r.move);
      const good=legal.find(m=>code(m)===label);
      assert(good,r.fen);
      const other=legal.filter(m=>code(m)!==label);
      const neg=correct?other.find(m=>code(m)===key(r.move)):other[Math.floor(rand()*other.length)];
      const x={positive:features(g,good),negative:features(g,neg),correct,ctx:context(g,r.score),
        result:winner===null?null:winner===0?1:winner===g.side?0:2};
      (shard===15?held:data).push(x);
    }
  }
}
assert(stats.games===2048&&stats.corrected>0&&held.length>500);
for(let epoch=0;epoch<5;epoch++){
  for(let i=data.length-1;i>0;i--){const j=Math.floor(rand()*(i+1));[data[i],data[j]]=[data[j],data[i]];}
  const rate=.004/(1+epoch*.4);
  for(const x of data){
    const weight=x.correct?4:1;
    train(policy,x.positive,1,rate*weight);train(policy,x.negative,0,rate*weight);
    if(x.result!==null)train(wdl,x.ctx,x.result,rate);
  }
}
stats.policySamples=data.length*2;
let loss=0,n=0,correct=0;
for(const x of held){
  correct+=+(predict(policy,x.positive)[1]>predict(policy,x.negative)[1]);
  if(x.result!==null){loss-=Math.log(predict(wdl,x.ctx)[x.result]);n++;}
}
stats.heldPairAccuracy=correct/held.length;stats.heldOutcomeLogLoss=loss/n;
console.log('METRIC',JSON.stringify(stats));
fs.writeFileSync('heads.json',JSON.stringify({policy,wdl,stats}));
