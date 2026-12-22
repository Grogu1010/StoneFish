'use strict';
// Fit a conditional choice model to quiet moves, without storing any positions.
// Features use the board before the move, matching the native move picker.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const Chess=vm.runInNewContext(fs.readFileSync('StonefishChess.js','utf8')+'\nChess');
const train=[],test=[],seen=new Set();
const width=6*128;
const index=(p,sq)=>p*128+((sq>>3)*4+Math.min(sq&7,7-(sq&7)));
function sample(g,list,best) {
  const board=g.boardState,side=g.side;
  const pawns=[new Uint8Array(64),new Uint8Array(64)];
  let phase=0;
  for(let s=0;s<64;s++){
    const piece=board[s];
    phase+=[0,0,1,1,2,4,0][Math.abs(piece)];
    if(Math.abs(piece)!==1) continue;
    const a=pawns[+(side!==piece)];
    if(s&7) a[s+8*piece-1]=1;
    if((s&7)!==7) a[s+8*piece+1]=1;
  }
  const state=new Int8Array(64).fill(-1);
  function danger(s){
    if(state[s]<0)state[s]=+g._isAttacked(s,-side)+2*pawns[1][s]+4*pawns[0][s];
    return state[s];
  }
  const flip=side===1?0:56;
  const stage=phase>=12?0:width;
  const choices=list.map(m=>{
    const p=m.piece-1;
    return [stage+index(p,m.from^flip),stage+index(p,m.to^flip)+32,
      stage+p*128+64+danger(m.from)*8+danger(m.to)];
  });
  return {choices,y:list.indexOf(best)};
}
let games=0;
for(const file of process.argv.slice(2).sort()){
  const validation=file.startsWith('holdout/');
  for(const line of fs.readFileSync(file,'utf8').trim().split('\n')){
    const {fen,moves}=JSON.parse(line),g=new Chess(fen);
    games++;
    for(const [uci,score,depth] of moves){
      const from=g._sq(uci.slice(0,2)),to=g._sq(uci.slice(2,4));
      const legal=g.fastMoves(),best=legal.find(m=>m.from===from&&m.to===to&&(!m.promotion||g._typeChar(m.promotion)===uci[4]));
      assert.ok(best,uci);
      if(depth>=8&&!best.promotion&&!best.captured&&!(best.flags&14)&&!g.in_check()&&Math.abs(score)<850){
        const key=g.fastPositionKey();
        if(!seen.has(key)){
          seen.add(key);
          const list=legal.filter(m=>!m.captured&&!m.promotion&&!(m.flags&14));
          if(list.length>2) (validation?test:train).push(sample(g,list,best));
        }
      }
      g._applyRaw(best,false);
    }
  }
}
assert.equal(games,1100);
assert.ok(train.length>15000&&test.length>1500);
const weights=new Float64Array(2*width);
function epoch(data,fit){
  const grad=new Float64Array(weights.length),diag=new Float64Array(weights.length);
  let loss=0,rank=0,top3=0,random=0;
  const prob=new Float64Array(256);
  for(const {choices:c,y} of data){
    let z=0;
    for(let i=0;i<c.length;i++){
      const a=c[i];
      z+=prob[i]=Math.exp(weights[a[0]]+weights[a[1]]+weights[a[2]]);
    }
    loss+=Math.log(z/prob[y]);
    let r=1;
    for(let i=0;i<c.length;i++){
      if(i!==y)r+=prob[i]>prob[y]?1:prob[i]===prob[y]?0.5:0;
      if(fit){
        const p=prob[i]/z;
        for(const k of c[i]){grad[k]+=+(i===y)-p;diag[k]+=p*(1-p)}
      }
    }
    rank+=r;top3+=+(r<=3);random+=(c.length+1)/2;
  }
  if(fit)for(let k=0;k<weights.length;k++){
    const prior=k%128>=64?10:18;
    weights[k]+=0.42*(grad[k]-prior*weights[k])/(diag[k]+prior);
  }
  else console.log(JSON.stringify({n:data.length,loss:loss/data.length,meanRank:rank/data.length,top3:top3/data.length,random:random/data.length}));
  return loss;
}
console.log('Training samples',train.length);
const before=epoch(test,false);
for(let it=0;it<26;it++)epoch(train,true);
const quantized=Array.from(weights,v=>Math.max(-127,Math.min(127,Math.round(v*32))));
weights.set(quantized.map(x=>x/32));
assert.ok(epoch(test,false)<before);
console.log('POLICY '+Buffer.from(Int8Array.from(quantized).buffer).toString('base64'));
