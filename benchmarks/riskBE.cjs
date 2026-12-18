'use strict';
const fs=require('node:fs'),vm=require('node:vm');
require('./buildBD.cjs');
const ctx=vm.createContext({atob,Buffer,console,performance});
for(const f of ['StonefishChess','shield'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
const Chess=vm.runInContext('Chess',ctx),e=ctx.createStonefishV67Engine();
// Inputs available before the first iteration. No played move or final
// search value enters this vector.
function features(game,staticScore,rootLen,rootHint,rootInCheck){
 const side=game.side, counts=new Array(7).fill(0);
 let balance=0,advanced=0;
 for(let i=0;i<64;i++){
  const p=game.boardState[i],t=Math.abs(p);
  if(!p)continue;
  counts[t]++;
  balance+=Math.sign(p)*side*[0,100,320,335,505,975,0][t];
  if(t===1 && (p>0?i>>3:7-(i>>3))>=5)advanced++;
 }
 const clip=x=>Math.max(-2,Math.min(2,x));
 return [1,clip(staticScore/200),Math.min(3,Math.abs(staticScore)/200),
  clip(balance/200),Math.min(3,Math.abs(staticScore-balance)/150),
  clip((rootLen-25)/15),+(rootLen<=8),Math.min(2,rootHint/12),+(rootHint===0),
  +rootInCheck,+(game.halfmove===0),Math.min(2,game.halfmove/12),counts[1]/8,
  (counts[2]+counts[3])/4,counts[4]/2,counts[5],Math.min(2,advanced),
  +(counts[2]+counts[3]+counts[4]+counts[5]===0),+(counts[5]===0 && counts[4]>0)];
}
function examples(dir){
 const rows=[];
 for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.json')).sort()){
  const g=JSON.parse(fs.readFileSync(dir+'/'+file));
  for(const m of g.moves){
   if(m.model!=='v67'||m.legalMoves<=1||!Number.isFinite(m.nextTurnLoss)||!Number.isFinite(m.search?.rootHint))continue;
   const b=new Chess(m.fen),s=e.stonefishV67EvaluateRaw(b);
   if(Math.abs(s)>450)continue;
   rows.push({x:features(b,s,m.legalMoves,m.search.rootHint,!!m.search.rootInCheck),
    y:+(Math.abs(m.search.score)<=250 && m.nextTurnLoss>=40),ms:m.ms});
  }
 }
 return rows;
}
const train=['ay','az','ba'].flatMap(examples);
const w=train[0].x.map(()=>0);
const dot=x=>x.reduce((a,v,i)=>a+v*w[i],0);
w[0]=-4;
for(let epoch=0;epoch<300;epoch++){
 const grad=w.map(()=>0);
 for(const {x,y} of train){
  const err=y-1/(1+Math.exp(-dot(x)));
  for(let j=0;j<w.length;j++)grad[j]+=x[j]*err;
 }
 for(let j=0;j<w.length;j++)w[j]+=0.6*(grad[j]/train.length-(j?0.001*w[j]:0));
}
const quantile=(rows,q)=>rows.map(r=>dot(r.x)).sort((a,b)=>a-b)[Math.floor(q*rows.length)];
const hi=quantile(train,.8),lo=quantile(train,.3);
console.log('Model',JSON.stringify({w,hi,lo}));
for(const [key,rows] of [['training',train],['holdout',examples('bc')]]){
 const bins=[[],[],[]];
 for(const r of rows)bins[dot(r.x)>=hi?2:dot(r.x)<lo?0:1].push(r);
 console.log('Buckets',key,JSON.stringify(bins.map(rs=>({n:rs.length,drops:rs.reduce((s,r)=>s+r.y,0),ms:Math.round(rs.reduce((s,r)=>s+r.ms,0))}))));
}
