'use strict';
const fs=require('node:fs'),vm=require('node:vm'),{spawn}=require('node:child_process');
const source=fs.readFileSync('models/dev/v6_7_af_challenge.js','utf8');
function engine(code){
  const c=vm.createContext({atob,Buffer,console,performance});
  vm.runInContext(fs.readFileSync('StonefishChess.js','utf8'),c);
  vm.runInContext(code,c);
  const Chess=vm.runInContext('Chess',c);
  return {Chess,eval:g=>c.stonefishV67EvaluateRaw(g)};
}
const base=engine(source);
// White-relative squares, mirrored files. Fit a correction to each existing
// table without adding any feature extraction to the engine search loop.
function features(g){
 const phase=[0,0,1,1,2,4,0];
 const mix=Math.min(24,g.boardState.reduce((n,p)=>n+phase[Math.abs(p)],0))/24;
 const x=new Float64Array(385);
 x[384]=1;
 g.boardState.forEach((p,sq)=>{
  if(!p)return;
  const i=(Math.abs(p)-1)*32+(p>0?sq>>3:7-(sq>>3))*4+Math.min(sq&7,7-(sq&7));
  const sign=Math.sign(p)*g.side;
  x[i]+=sign*mix;
  x[i+192]+=sign*(1-mix);
 });
 return [...x.entries()].filter(([,v])=>v);
}


const raw=Array.from({length:16},(_,i)=>JSON.parse(fs.readFileSync('labels-'+i+'.json'))).flat();
if(raw.length!==27229||new Set(raw.map(r=>r.id)).size!==178)throw Error('Incomplete run');
const keys=[...new Set(raw.map(r=>r.opening))].sort((a,b)=>hash(a)-hash(b));
function hash(s){return [...require('crypto').createHash('sha256').update(s).digest().subarray(0,4)].reduce((a,b)=>256*a+b,0)}

// Use only non-capturing alternatives with the same material and no check.
// The board after each move is seen from the opponent's side.
const pairs=[],seen=new Set();
function after(r,m){
 const g=new base.Chess(r.fen);
 if(!g.move({from:m.slice(0,2),to:m.slice(2,4),promotion:m[4]||'q'}))throw Error(m+' '+r.fen);
 if(g.in_check()||g.game_over())return null;
 return {v:features(g),value:base.eval(g),count:g.boardState.filter(Boolean).length};
}
for(let i=0;i<raw.length;i++){
 const r=raw[i],n=raw[i+1];
 if(n?.id!==r.id || n.ply!==r.ply+1 || r.best===r.move || !r.best || r.check ||
    r.repeat>1 || r.legal<2 || Math.abs(r.score)>350 || Math.abs(n.score)>400 ||
    r.score+n.score<12 || r.best.length!==4 || r.move.length!==4)continue;
 const key=r.fen.split(' ').slice(0,4).join(' ');
 if(seen.has(key))continue;
 seen.add(key);
 const a=after(r,r.best),b=after(r,r.move);
 if(!a||!b||a.count!==b.count||a.count!==(r.fen.split(' ')[0].match(/[a-z]/gi)||[]).length)continue;
 const x=new Float64Array(384);
 for(const [j,v] of b.v)if(j<384)x[j]+=v;
 for(const [j,v] of a.v)if(j<384)x[j]-=v;
 pairs.push({x:[...x.entries()].filter(([,v])=>v),margin:b.value-a.value,
    weight:Math.min(2,(r.score+n.score)/35),fold:keys.indexOf(r.opening)%5,opening:r.opening});
}
function estimate(train,lambda){
 const w=new Float64Array(384);
 for(let step=0;step<160;step++){
  const grad=new Float64Array(384);
  for(const r of train){
   const margin=r.margin+r.x.reduce((s,[j,v])=>s+w[j]*v,0);
   const err=r.weight/(1+Math.exp(margin/35));
   for(const [j,v] of r.x)grad[j]+=err*v;
  }
  for(let j=0;j<384;j++)w[j]=Math.max(-12,Math.min(12,w[j]+0.45*(grad[j]-lambda*w[j])));
 }
 return Array.from(w,Math.round);
}
function metrics(rows,w){
 let wins=0,loss=0;
 for(const r of rows){
  const margin=r.margin+r.x.reduce((s,[j,v])=>s+w[j]*v,0);
  wins+=margin>0?1:margin===0?0.5:0;
  loss+=Math.log1p(Math.exp(-Math.max(-700,margin)/35));
 }
 return {n:rows.length,openings:new Set(rows.map(r=>r.opening)).size,accuracy:wins/rows.length,loss:loss/rows.length};
}
const train=pairs.filter(r=>r.fold<3),valid=pairs.filter(r=>r.fold===3),test=pairs.filter(r=>r.fold===4);
if(!train.length||!valid.length||!test.length)throw Error('Missing pair data');
const trials=[0.35,1,2.5].map(lambda=>{
 const w=estimate(train,lambda);
 return {w,lambda,score:metrics(valid,w)};
}).sort((a,b)=>a.score.loss-b.score.loss);
const best=trials[0],zero=Array(384).fill(0);
const summary={train:train.length,baseline:metrics(valid,zero),chosen:best.lambda,valid:best.score,before:metrics(test,zero),after:metrics(test,best.w)};
console.log('PairFit',JSON.stringify(summary));
fs.writeFileSync('weights.json',JSON.stringify({trials,summary}));
require('./buildAS.cjs');
const control=fs.readFileSync('control.js','utf8'),table=control.match(/const correction = (\[[^\]]+\]);/)[1];
for(const [name,scale] of [['prefer',1],['temper',0.5]]){
 const weights=JSON.parse(table).map((v,j)=>v+Math.round(best.w[j]*scale));
 const code=control.replace(table,JSON.stringify(weights)).replaceAll('as-control','at-'+name).replace('AS control','AT '+name);
 fs.writeFileSync(name+'.js',code);
}
