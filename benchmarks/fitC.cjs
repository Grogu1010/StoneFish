'use strict';
const fs=require('node:fs'),vm=require('node:vm'),{spawn}=require('node:child_process');
const source=fs.readFileSync('kernel.js','utf8');
function engine(code){
  const c=vm.createContext({atob,Buffer,console,performance});
  vm.runInContext(fs.readFileSync('StonefishChess.js','utf8'),c);
  vm.runInContext(code,c);
  const Chess=vm.runInContext('Chess',c);
  return {Chess,eval:g=>c.stonefishV66EvaluateRaw(g)};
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

// Pool past runs, downweight long endgames and large score outliers.
// Use separate opening groups for regularization choice and final testing.
function dataset(dir){
 const raw=fs.readdirSync(dir).sort().filter(p=>p.endsWith('.json')).flatMap(p=>JSON.parse(fs.readFileSync(dir+'/'+p)));
 const seen=new Set(),counts=new Map(),rows=[];
 for(const r of raw){
  const key=r.fen.split(' ').slice(0,4).join(' ');
  if(seen.has(key)||Math.abs(r.score)>500)continue;
  seen.add(key);
  const g=new base.Chess(r.fen);
  const score=base.eval(g);
  if(!Number.isFinite(score))throw Error('Missing raw evaluation');
  rows.push({...r,x:features(g),score0:score,y:r.score-score});
  counts.set(r.opening,1+(counts.get(r.opening)||0));
 }
 for(const r of rows)r.weight=Math.min(1,70/counts.get(r.opening))/(1+Math.abs(r.score)/300);
 return rows;
}
function learn(rows,penalty){
 const w=new Float64Array(385);
 for(let step=0;step<160;step++){
  const grad=new Float64Array(385);
  for(const {x,y,weight} of rows){
   const err=weight*Math.max(-60,Math.min(60,y-x.reduce((s,[j,v])=>s+w[j]*v,0)));
   for(const [j,v] of x)grad[j]+=err*v;
  }
  for(let j=0;j<w.length;j++)w[j]+=.65*(grad[j]-(j===384?0:penalty*w[j]))/rows.length;
 }
 return Array.from(w.slice(0,384),v=>Math.round(Math.max(-12,Math.min(12,v))));
}
function apply(delta){
 const original=source.match(/const correction = (\[[^\]]+\]);/)[1];
 const values=JSON.parse(original).map((v,i)=>v+delta[i]);
 return source.replace(original,JSON.stringify(values));
}
function metrics(rows,code){
 const model=engine(code);
 let before=0,after=0;
 const groups=new Map();
 for(const r of rows){
  const e0=Math.abs(r.y),e1=Math.abs(model.eval(new model.Chess(r.fen))-r.score);
  before+=e0;after+=e1;
  const t=groups.get(r.opening)||[0,0];
  t[0]+=e1-e0;t[1]++;groups.set(r.opening,t);
 }
 return {n:rows.length,opens:groups.size,before:before/rows.length,after:after/rows.length,
  perOpening:[...groups.values()].reduce((v,[d,n])=>v+d/n,0)/groups.size};
}
const train=[...dataset('old'),...dataset('recent')];
const unseen=dataset('fresh');
const tune=unseen.filter(x=>x.opening%2===0),test=unseen.filter(x=>x.opening%2===1);
if(train.length<3000||test.length<300||tune.length<300||test.some(x=>train.some(r=>r.opening===x.opening)))throw Error('Invalid split');
const trials=[40,120,360].map(penalty=>{
 const delta=learn(train,penalty);
 return {penalty,delta,validation:metrics(tune,apply(delta))};
}).sort((a,b)=>a.validation.perOpening-b.validation.perOpening);
const best=trials[0],result=metrics(test,apply(best.delta));
const accepted=best.validation.perOpening<0 && result.perOpening<0 && result.after<result.before;
const summary={train:train.length,penalty:best.penalty,validation:best.validation,test:result,accepted};
console.log('Fit',JSON.stringify(summary));
fs.writeFileSync('fit.json',JSON.stringify({summary,trials}));
fs.writeFileSync('fitted.js',accepted?apply(best.delta):source);
